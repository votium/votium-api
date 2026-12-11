# Task 37 — Reportes por elección — R1, R2, R3, R8

## Summary

Implementar los cuatro reportes priorizados en `docs/reportes-propuestos.md` como endpoints JSON
de solo lectura para ADMINISTRATOR y AUDITOR:

| # | Reporte | Endpoint |
|---|---|---|
| R1 | Resultados de la elección | `GET /reports/elections/:electionId/results` |
| R2 | Participación / abstención | `GET /reports/elections/:electionId/participation` |
| R3 | Participación por programa | `GET /reports/elections/:electionId/participation/programs` |
| R8 | Trazabilidad del ciclo de vida | `GET /reports/elections/:electionId/lifecycle` |

Fuera de alcance: exportar a PDF o CSV y guardar en la tabla `Report`. Sería una segunda entrega,
porque requiere elegir librerías y definir dónde se guardan los archivos.

> **Actualización — R1 fuera de alcance:** el reporte de resultados ya existe como
> `GET /elections/:id/results`. Lo implementan `GetElectionResultsUseCase` y
> `PrismaResultsRepository`, solo para elecciones `PUBLISHED`, y devuelve votos por candidato y el
> total. Para no duplicarlo, este módulo implementa solo R2, R3 y R8. Lo que le falta al endpoint
> existente frente a la propuesta (porcentajes, ganador/empate, marca de voto en blanco y
> disponibilidad en `CLOSED`) queda como posible extensión de ese endpoint, a decidir.
>
> Tampoco existe hoy un reporte de participación por elección para administradores. Lo que hay es
> `GET /electors/me/participation`, la participación de un elector en sus elecciones activas, y el
> `participationPercentage` de `GET /electors/me/elections/upcoming`, que es una vista del elector.

## Affected Layers

Nuevo módulo `src/modules/reporting/`. ARCHITECTURE.md ya lo lista como «Reporting» en los dominios
futuros. Se registra en `app.module.ts`. No hay cambios en Prisma ni en otros módulos; solo se
reutiliza `ElectionNotFoundError` de `elections/domain/errors` (otros módulos ya lo usan así).

```
reporting/
├── reporting.module.ts
├── domain/
│   ├── repositories/election-report.repository.interface.ts   (+ ELECTION_REPORT_REPOSITORY)
│   ├── services/report-rate.ts                                (percentage helper, puro)
│   └── errors/election-results-not-available.error.ts
├── application/use-cases/
│   ├── get-election-results-report.use-case.ts                (R1)
│   ├── get-election-participation-report.use-case.ts          (R2)
│   ├── get-election-participation-by-program-report.use-case.ts (R3)
│   └── get-election-lifecycle-report.use-case.ts              (R8)
├── infrastructure/repositories/prisma-election-report.repository.ts
└── presentation/
    ├── controllers/election-reports.controller.ts
    ├── dtos/*-response.dto.ts
    └── presenters/election-report.presenter.ts
```

## Required Changes

### 1. Domain

`ElectionReportRepository` es un puerto de consulta de solo lectura, igual que `DashboardRepository`.
Usa filas planas, sin entidades:

- `findElection(id)` → `{ id, name, electionCode, status, createdAt, startedAt, closedAt, publishedAt, canceledAt } | null`
- `findResultRows(id)` → `{ candidacyId, positionNumber, candidateName, companionName|null, programCode, isBlankVote, votes }[]`
  Incluye todas las candidaturas; si no hay fila en `Result`, `votes = 0`.
- `countParticipation(id)` → `{ enabled, voted }`
- `countParticipationByProgram(id)` → `{ programCode, enabled, voted }[]`
- `findStatusHistory(id)` → `{ oldStatus, newStatus, changedAt, actor: { id, name } | null }[]`, en orden `changed_at` ascendente.

