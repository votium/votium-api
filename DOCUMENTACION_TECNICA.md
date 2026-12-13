# Documentación técnica — Votium API

> Documento generado a partir del código fuente del repositorio. Las rutas de archivo son relativas a la raíz del proyecto.

---

## 1. Resumen

**Votium API** es el backend de un sistema de **votación electrónica universitaria**. Cubre:

- **Gestión administrativa**: usuarios internos (administradores y auditores), candidatos, electores, elecciones, candidaturas y padrón electoral.
- **Ciclo de vida de elecciones**: `PENDING → FINALIZING → CREATED → ACTIVE → CLOSED → PUBLISHED` (con `CANCELLED` y `SYNC_ERROR`).
- **Votación anónima**: firma ciega RSA (`@cloudflare/blindrsa-ts`) para separar la identidad del elector de su voto; los votos se registran en una red **Hyperledger Fabric**.
- **Certificados de votación**, **dashboard**, **reportes** (participación, participación por programa, ciclo de vida) y **logs de auditoría**.

**Clientes que la consumen**

- **Proyecto web (frontend)**: se autentica con una cookie `HttpOnly` y se habilita por CORS. El origen por defecto es `http://localhost:5173` (`src/config/envs.ts`), lo que sugiere un frontend Vite. Tiene dos áreas: administración/auditoría (`/auth/*`) y elector (`/auth/electors/*`, `/electors/me/*`, `/vote-processing/*`).
- **Herramientas internas**: los CLI de Fabric (`src/fabric/cli/*.ts`) y los scripts (`scripts/*.ts`).

---

## 2. Stack