Lógica pura:
- `rate(part, total)`: porcentaje con 2 decimales y `0` cuando `total = 0`.
- `ElectionResultsNotAvailableError extends ConflictException`, con código
  `ELECTION_RESULTS_NOT_AVAILABLE` mapeado a 409 en `GlobalExceptionFilter`.

### 2. Application

Todos los casos de uso lanzan `ElectionNotFoundError` si la elección no existe.

- **R1**: solo con `CLOSED` o `PUBLISHED`; en otro estado lanza `ElectionResultsNotAvailableError`.
  - `totalVotes` es la suma de los votos.
  - Cada candidatura incluye `percentage = rate(votes, totalVotes)`, ordenada por votos descendente y luego por `positionNumber`.
  - `winners` son las candidaturas con el máximo de votos, siempre que ese máximo sea > 0; el voto en blanco puede estar entre ellas.
  - `isTie = winners.length > 1`.
- **R2**: solo con la elección finalizada (`CLOSED` o `PUBLISHED`, según `isElectionFinished` en
  `domain/services/report-availability.ts`). En otro estado lanza `ElectionReportNotAvailableError`
  (`ELECTION_REPORT_NOT_AVAILABLE`, 409). Decisión del usuario del 2026-12-10. Devuelve `enabled`, `voted`, `notVoted`, `participationRate` y `abstentionRate`.
- **R3**: mismos cálculos que R2 por programa, ordenados por `participationRate` descendente y luego
  por `programCode`. Misma restricción de estado que R2.
- **R8**: datos de la elección (estado actual y los timestamps `createdAt`, `startedAt`, `closedAt`,
  `publishedAt` y `canceledAt`) más las transiciones. Cada transición tiene
  `actor = { type: 'USER', id, name }` o `{ type: 'SYSTEM' }` cuando `user_id` es NULL.

### 3. Infrastructure

`PrismaElectionReportRepository`:
- R1: `candiday.findMany` con `candidate` y `results` filtrados por elección.
- R2: dos `electoralRoll.count`.
- R3: `electoralRoll.findMany` con `select { has_voted, elector.program_code }`, agregado en memoria.
  Es suficiente para el tamaño de un padrón universitario y evita SQL crudo.
- R8: `electionStatusHistory.findMany` con `user`.

**Secreto del voto:** nunca se lee `last_vote_candidacy_id`.

### 4. Presentation

- `ElectionReportsController` en `@Controller('reports/elections')`, con `JwtAuthGuard` y
  `RolesGuard`, roles ADMINISTRATOR y AUDITOR, `ParseUUIDPipe` en `electionId` y Swagger.
- Un presenter y DTOs de respuesta por reporte.

### 5. Wiring

`ReportingModule` importa `IamModule` y `AuthModule` y registra los casos de uso con `useFactory`.
Se agrega a `AppModule`.

## Testing Plan

- **Unit**:
  - `rate`
  - Cada caso de uso con un repositorio mock: no encontrado, estado no permitido (R1), empate, sin
    votos, voto en blanco ganador, porcentajes, padrón vacío, ordenamiento y actor del sistema.
  - Presenter.
- **Integration**: `test/reporting/prisma-election-report.repository.int.spec.ts`, contra la base de
  datos real.
- **E2E**: `test/reporting/election-reports.e2e-spec.ts`. Cubre 401 sin sesión, 403 para un elector,
  400 con un UUID inválido, 404 si no existe, 409 para R1 con la elección activa y 200 en cada reporte.

## Risks

- Elecciones con estado `FINALIZING` o `SYNC_ERROR`: R1 las excluye a propósito, porque los
  resultados pueden ser inconsistentes.
- R2 y R3 no se pueden consultar en vivo. `CANCELLED` tampoco cuenta como finalizada. R8 sí está
  disponible en cualquier estado.
- Electores eliminados lógicamente siguen contando en el padrón de la elección, porque lo que
  cuenta es el registro en `ElectoralRoll`.