| Componente | Tecnología | Versión (`package.json`) |
|---|---|---|
| Runtime | Node.js | 24.14.1 (`Dockerfile`, CI) |
| Lenguaje | TypeScript | ^5.7.3 |
| Framework | NestJS (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`) | ^11.0.1 |
| ORM | Prisma (`prisma`, `@prisma/client`, `@prisma/adapter-pg`) | 7.8.0 |
| Base de datos | PostgreSQL | 16 (`docker-compose.yaml`) |
| Driver | `pg` | 8.20.0 |
| Blockchain | `@hyperledger/fabric-gateway` / `@grpc/grpc-js` | 1.13.0 / 1.14.7 |
| Firma ciega | `@cloudflare/blindrsa-ts`, `@noble/curves` | 0.4.6 / ^2.4.0 |
| Gestión de claves | `@aws-sdk/client-secrets-manager` | 3.1166.0 |
| Auth | `@nestjs/jwt` (JWT en cookie) + `cookie-parser` | 11.0.2 / ^1.4.7 |
| Validación | `class-validator`, `class-transformer`, `joi` | 0.15.1 / 0.5.1 / 18.2.1 |
| Configuración | `@nestjs/config`, `dotenv` | 12.1.1 / 17.4.2 |
| Tareas programadas | `@nestjs/schedule` | 12.0.3 |
| Eventos internos | `@nestjs/event-emitter` | 12.0.2 |
| Rate limiting | `@nestjs/throttler` | 6.7.1 |
| Correo | `nodemailer` | ^9.0.3 |
| CSV | `csv-parse` | ^5.6.0 |
| Documentación de la API | `@nestjs/swagger` | ^11.4.6 |
| Testing | Jest, ts-jest, supertest | ^30 / ^29.2.5 / ^7 |
| Lint/format | ESLint 9 + typescript-eslint, Prettier 3 | — |

---

## 3. Requisitos previos

| Requisito | Obligatorio | Notas |
|---|---|---|
| Node.js 24.14.1 y npm | Sí | Es la misma versión que usan el CI y la imagen Docker. |
| PostgreSQL 16 | Sí | Se puede levantar con `docker compose`. |
| Docker / Docker Compose | Recomendado | Para la base de datos local. |
| Servidor SMTP | Sí (la app no arranca sin `SMTP_*`) | Envía los códigos MFA y de recuperación. Se puede usar Gmail con contraseña de aplicación o un SMTP de pruebas. |
| Hyperledger Fabric | Opcional fuera de producción | Con `FABRIC_ENABLED=false`, los endpoints que usan el ledger responden `503`. |
| AWS Secrets Manager | Opcional | Guarda las claves de firma por elección cuando `KEY_STORE=aws` (es el valor por defecto). En local, usa `KEY_STORE=memory`. |
| Caché / colas externas | No | No se usa Redis ni colas. Los eventos son internos (`EventEmitter`) y las tareas usan cron en proceso. |

---

## 4. Instalación y ejecución local

```bash
# 1. Clonar
git clone <url-del-repositorio> votium-api
cd votium-api

# 2. Instalar dependencias
npm install

# 3. Configurar variables de entorno
cp .env.example .env
# Editar .env (ver sección 5). Para desarrollo local, se recomienda:
#   FABRIC_ENABLED=false
#   KEY_STORE=memory
#   AUTH_COOKIE_SECURE=false   (solo en HTTP local)

# 4. Levantar PostgreSQL
docker compose up -d postgres

# 5. Generar el cliente Prisma (se genera en ./generated/prisma) y aplicar las migraciones
npx prisma generate
npx prisma migrate deploy      # o, en desarrollo: npx prisma migrate dev

# 6. Insertar los roles (ver "Roles iniciales" más abajo) y luego crear el primer usuario administrador
BOOTSTRAP_FIRST_NAME=Admin BOOTSTRAP_LAST_NAME=Local \
BOOTSTRAP_EMAIL=admin@example.com BOOTSTRAP_PASSWORD='Cambiar123!' \
BOOTSTRAP_ROLE=ADMINISTRATOR \
npx ts-node scripts/create-user.ts

# 7. Levantar en modo desarrollo
npm run start:dev
```

- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/v1/docs`
- Health: `http://localhost:3000/health`

**Datos semilla**

- La migración `prisma/migrations/20261201120000_add_blank_vote_candidacy` inserta el candidato reservado **"Voto En Blanco"** (id `00000000-0000-0000-0000-000000000000`, ver `src/shared/constants/blank-vote.constants.ts`).
- `scripts/create-user.ts` crea un usuario. Para eso, el rol (`ADMINISTRATOR` o `AUDITOR`) ya tiene que existir en la tabla `roles`.
- `scripts/electors-sample.csv` y `scripts/electoral-roll-test.csv` son archivos de ejemplo para las cargas masivas.
- `scripts/cleanup-e2e-data.ts` limpia los datos que dejan los tests E2E.

**Roles iniciales (obligatorio en un entorno nuevo)**: ninguna migración ni seed crea los roles, así que se insertan a mano **antes** de crear la cuenta administrativa con `scripts/create-user.ts`:

```bash
docker exec -i votium-postgres psql -U postgres -d votium <<'SQL'
INSERT INTO roles (id, name) VALUES
  (gen_random_uuid()::text, 'ADMINISTRATOR'),
  (gen_random_uuid()::text, 'AUDITOR')
ON CONFLICT (name) DO NOTHING;
SQL
```

---

## 5. Variables de entorno

La validación se hace al arrancar con Joi, en `src/config/envs.ts` (aplicación) y `src/fabric/config/fabric.config.ts` (Fabric).

| Variable | Descripción | Obligatoria | Ejemplo / por defecto |
|---|---|---|---|
| `PORT` | Puerto HTTP | Sí | `3000` |
| `DATABASE_URL` | Cadena de conexión a PostgreSQL | Sí | `postgresql://postgres:postgres@localhost:5432/votium?schema=public` |
| `JWT_SECRET` | Secreto con el que se firma el JWT | Sí | `cambia-esto-por-un-secreto-largo` |
| `JWT_EXPIRES_IN` | Vida del JWT y de la cookie, en segundos | No | `3600` |
| `SMTP_HOST` | Host SMTP | Sí | `smtp.example.com` |
| `SMTP_PORT` | Puerto SMTP | Sí | `587` |
| `SMTP_SECURE` | TLS directo | No | `false` |
| `SMTP_USER` | Usuario SMTP | Sí | `no-reply@example.com` |
| `SMTP_PASS` | Contraseña SMTP | Sí | `<app-password>` |
| `EMAIL_FROM` | Remitente de los correos | Sí | `no-reply@example.com` |
| `AUTH_COOKIE_NAME` | Nombre de la cookie de sesión | No | `access_token` |
| `AUTH_COOKIE_SECURE` | Atributo `Secure`. Tiene que ser `true` si `NODE_ENV=production` | No | `true` |
| `AUTH_COOKIE_SAMESITE` | `strict` \| `lax` \| `none` (`none` exige `Secure`) | No | `lax` |
| `AUTH_COOKIE_DOMAIN` | Dominio de la cookie | No | `example.com` |
| `CORS_ORIGINS` | Orígenes permitidos, separados por comas | No | `http://localhost:5173` |
| `ELECTION_AUTO_CLOSE_ENABLED` | Activa el cierre automático de elecciones vencidas | No | `true` (ver sección 21: el cron está comentado) |
| `ELECTOR_DIRECT_LOGIN_ENABLED` | Habilita `POST /auth/electors/login-direct`, un login sin MFA pensado solo para pruebas | No | `false` |
| `KEY_STORE` | Dónde se guardan las claves RSA de cada elección: `memory` \| `aws` | No | `aws` |
| `NODE_ENV` | Entorno (`production` endurece la validación de la cookie) | No | `production` |
| `FABRIC_ENABLED` | Activa la integración con Fabric | No | `true` |
| `FABRIC_WRITER_DIR` | Directorio con `api-identity.json`, `client-tls.json` y `connection.json` | Sí, si `FABRIC_ENABLED=true` | `/run/secrets/fabric-writer` |
| `FABRIC_AUDITOR_DIR` | Directorio de la identidad auditora | No | `/run/secrets/fabric-auditor` |
| `FABRIC_KEEPALIVE_MS` | Keepalive gRPC (mínimo 60000) | No | `120000` |
| `FABRIC_EVALUATE_TIMEOUT_MS` | Timeout de las consultas | No | `10000` |
| `FABRIC_ENDORSE_TIMEOUT_MS` | Timeout del endorsement | No | `30000` |
| `FABRIC_SUBMIT_TIMEOUT_MS` | Timeout del submit | No | `15000` |
| `FABRIC_COMMIT_STATUS_TIMEOUT_MS` | Timeout del estado de commit | No | `60000` |
| `FABRIC_MAX_ATTEMPTS` | Reintentos (1–5) | No | `3` |
| `FABRIC_RETRY_BASE_MS` | Backoff base | No | `250` |
| `FABRIC_MAX_CONCURRENT_SUBMITS` | Semáforo de submits concurrentes | No | `32` |
| `FABRIC_LOG_CAUSE` | Registra la causa cruda (truncada) de los errores | No | `false` |
| `VOTE_MARKS_CRON` | Con `off`, desactiva el job `flush-vote-marks` | No | `off` |
| `BOOTSTRAP_FIRST_NAME` / `BOOTSTRAP_LAST_NAME` / `BOOTSTRAP_EMAIL` / `BOOTSTRAP_PASSWORD` / `BOOTSTRAP_ROLE` | Datos que usa solo `scripts/create-user.ts` | Solo para el script | `ADMINISTRATOR` |
| `AWS_REGION` y credenciales de AWS | Las lee el AWS SDK, que usa la cadena estándar de credenciales | Si `KEY_STORE=aws` | `us-east-1` |
| `FAULT_KUBE_CONTEXT`, `FAULT_NAMESPACE`, `FAULT_VERBOSE`, `IT_SHOW`, `IT_WINDOW_MS` | Las usan solo los CLI `src/fabric/cli/*` | No | — |

---

## 6. Estructura del repositorio

```
.
├── src/
│   ├── main.ts                 # Bootstrap: prefijo /api/v1, CORS, cookies, pipes, filtro global y Swagger
│   ├── app.module.ts           # Módulo raíz
│   ├── config/                 # envs.ts: validación Joi de las variables
│   ├── fabric/                 # Cliente de Hyperledger Fabric (configuración, credenciales, invoker, errores, health, CLI)
│   ├── shared/                 # Transversal: Prisma, excepciones, paginación, firma ciega, constantes, hasher del votante
│   └── modules/                # Un módulo por bounded context
│       ├── auth/               # Login, MFA, recuperación de contraseña, guards y cookie
│       ├── iam/                # Usuarios internos y logs de auditoría
│       ├── electors/           # Electores, área "me" del elector y certificados
│       ├── candidates/         # Candidatos
│       ├── candidacies/        # Candidaturas (candidato ↔ elección) y tarjetón
│       ├── elections/          # Elecciones, ciclo de vida, padrón electoral y resultados
│       ├── voting/             # Firma ciega, emisión de votos y marcas de "votó"
│       ├── dashboard/          # Métricas del panel
│       ├── reporting/          # Reportes por elección
│       ├── auditing/           # Bitácora de operaciones en blockchain (audit_logs_blockchain)
│       └── health/             # GET /health
├── prisma/                     # schema.prisma y migraciones
├── generated/prisma/           # Cliente Prisma generado (no se edita)
├── test/                       # Tests de integración (*.int.spec.ts) y E2E (*.e2e-spec.ts)
├── scripts/                    # create-user, limpieza E2E y CSV de ejemplo
├── docs/                       # ARCHITECTURE, TESTING, NAMING_CONVENTIONS, AGENTS
├── specs/, plans/              # Especificaciones y planes de cada tarea (ts-XXX)
├── Dockerfile, docker-compose.yaml
└── .github/workflows/ci.yaml
```

Cada módulo de `src/modules/<modulo>/` sigue esta estructura:

| Capa | Carpeta | Responsabilidad |
|---|---|---|
| Dominio | `domain/` | Entidades, value objects, errores de dominio e interfaces de repositorio. Sin dependencias de framework. |
| Aplicación | `application/` | Casos de uso (`*.use-case.ts`), puertos, DTO de aplicación, eventos y listeners. |
| Infraestructura | `infrastructure/` | Repositorios Prisma, mappers, adaptadores (Fabric, correo, AWS) y jobs. |
| Presentación | `presentation/` | Controladores, DTO HTTP (con decoradores Swagger y class-validator), presenters y guards. |

---

## 7. Arquitectura

Es un **monolito modular** con **Clean Architecture / hexagonal** (puertos y adaptadores) organizado por dominio. El detalle está en `docs/ARCHITECTURE.md` y las convenciones de nombres en `docs/NAMING_CONVENTIONS.md`.

**Patrones usados**

- Casos de uso como unidad de lógica de aplicación.
- Repositorios con interfaz en `domain/` e implementación Prisma en `infrastructure/`, inyectados por token.
- Puertos para los servicios externos: `ElectionLedgerPort`, `VoteProcessingPort`, `SignerPort`, `VoterHasherPort`, entre otros.
- Value objects (`ElectionStatus`, `ElectionCodeVO`, `RoleName`) y una máquina de estados explícita (`ELECTION_TRANSITIONS` en `src/modules/elections/domain/entities/election.entity.ts`).
- Presenters que convierten las entidades en DTO de respuesta.
- Eventos internos (`election.validated`, `election.published`) para el trabajo asíncrono contra Fabric.
- Excepciones de dominio con código, que un filtro global traduce a HTTP.

**Flujo de una petición**

1. Express recibe la petición y `cookie-parser` lee la cookie.
2. Se aplica CORS, que admite credenciales y solo los orígenes de la lista.
3. Se resuelve la ruta con el prefijo `/api/v1`, salvo `/health`.
4. Corren los guards: `JwtAuthGuard` y luego `RolesGuard`, `ElectorGuard` o `BallotAccessGuard`.
5. `ValidationPipe` valida el body y la query (`whitelist`, `forbidNonWhitelisted`, `transform`).
6. El controlador llama al caso de uso, que usa repositorios (Prisma) y puertos (Fabric, firma, correo).
7. El presenter arma el DTO de respuesta.
8. Si algo falla, `GlobalExceptionFilter` devuelve un JSON de error estándar.

```mermaid
flowchart LR
  Web[Frontend web] -->|HTTPS + cookie access_token| API
  subgraph API[Votium API - NestJS]
    MW[cookie-parser / CORS] --> G[Guards JWT + Rol]
    G --> VP[ValidationPipe]
    VP --> C[Controllers]
    C --> UC[Use cases]
    UC --> R[Repositorios Prisma]
    UC --> P[Puertos]
    UC -.eventos.-> L[Listeners]
    L --> P
    J[Cron jobs] --> UC
    EF[GlobalExceptionFilter]
  end
  R --> PG[(PostgreSQL)]
  P --> F[(Hyperledger Fabric)]
  P --> SM[AWS Secrets Manager]
  P --> SMTP[Servidor SMTP]
```

---

## 8. Autenticación y autorización

**Mecanismo**: un JWT firmado con `JWT_SECRET` que viaja **solo en una cookie `HttpOnly`** (`AUTH_COOKIE_NAME`, por defecto `access_token`). No se acepta en el header `Authorization`. Ver `src/modules/auth/presentation/services/auth-cookie.service.ts` y `src/modules/auth/presentation/guards/jwt-auth.guard.ts`.

**Cómo se obtiene el token (login con MFA por correo)**

```mermaid
sequenceDiagram
  participant W as Web
  participant A as API
  participant DB as PostgreSQL
  participant M as SMTP
  W->>A: POST /api/v1/auth/login {email, password}
  A->>DB: valida credenciales y crea el MFA challenge (OTP hasheado)
  A->>M: envía el OTP de 6 dígitos (vence en 5 min)
  A-->>W: 200 {mfaRequired: true, sessionId, expiresIn, message}
  W->>A: POST /api/v1/auth/mfa/verify {sessionId, code}
  A->>DB: valida el OTP (máximo 5 intentos) y lo consume
  A-->>W: 201 Set-Cookie: access_token=JWT (HttpOnly) {expiresIn}
  W->>A: GET /api/v1/auth/me (con la cookie)
```

- El elector sigue el mismo flujo en `/auth/electors/login`, `/auth/electors/mfa/verify` y `/auth/electors/mfa/resend`.
- El reenvío del OTP tiene un cooldown de 60 s (`src/shared/constants/mfa.constants.ts`).
- `POST /auth/electors/login-direct` emite la cookie sin MFA. Solo funciona si `ELECTOR_DIRECT_LOGIN_ENABLED=true` y está pensado para cuentas de prueba.
- **Renovación**: no hay refresh token. Cuando el JWT vence (`JWT_EXPIRES_IN`), hay que hacer login de nuevo.
- **Logout**: `POST /auth/logout` borra la cookie (`Max-Age=0`). No hay lista de revocación del lado del servidor.
- **Recuperación de contraseña**: `forgot-password` envía un código que vence en 15 min y admite 5 intentos. Después, `reset-password` exige una contraseña con minúscula, mayúscula y carácter especial. La respuesta de `forgot-password` es genérica para no revelar si la cuenta existe.

**Roles y actores**

| Actor | Cómo se identifica en el JWT | Guard |
|---|---|---|
| `ADMINISTRATOR` | claim `role` | `JwtAuthGuard` + `RolesGuard` + `@Roles(...)` |
| `AUDITOR` | claim `role` | Igual que el anterior. En general, solo tiene acceso de lectura. |
| Elector (votante) | `actorType: 'ELECTOR'` y sin `role` | `JwtAuthGuard` + `ElectorGuard` |
| Tarjetón | admin, auditor o elector | `JwtAuthGuard` + `BallotAccessGuard` |

**Endpoints públicos (sin autenticación)**: `GET /`, `GET /health`, `POST /auth/login`, `POST /auth/mfa/verify`, `POST /auth/mfa/resend`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/logout`, los mismos endpoints bajo `/auth/electors/*` (excepto `me`), `GET /vote-processing/elections/:electionId/ballot` y `POST /vote-processing/elections/:electionId/votes`. Este último es anónimo a propósito y tiene rate limit.

---

## 9. Modelo de datos

Fuente: `prisma/schema.prisma`. El cliente se genera en `generated/prisma`.

```mermaid
erDiagram
  ROLE ||--o{ USER : tiene
  USER ||--o{ AUDIT_LOG : genera
  USER ||--o{ MFA_CHALLENGE : ""
  USER ||--o{ PASSWORD_RECOVERY_CODE : ""
  USER ||--o{ ELECTION_STATUS_HISTORY : "cambia (nullable)"
  USER ||--o{ REPORT : ""
  USER ||--o{ NOTIFICATION : ""
  ELECTION ||--o{ CANDIDACY : ""
  CANDIDATE ||--o{ CANDIDACY : ""
  CANDIDACY ||--o{ RESULT : ""
  ELECTION ||--o{ RESULT : ""
  ELECTION ||--o{ ELECTORAL_ROLL : ""
  ELECTOR ||--o{ ELECTORAL_ROLL : ""
  ELECTORAL_ROLL ||--o| CERTIFICATE : ""
  ELECTION ||--o{ CERTIFICATE : ""
  ELECTION ||--o{ ELECTION_STATUS_HISTORY : ""
  ELECTION ||--o{ REPORT : ""
  ELECTION ||--o{ NOTIFICATION : ""
  ELECTOR ||--o{ ELECTOR_MFA_CHALLENGE : ""
  ELECTOR ||--o{ ELECTOR_PASSWORD_RECOVERY_CODE : ""
  ELECTION {
    uuid id PK
    string election_code UK "ELECTION-MMYYYY-XXXX"
    string name UK
    date start_date
    time start_time
    date end_date
    time end_time
    enum current_status
    bool blank_vote_enabled
    string signing_public_key
  }
  CANDIDATE {
    uuid id PK
    string student_code UK
    string identification_number UK
    bool es_voto_en_blanco
    datetime deleted_at
  }
  CANDIDACY {
    uuid id PK
    uuid candidate_id FK
    uuid election_id FK
    int position_number
  }
  ELECTOR {
    uuid id PK
    string email UK
    string student_code UK
    string identification UK
    string program_code
    datetime deleted_at
  }
  ELECTORAL_ROLL {
    uuid id PK
    uuid election_id FK
    uuid elector_id FK
    bool has_voted
  }
  CERTIFICATE {
    uuid id PK
    string verification_code UK
  }
  VOTE_CREDENTIAL {
    uuid election_id PK
    uuid elector_id PK
    string voter_hash
    string blinded_message_hash
    text blind_signature
    enum mark_status
  }
  AUDIT_LOGS_BLOCKCHAIN {
    bigint id PK
    string actor_id
    string action_type
    string entity_type
    string entity_id
    enum status
    json details
  }
```

**Notas clave**

- El modelo Prisma `Candiday` corresponde a la tabla `candidacies`. Tiene dos restricciones de unicidad: `(candidate_id, election_id)` y `(position_number, election_id)`.
- `ElectionCodeCounter` (`election_code_counters`) es un contador correlativo por período `MMYYYY` que se usa para generar el `election_code`.
- `VoteCredential` guarda la firma ciega que se emitió por elector y elección. Su `mark_status` puede ser `NONE`, `REPORTED`, `MARKED` o `REJECTED`. No guarda el voto.
- `AuditLogsBlockchain` registra el estado de cada operación sobre Fabric: `SUCCESS`, `PARTIAL_SUCCESS`, `FAILED`, `PENDING` o `COMPENSATED`.
- Hay borrado lógico (`deleted_at`) en `users`, `candidates` y `electors`.
- Índices: `mfa_challenges(user_id)`, `electoral_rolls(elector_id)`, `vote_credentials(election_id, mark_status)`, `audit_logs_blockchain(actor_id)`, `(entity_id, entity_type)` y `(action_type)`, además de los índices de recuperación y MFA por usuario o elector.
- Estados de elección (`StatusElection`): `PENDING`, `FINALIZING`, `SYNC_ERROR`, `CREATED`, `ACTIVE`, `CLOSED`, `PUBLISHED` y `CANCELLED`.

**Migraciones**

```bash
# Crear una migración nueva en desarrollo, a partir de cambios en schema.prisma
npx prisma migrate dev --name descripcion_del_cambio

# Aplicar las migraciones pendientes (CI, producción)
npx prisma migrate deploy

# Regenerar el cliente
npx prisma generate
```

---

## 10. Referencia de endpoints

- **Base**: `/api/v1`, salvo `/health`.
- **Swagger UI**: `/api/v1/docs`, generado con `@nestjs/swagger` en `src/main.ts`. Es la fuente más detallada para ver esquemas y ejemplos.
- **Paginación estándar**: query `page` (por defecto 1) y `limit` (por defecto 10). Las respuestas paginadas tienen la forma `{ data: [...], meta: { page, limit, total, totalPages } }` (`src/shared/pagination`).
- **Errores**: todos usan el formato de la sección 11. Además de los códigos de cada endpoint, cualquier endpoint protegido puede devolver `401` (sin cookie o con token inválido) y `403` (rol no permitido), y cualquier body inválido devuelve `400`.

Abreviaturas usadas en la columna **Auth**: **A** = ADMINISTRATOR, **Au** = AUDITOR, **E** = elector, **JWT** = cualquier token válido, **—** = público.

### 10.1 Sistema

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/` | — | Responde con un texto de prueba (`"hola mondo"`). |
| GET | `/health` | — | Estado de la base de datos y de Fabric. Devuelve `503` si alguno de los dos está caído. |

```json
// GET /health → 200
{ "status": "up", "info": { "uptimeSeconds": 1234, "database": "up", "fabric": "up" }, "timestamp": "2026-12-11T15:00:00.000Z" }
```

### 10.2 Auth (usuarios internos) — `src/modules/auth/presentation/controllers/auth.controller.ts`

| Método | Ruta | Auth | Body | Respuesta |
|---|---|---|---|---|
| POST | `/auth/login` | — | `{ email, password }` | 200 `{ mfaRequired, sessionId, expiresIn, message }` |
| POST | `/auth/mfa/verify` | — | `{ sessionId, code }` | 201 `{ expiresIn }` + `Set-Cookie` |
| POST | `/auth/mfa/resend` | — | `{ sessionId }` | 201 `{ message }` |
| POST | `/auth/logout` | — | — | 200 `{ message }` y borra la cookie |
| POST | `/auth/forgot-password` | — | `{ email }` | 200 `{ message }` (mensaje genérico) |
| POST | `/auth/reset-password` | — | `{ email, code, newPassword }` | 200 `{ message }` |
| GET | `/auth/me` | A, Au | — | `{ user: { id, role, name, email } }` |

```bash
curl -i -c cookies.txt -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"admin@example.com","password":"Cambiar123!"}'
curl -i -c cookies.txt -X POST http://localhost:3000/api/v1/auth/mfa/verify \
  -H 'Content-Type: application/json' -d '{"sessionId":"<sessionId>","code":"123456"}'
curl -b cookies.txt http://localhost:3000/api/v1/auth/me
```

Errores: `401 INVALID_CREDENTIALS` / `INVALID_TOKEN`, `400 RECOVERY_CODE_INVALID`, `410 RECOVERY_CODE_EXPIRED`, `409 RECOVERY_CODE_ALREADY_USED`, `429 TOO_MANY_REQUESTS` (cooldown del reenvío), `500 EMAIL_DELIVERY_ERROR`.

### 10.3 Auth de electores — `/auth/electors`

| Método | Ruta | Auth | Body |
|---|---|---|---|
| POST | `/auth/electors/login` | — | `{ email, password }` → `{ mfaRequired, sessionId, expiresIn, message }` |
| POST | `/auth/electors/login-direct` | — (solo si el flag está activo) | `{ email, password }` → cookie |
| POST | `/auth/electors/mfa/verify` | — | `{ sessionId, code }` → 201 + cookie |
| POST | `/auth/electors/mfa/resend` | — | `{ sessionId }` |
| POST | `/auth/electors/forgot-password` | — | `{ email }` |
| POST | `/auth/electors/reset-password` | — | `{ email, code, newPassword }` |
| GET | `/auth/electors/me` | E | → `{ user: { id, role, name, email } }` |

### 10.4 Usuarios — `/users` (`src/modules/iam/presentation/controllers/users.controller.ts`)

| Método | Ruta | Auth | Parámetros |
|---|---|---|---|
| POST | `/users` | A | body `{ firstName, lastName, email, password, roleId, status? }` |
| GET | `/users` | A, Au | query `page, limit, search?, role?, status?` |
| GET | `/users/:id` | A, Au | path `id` |
| PATCH | `/users/:id/activate` | A | path `id` (UUID) |
| PATCH | `/users/:id/deactivate` | A | path `id` (UUID) |
| DELETE | `/users/:id` | A | 204 |

```json
// POST /users → 201
{ "id": "uuid", "firstName": "Ana", "lastName": "Pérez", "email": "ana@example.com",
  "role": { "id": "uuid", "name": "AUDITOR" }, "status": "ACTIVE", "createdAt": "2026-08-29T15:00:00.000Z" }
```

Errores: `409 EMAIL_CONFLICT`, `USER_ALREADY_ACTIVE`, `USER_ALREADY_DISABLED`, `USER_ALREADY_DELETED`, `LAST_AUDITOR`; `403 USER_SELF_DISABLE`, `USER_SELF_DELETE`; `404 USER_NOT_FOUND`, `ROLE_NOT_FOUND`.

### 10.5 Logs de auditoría — `/logs`

| Método | Ruta | Auth | Query |
|---|---|---|---|
| GET | `/logs` | A, Au | `page, limit, userId?, startDate?, endDate?` (YYYY-MM-DD) → `{ data: [{ id, userName, action, reason, details, timestamp }], meta }` |

Errores: `400 AUDIT_LOG_INVALID_DATE`, `AUDIT_LOG_INVALID_DATE_RANGE`.

### 10.6 Candidatos — `/candidates`

| Método | Ruta | Auth | Parámetros |
|---|---|---|---|
| GET | `/candidates` | A, Au | query `page, limit, firstName?, lastName?, name?, programCode?, …` |
| GET | `/candidates/:id` | A, Au | — |
| POST | `/candidates` | A | body `{ firstName, lastName, studentCode, programCode, identificationNumber, companion*?, email?, phone? }` |
| PUT | `/candidates/:id` | A | body con los mismos campos opcionales (no se puede cambiar `studentCode`) |
| PATCH | `/candidates/:id/activate` | A | — |
| PATCH | `/candidates/:id/deactivate` | A | 204 |
| DELETE | `/candidates/:id` | A | 204 (borrado lógico) |

Errores: `409 CANDIDATE_CONFLICT`, `CANDIDATE_ALREADY_ACTIVE`; `400 CANDIDATE_COMPANION_INCOMPLETE`; `404 CANDIDATE_NOT_FOUND`.

### 10.7 Electores — `/electors`

| Método | Ruta | Auth | Parámetros / descripción |
|---|---|---|---|
| GET | `/electors` | A, Au | query `page, limit, programCode?, studentCode?, name?, …` |
| GET | `/electors/:id` | A, Au | Detalle del elector con sus elecciones |
| PUT | `/electors/:id` | A | body `{ firstName, lastName, identification, studentCode, programCode, email }` |
| POST | `/electors/import` | A | `multipart/form-data`, campo `file` (CSV de hasta 5 MB) → `{ message, processed, created, failed }` |
| GET | `/electors/template/csv` | A | Descarga la plantilla CSV |
| POST | `/electors/:id/has-voted` | JWT | body `{ electionId }` → `{ electionId, electorId, hasVoted }` |
| GET | `/electors/:id/scheduled-elections/count` | A, Au | → `{ count }` |
| GET | `/electors/:id/elections` | E | query `page, limit, electionCode?, status?, hasVoted?, …` |
| PATCH | `/electors/:id/activate` \| `/deactivate` | A | — |
| DELETE | `/electors/:id` | A | 204 |
| GET | `/electors/me/participation` | E | → `{ participatedElections, activeElections, participation }` |
| GET | `/electors/me/elections/upcoming` | E | Elecciones próximas y activas, con `participationPercentage` y `hasVoted` |
| GET | `/electors/me/certificates` | E | Lista paginada de certificados |
| GET | `/electors/me/elections/:electionId/certificate` | E | → `{ electionName, votingDate, voterName, voterCode, verificationCode }` |

Errores: `404 ELECTOR_NOT_FOUND`, `409 ELECTOR_CONFLICT`, `ELECTOR_ALREADY_INACTIVE`, `CERTIFICATE_NOT_AVAILABLE`.

### 10.8 Elecciones — `/elections` (`src/modules/elections/presentation/controllers/elections.controller.ts`)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/elections` | A, Au | query `page, limit, name?, status?, …` (fechas). Paginado. |
| GET | `/elections/:id` | JWT | Detalle con `statusHistory`, `candidacies` y `registeredVoters` |
| POST | `/elections` | A | Crea la elección en estado `PENDING` |
| PUT | `/elections/:id` | A | Edita la elección. Solo se puede si es editable. |
| DELETE | `/elections/:id` | A | 204. Solo si es borrable y no tiene candidaturas. |
| POST | `/elections/:id/finalize` | A | 202. Pasa de `PENDING` a `FINALIZING` y se registra en Fabric de forma asíncrona. |
| POST | `/elections/:id/start` | A | `CREATED → ACTIVE`, solo dentro del horario |
| POST | `/elections/:id/close` | A | `ACTIVE → CLOSED`, una vez cumplida la hora de fin y sin marcas pendientes |
| POST | `/elections/:id/publish` | A | `CLOSED → PUBLISHED`. Dispara la sincronización de resultados. |
| POST | `/elections/:id/cancel` | A | Pasa a `CANCELLED` desde cualquier estado no terminal |
| GET | `/elections/:id/results` | JWT | → `{ electionId, total, registeredVoters, electionStatus, candidacies: [{ candidateId, name, votes }] }` |
| GET | `/elections/:id/results/synchronize` | A | Fuerza la sincronización de resultados desde Fabric |

```json
// POST /elections (body)
{ "name": "Consejo Estudiantil 2026", "description": "Elección anual",
  "startDate": "2026-12-15", "startTime": "08:00:00", "endDate": "2026-12-15", "endTime": "18:00:00",
  "blankVoteEnabled": true }
// 201
{ "id": "uuid", "electionCode": "ELECTION-122026-0001", "name": "Consejo Estudiantil 2026", "description": "Elección anual",
  "startDate": "2026-12-15", "startTime": "08:00:00", "endDate": "2026-12-15", "endTime": "18:00:00",
  "currentStatus": "PENDING", "blankVoteEnabled": true, "createdAt": "2026-12-11T15:00:00.000Z" }
```

> `blankVoteEnabled` es opcional en el body de creación (`src/modules/elections/application/dtos/create-election.dto.ts`). Si se omite, toma el valor `false`.

Errores: `404 ELECTION_NOT_FOUND`; `409 ELECTION_NAME_CONFLICT`, `ELECTION_CODE_CONFLICT`, `ELECTION_CODE_EXHAUSTED`, `ELECTION_NOT_EDITABLE`, `ELECTION_NOT_DELETABLE`, `ELECTION_HAS_CANDIDATES`, `ELECTION_STATUS_TRANSITION_INVALID`, `ELECTION_MISSING_ELECTORAL_ROLL`, `ELECTION_NO_CANDIDATES`, `ELECTION_NOT_PUBLISHED`, `RESULTS_SYNC_INCONSISTENT`, `PENDING_MARKS`; `422 ELECTION_NOT_WITHIN_SCHEDULE`, `ELECTION_NOT_ENDED`; `400 ELECTION_INVALID_DATE`, `ELECTION_INVALID_TIME`, `ELECTION_INVALID_DATE_RANGE`; `503` cuando Fabric no está disponible.

### 10.9 Padrón electoral — `/elections/:electionId/electoral-roll`

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `…/template` | A | Plantilla CSV del padrón |
| POST | `…/import` | A | `multipart` con el campo `file` (CSV de hasta 5 MB) → `{ totalRows, registered, alreadyRegistered, notFound, invalidRows, errors: [{ row, reason, message }] }` |
| POST | `…` | A | Registro manual: `{ electors: [{ studentCode, programCode }] }` |
| GET | `…` | A, Au | Resumen: `{ electionName, registeredVoters }` |
| GET | `…/electors` | A, Au | query `page, limit, programCode?, studentCode?, name?` |
| PATCH | `…/electors/:electorId` | A | `{ firstName?, lastName?, email?, studentCode?, programCode? }` |
| DELETE | `…/electors/:electorId` | A | 204 |

Errores: `404 ELECTORAL_ROLL_NOT_FOUND`, `409 ELECTION_NOT_MODIFIABLE`, `ELECTION_NOT_REGISTERABLE`.

### 10.10 Candidaturas y tarjetón

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/elections/:electionId/candidacies` | A | `{ candidateId }` → `{ id, electionId, candidateId, positionNumber, imageUrl, createdAt }` |
| GET | `/elections/:electionId/candidacies` | A, Au | query `page, limit, candidateName?` |
| DELETE | `/elections/:electionId/candidacies/:candidacyId` | A | 204 |
| PATCH | `/candidacies/:id` | A | `{ positionNumber?, imageUrl? }` (con `imageUrl: null` se borra la foto) |
| GET | `/elections/:electionId/ballot` | A, Au, E | Tarjetón: `{ election, candidacies, blankVote: { id, enabled } }` |

Errores: `409 CANDIDACY_DUPLICATE`, `ELECTION_NOT_ELIGIBLE_FOR_CANDIDACY`, `BLANK_VOTE_DISABLED`, `BLANK_VOTE_CANDIDACY_MANAGED`; `404 CANDIDACY_NOT_FOUND`.

### 10.11 Votación anónima — `/vote-processing/elections/:electionId` (`src/modules/voting/presentation/controllers/voting.controller.ts`)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `…/ballot` | — | Tarjetón público, que incluye la clave pública de firma |
| GET | `…/signature/status` | JWT | Estado de la credencial del votante |
| POST | `…/signature` | JWT | body `{ blindedMessage }` → `{ blindSignature }` |
| POST | `…/votes` | — (30 peticiones/min por IP) | body `{ candidateId, nullifier, signature }` → `{ accepted, txId, recovered }` |
| POST | `…/voted` | JWT | 204. El elector informa que ya votó. |

```mermaid
sequenceDiagram
  participant W as Web (elector)
  participant A as API
  participant DB as PostgreSQL
  participant F as Fabric
  participant K as Key store (AWS SM / memoria)
  W->>A: GET /vote-processing/elections/{id}/ballot
  A-->>W: candidatos + clave pública RSA
  Note over W: genera el nullifier y lo "ciega"
  W->>A: POST …/signature {blindedMessage} (con cookie)
  A->>F: getVoterStatus(voterHash) e issueToken
  A->>K: firma ciega con la clave de la elección
  A->>DB: guarda VoteCredential (sin voto)
  A-->>W: {blindSignature}
  Note over W: quita el cegado y obtiene la firma válida
  W->>A: POST …/votes {candidateId, nullifier, signature} (sin cookie)
  A->>A: verifica la firma RSA
  A->>F: castVote
  A-->>W: {accepted, txId}
  W->>A: POST …/voted (con cookie)
  A->>DB: mark_status = REPORTED
  Note over A,F: Job cada 10 min: markVotedBatch en lotes barajados de 500
```

Errores: `403 NOT_IN_ROLL`, `409 ALREADY_VOTED`, `TOKEN_ACTIVE`, `SIGANATURE_ALREADY_ISSUED` (así está escrito en el código), `VOTE_ALREADY_REGISTERED`, `ELECTION_NOT_ACTIVE`; `422 INVALID_SIGNATURE`, `INVALID_BLINDED_MESSAGE`; `404 NO_SIGNATURE_ISSUED`; `429` por rate limit; `503 FABRIC_UNAVAILABLE`.

### 10.12 Dashboard — `/dashboard` (A, Au)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/dashboard/summary` | Resumen general del sistema |
| GET | `/dashboard/elections/status` | Conteo de elecciones por estado |
| GET | `/dashboard/elections/upcoming` | Próximas elecciones (query `UpcomingElectionsQueryDto`) |
| GET | `/dashboard/activity/recent` | Actividad reciente |

### 10.13 Reportes — `/reports/elections/:electionId` (A, Au)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `…/participation` | Participación de la elección |
| GET | `…/participation/programs` | Participación por programa académico |
| GET | `…/lifecycle` | Línea de tiempo de los estados |

Errores: `409 ELECTION_REPORT_NOT_AVAILABLE`, `404 ELECTION_NOT_FOUND`.

---

## 11. Manejo de errores

Todas las respuestas de error pasan por `src/shared/exceptions/filters/global-exception.filter.ts` y tienen esta forma:

```json
{
  "statusCode": 409,
  "error": "ELECTION_NAME_CONFLICT",
  "message": "Ya existe una elección con ese nombre",
  "timestamp": "2026-12-11T15:00:00.000Z",
  "path": "/api/v1/elections"
}
```

- **Excepciones de dominio** (`DomainException` con `code`): `error` es el código y el status sale de la tabla `DOMAIN_CODE_TO_HTTP`. Si el código no está en la tabla, se devuelve `500`.
- **Excepciones HTTP de Nest**: `error` es el nombre de la clase sin el sufijo `Exception`, por ejemplo `Conflict` o `BadRequest`. En los errores de validación, `message` es un arreglo.
- **Errores no controlados**: se devuelve `500 INTERNAL_SERVER_ERROR` con un mensaje genérico.
- **Errores de Fabric**: se traducen en `src/fabric/errors/error-translator.ts` y `fabric-exception.filter.ts`. Por ejemplo, `503 FABRIC_UNAVAILABLE`.

**Catálogo resumido** (la tabla completa está en `DOMAIN_CODE_TO_HTTP`):

| HTTP | Códigos |
|---|---|
| 400 | `BAD_REQUEST`, `RECOVERY_CODE_INVALID`, `CANDIDATE_COMPANION_INCOMPLETE`, `ELECTION_INVALID_*`, `AUDIT_LOG_INVALID_*` |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN` |
| 403 | `FORBIDDEN`, `USER_SELF_DISABLE`, `USER_SELF_DELETE`, `NOT_ELIGIBLE` |
| 404 | `NOT_FOUND`, `USER_NOT_FOUND`, `ROLE_NOT_FOUND`, `ELECTOR_NOT_FOUND`, `CANDIDATE_NOT_FOUND`, `ELECTION_NOT_FOUND`, `ELECTORAL_ROLL_NOT_FOUND`, `CANDIDACY_NOT_FOUND`, `BALLOT_RECEIPT_NOT_FOUND` |
| 409 | `*_CONFLICT`, `USER_ALREADY_*`, `LAST_AUDITOR`, `ELECTION_NOT_*`, `ELECTION_STATUS_TRANSITION_INVALID`, `ELECTION_HAS_*`, `CANDIDACY_DUPLICATE`, `BLANK_VOTE_*`, `VOTE_ALREADY_REGISTERED`, `IDEMPOTENCY_KEY_CONFLICT`, `RESULTS_*`, `CERTIFICATE_NOT_AVAILABLE`, `ELECTION_REPORT_NOT_AVAILABLE` |
| 410 | `GONE`, `RECOVERY_CODE_EXPIRED` |
| 422 | `VALIDATION_ERROR`, `ELECTION_NOT_WITHIN_SCHEDULE`, `ELECTION_NOT_ENDED`, `ELECTION_START_REQUIRES_USER`, `INVALID_PROOF`, `INVALID_SIGNATURE`, `INVALID_BLINDED_MESSAGE` |
| 429 | `TOO_MANY_REQUESTS` |
| 500 | `INTERNAL_SERVER_ERROR`, `EMAIL_DELIVERY_ERROR`, `BLANK_VOTE_CANDIDATE_NOT_FOUND` |
| 503 | `FABRIC_UNAVAILABLE` |

---

## 12. Validaciones y reglas de negocio

- **Validación global**: `whitelist` + `forbidNonWhitelisted`. Cualquier campo que no esté en el DTO produce un `400`.
- **Ciclo de vida** (`ELECTION_TRANSITIONS` en `src/modules/elections/domain/entities/election.entity.ts`):

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> FINALIZING: finalize (requiere padrón y candidatos)
  FINALIZING --> CREATED: registrada en Fabric
  FINALIZING --> SYNC_ERROR
  SYNC_ERROR --> FINALIZING
  CREATED --> ACTIVE: start (dentro del horario)
  ACTIVE --> CLOSED: close (hora de fin cumplida y sin marcas pendientes)
  CLOSED --> PUBLISHED: publish (sincroniza resultados)
  PENDING --> CANCELLED
  CREATED --> CANCELLED
  ACTIVE --> CANCELLED
  CLOSED --> CANCELLED
  FINALIZING --> CANCELLED
  SYNC_ERROR --> CANCELLED
  PUBLISHED --> [*]
  CANCELLED --> [*]
```

- Cada transición queda registrada en `election_status_history`. Un `user_id` nulo indica que la transición la hizo el sistema.
- El **código de elección** tiene el formato `ELECTION-MMYYYY-XXXX`, con un correlativo por mes que vive en `election_code_counters`.
- El **nombre de la elección** es único.
- **Voto en blanco**: si `blank_vote_enabled`, la elección recibe automáticamente una candidatura con el candidato reservado (`00000000-…`) en la posición 0. Esa candidatura no se puede gestionar manualmente (`BLANK_VOTE_CANDIDACY_MANAGED`). Las candidaturas reales empiezan en la posición 1.
- **Candidatos**: `student_code` e `identification_number` son únicos. Los datos del acompañante se envían completos o no se envían.
- **Electores**: `email`, `student_code` e `identification` son únicos. Un elector solo puede estar una vez en el padrón de cada elección.
- **Usuarios**: un usuario no puede desactivarse ni eliminarse a sí mismo, y no se puede desactivar o eliminar al último auditor (`LAST_AUDITOR`).
- **Contraseñas**: deben tener al menos una minúscula, una mayúscula y un carácter especial.
- **MFA**: el OTP tiene 6 dígitos, vence en 5 min, admite 5 intentos y se puede reenviar cada 60 s. El código de recuperación vence en 15 min y admite 5 intentos.
- **CSV**: los archivos pueden pesar hasta 5 MB. El resultado informa cada fila inválida con su número y el motivo.
- **Anonimato**: el voto se emite sin cookie, con una firma ciega. La credencial guarda solo el hash del mensaje cegado. Las marcas de "votó" se envían a Fabric en lotes barajados para impedir que se correlacionen con los votos.

---

## 13. Integraciones externas

| Integración | Ubicación | Uso |
|---|---|---|
| Hyperledger Fabric | `src/fabric/` y adaptadores `infrastructure/adapters/fabric-*.adapter.ts` | Registra elecciones, candidatos y padrón; emite tokens, votos y marcas; consulta resultados. Incluye reintentos con backoff, un semáforo de concurrencia y timeouts por fase. |
| AWS Secrets Manager | `src/shared/blind-signature/election-key.service.ts` | Guarda el par RSA de cada elección en el secreto `votium/election/{electionId}/signing-key`. |
| SMTP (nodemailer) | `src/modules/auth/infrastructure/services/*nodemailer*` | Envía los OTP de MFA y los códigos de recuperación. |

**Eventos internos** (`@nestjs/event-emitter`)

- `election.validated` (lo emite `finalize`) → `ElectionValidatedListener` → `RegisterElectionToBlockchainUseCase`.
- `election.published` → `ElectionPublishedListener` → `SyncElectionResultsUseCase`.

**Tareas programadas** (`@nestjs/schedule`)

- `flush-vote-marks` corre cada 10 min (`src/modules/voting/infrastructure/jobs/vote-marks.job.ts`). Se desactiva con `VOTE_MARKS_CRON=off`.
- El cierre automático de elecciones vencidas (`src/modules/elections/infrastructure/services/election-closure-scheduler.service.ts`) tiene el `@Cron` **comentado**.

**Webhooks y colas externas**: no existen.

---

## 14. Seguridad

- **CORS**: lista explícita de orígenes (`CORS_ORIGINS`) con `credentials: true`. No se usa comodín.
- **Cookie**: `HttpOnly`, `Secure` (obligatorio en producción), `SameSite` configurable (`none` exige `Secure`) y `Max-Age` igual a la vida del JWT.
- **Rate limiting**: `ThrottlerModule` en `VotingModule` (100 peticiones/min por defecto), que se aplica solo a `POST …/votes` con un límite de 30/min. No hay rate limit global, ni en login ni en MFA. Esos flujos solo están protegidos por el límite de intentos y el cooldown del OTP.
- **Sanitización**: `ValidationPipe` con whitelist, `ParseUUIDPipe` en los IDs y límite de tamaño en los CSV. Prisma parametriza las consultas.
- **Hashing**: las contraseñas se hashean con `NodeCryptoPasswordHasherService` (`node:crypto`); los OTP y los códigos de recuperación, con SHA-256. El votante se identifica en Fabric con `Sha256VoterHasher`.
- **Secretos**: se leen solo de variables de entorno. Las claves y los certificados de Fabric se leen de directorios montados, nunca de variables. Las claves de las elecciones viven en AWS Secrets Manager. El contenedor corre como el usuario no root `10001`.
- **Logs**: el filtro registra la plantilla de la ruta y no la URL concreta, para que no aparezcan identificadores de boleta. `FABRIC_LOG_CAUSE` está apagado por defecto.

---

## 15. Logging y monitoreo

- Se usa el `Logger` de NestJS, que escribe en stdout:
  - errores 5xx con stack trace (`logger.error`);
  - errores 4xx como `warn`, con el formato `MÉTODO /ruta -> status mensaje`;
  - eventos de los listeners y de los jobs, como lotes rechazados.
- El **health check** `GET /health` revisa la base de datos (`SELECT 1`) y Fabric, y devuelve `503` si alguno falla. Sirve para las probes del orquestador.
- La **bitácora de negocio** se guarda en la tabla `audit_logs` y se consulta con `GET /logs`.
- Las operaciones sobre la blockchain quedan en la tabla `audit_logs_blockchain`, con un estado por operación.
- Para diagnosticar Fabric hay tres comandos: `npm run fabric:smoke` (conectividad), `npm run fabric:it` (integración) y `npm run fabric:faults` (inyección de fallos, usa contexto de Kubernetes).

---

## 16. Testing

Configuración en `jest.config.ts`; estrategia en `docs/TESTING.md`.

| Tipo | Ubicación | Comando |
|---|---|---|
| Unitarios | `src/**/*.spec.ts` | `npm test` |
| Integración (con base de datos real) | `test/**/*.int.spec.ts` | `npm run test:integration` |
| E2E | `test/**/*.e2e-spec.ts` | `npm run test:e2e` |
| Cobertura | — | `npm run test:cov` |

```bash
# Los tests de integración y E2E necesitan PostgreSQL con las migraciones aplicadas
docker compose up -d postgres
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/votium_test npx prisma migrate deploy
npm run test:integration
npx ts-node scripts/cleanup-e2e-data.ts   # limpieza posterior, si hace falta
```

**Pruebas manuales**

- **Swagger UI** en `http://localhost:3000/api/v1/docs`. Usa autenticación por cookie: primero se hace login y luego `mfa/verify` desde el mismo navegador.
- **curl**: ver la sección 10.2. Usa `-c` y `-b cookies.txt` para conservar la cookie. En HTTP local, define `AUTH_COOKIE_SECURE=false`; si no, el cliente no reenvía la cookie.

---

## 17. Build y despliegue

**Build local**

```bash
npm run build          # genera dist/
npm run start:prod     # node dist/src/main.js
docker build -t votium-api .
```

**Dockerfile** multi-stage (`node:24.14.1-alpine`): `deps` (dependencias de producción, incluido el CLI de Prisma) → `builder` (`prisma generate` y `nest build`) → `runner` (usuario 10001, puerto 3000). La imagen incluye `prisma/` y `prisma.config.ts` para poder correr las migraciones.

**CI/CD** (`.github/workflows/ci.yaml`)

- **En los PR hacia `main` o `develop`** corren los jobs `format`, `lint` y `build`. El job de **tests está comentado**.
- **En los tags `vX.Y.Z`**:
  1. Se verifica que el tag pertenezca a `main`.
  2. Se valida el formato semver.
  3. Se autentica en AWS por OIDC (`vars.AWS_ROLE_ARN`, `vars.AWS_REGION`).
  4. Si la imagen no existe en ECR (`vars.ECR_REPOSITORY`), se construye y publica para `linux/amd64` y `linux/arm64`.

**Migraciones en producción** (dentro del contenedor o como job previo):

```bash
npx prisma migrate deploy
```

**Rollback**: se vuelve a desplegar el tag de imagen anterior en ECR. Prisma no tiene migraciones `down`, así que revertir el esquema requiere una migración correctiva nueva.

---

## 18. Versionado de la API

- La versión va en la URL: el prefijo global es `/api/v1` (`src/main.ts`). Swagger declara la versión `1.0`.
- Las imágenes se versionan con tags semver `vX.Y.Z` (sección 17).
- No hay versionado por controlador (`@Version`) ni una política documentada para los cambios incompatibles.

---

## 19. Convenciones

- **Formato**: Prettier (`.prettierrc`) con comillas simples, `trailingComma: all`, `printWidth: 100`, 2 espacios y `lf`. Se aplica con `npm run format` y se verifica con `npm run format:check`.
- **Lint**: ESLint 9 + typescript-eslint (`eslint.config.mjs`). Comandos: `npm run lint` y `npm run lint:fix`.
- **Nombres de archivos y clases**: `docs/NAMING_CONVENTIONS.md`. Algunos ejemplos son `*.use-case.ts`, `prisma-*.repository.ts`, `*.presenter.ts`, `*.error.ts` y `*.port.ts`.
- **Ramas**: `main` (lo que se libera), `develop` (integración) y ramas de trabajo `feature/ts-<n>-<descripcion>`, `feat/…` o `fix/…`, donde `ts-<n>` es el ID de la tarea. Cada tarea tiene su spec en `specs/` y su plan en `plans/`.
- **Commits**: Conventional Commits con alcance y descripción en español, por ejemplo `feat(reportes): …` o `fix(certificados): …`. Se integran por PR.
- **Idioma**: los mensajes de error que ve el usuario están en español (tarea ts-252). El código y los comentarios mezclan inglés y español.

---

## 20. Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| `Config validation error: "SMTP_HOST" is required` al arrancar | Faltan variables obligatorias | Completa el `.env` a partir de `.env.example`. |
| `AUTH_COOKIE_SAMESITE=none requires AUTH_COOKIE_SECURE=true` | Combinación de cookie inválida | Usa `lax`, o activa `Secure`. |
| La app no arranca porque falta `FABRIC_WRITER_DIR` | `FABRIC_ENABLED` vale `true` por defecto | En local, define `FABRIC_ENABLED=false`. |
| `503 FABRIC_UNAVAILABLE` en elecciones o votación | Fabric está desactivado o el peer está caído | Revisa `GET /health` y ejecuta `npm run fabric:smoke`. |
| `Unsupported KEY_STORE value` o errores de AWS al finalizar o firmar | `KEY_STORE=aws` sin credenciales de AWS | En local, usa `KEY_STORE=memory`. Las claves se pierden al reiniciar. |
| Login correcto pero `/auth/me` devuelve 401 | La cookie `Secure` no viaja por HTTP, o el origen no está en CORS | En local, define `AUTH_COOKIE_SECURE=false`, agrega el origen a `CORS_ORIGINS` y envía `credentials: 'include'` desde el frontend. |
| `Role not found: ADMINISTRATOR` en `create-user.ts` | La tabla `roles` está vacía | Inserta los roles con el `INSERT` de la sección 4 y vuelve a ejecutar el script. |
| `Cannot find module '../generated/prisma/client'` | Falta generar el cliente Prisma | Ejecuta `npx prisma generate`. |
| `POST /elections/:id/close` responde 409 con `PENDING_MARKS` | Hay credenciales `REPORTED` que aún no se enviaron a Fabric | Espera al job `flush-vote-marks` (cada 10 min) y revisa que `VOTE_MARKS_CRON` no valga `off`. |
| La elección queda en `FINALIZING` o pasa a `SYNC_ERROR` | El registro asíncrono en Fabric falló | Revisa los logs de `ElectionValidatedListener` y la tabla `audit_logs_blockchain`. |
| Las elecciones no se cierran solas | El cron de cierre automático está comentado | Ciérralas manualmente con `POST /elections/:id/close`. |

---

## 21. Deuda técnica y riesgos


1. **El cierre automático no funciona**: el `@Cron` de `election-closure-scheduler.service.ts` está comentado, por lo que `ELECTION_AUTO_CLOSE_ENABLED` no tiene efecto.
2. **Se pierden códigos de error**: cuando una `HttpException` se lanza con `{ code, message }` (por ejemplo `NOT_IN_ROLL`, `ALREADY_VOTED` o `PENDING_MARKS`), el filtro global devuelve `error: "Conflict"` o `"Forbidden"` y descarta el `code`. El frontend no puede distinguir esos casos.
3. **Falta rate limiting en login, MFA y recuperación**: el único límite es el de intentos por challenge, y no hay throttling por IP.
4. **No hay refresh token ni revocación de sesión**: el logout solo borra la cookie en el cliente, y el JWT sigue siendo válido hasta que vence.
5. **Faltan datos semilla de roles**: no hay un `prisma db seed` para `ADMINISTRATOR` ni `AUDITOR`.
6. **Posible fuga de información entre electores**: `GET /electors/:id/elections` solo exige `ElectorGuard`. Hay que verificar que el caso de uso compare `:id` con el `sub` del token, para que un elector no pueda consultar las elecciones de otro.
7. **Nombres inconsistentes**: el modelo `Candiday`, columnas en snake_case junto a campos en camelCase (`electionCode`, `esVotoEnBlanco`), mezcla de español e inglés y la carpeta `values-objects` en `voting`.

