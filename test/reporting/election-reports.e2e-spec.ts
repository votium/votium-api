import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/shared/database/prisma.service';
import { GlobalExceptionFilter } from '../../src/shared/exceptions/filters/global-exception.filter';
import {
  ASYNC_EMAIL_SERVICE_PORT,
  type AsyncEmailServicePort,
} from '../../src/modules/auth/application/ports/async-email-service.port';
import { NodeCryptoPasswordHasherService } from '../../src/modules/iam/infrastructure/services/node-crypto-password-hasher.service';
import { RoleName } from '../../src/modules/iam/domain/value-objects/role-name.vo';
import { UserStatus } from '../../src/modules/iam/domain/value-objects/user-status.vo';
import { extractAuthCookie } from '../auth/auth-cookie.utils';
import { nextTestElectionCode } from '../elections/election-code.utils';

class FakeEmailService implements AsyncEmailServicePort {
  sent: Array<{ to: string; code: string }> = [];

  sendVerificationCode(to: string, code: string): Promise<void> {
    return this.queueVerificationCode(to, code);
  }

  queueVerificationCode(to: string, code: string): Promise<void> {
    this.sent.push({ to, code });
    return Promise.resolve();
  }

  last(): { to: string; code: string } {
    return this.sent[this.sent.length - 1];
  }
}

const PASSWORD = 'SuperSecret123!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Election reports endpoints (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let emailService: FakeEmailService;

  let adminToken = '';
  let auditorToken = '';
  let electorToken = '';
  let adminId = '';
  let electionId = '';
  let activeElectionId = '';

  const suffix = Date.now();
  let seq = 0;
  const unique = (prefix: string): string => `${prefix}-${suffix}-${++seq}`;
  const userIds: string[] = [];
  const electorIds: string[] = [];

  const login = async (path: string, email: string, status: number): Promise<string> => {
    const loginRes = await request(app.getHttpServer())
      .post(`/api/v1/auth/${path}login`)
      .send({ email, password: PASSWORD })
      .expect(status);
    const sessionId = (loginRes.body as { sessionId: string }).sessionId;
    const verifyRes = await request(app.getHttpServer())
      .post(`/api/v1/auth/${path}mfa/verify`)
      .send({ sessionId, code: emailService.last().code })
      .expect(201);
    return extractAuthCookie(verifyRes);
  };

  const get = (path: string, cookie?: string) => {
    const req = request(app.getHttpServer()).get(`/api/v1/reports/elections/${path}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ASYNC_EMAIL_SERVICE_PORT)
      .useValue(new FakeEmailService())
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    emailService = app.get<FakeEmailService>(ASYNC_EMAIL_SERVICE_PORT);
    const hash = await new NodeCryptoPasswordHasherService().hash(PASSWORD);

    const createUser = async (role: RoleName, lastName: string) => {
      const dbRole = await prisma.role.upsert({
        where: { name: role.value },
        update: {},
        create: { name: role.value },
      });
      const user = await prisma.user.create({
        data: {
          first_name: 'E2E',
          last_name: lastName,
          email: unique(lastName) + '@example.com',
          password_hash: hash,
          role_id: dbRole.id,
          status: UserStatus.ACTIVE.value,
        },
      });
      userIds.push(user.id);
      return user;
    };
    const createElector = async (program: string) => {
      const elector = await prisma.elector.create({
        data: {
          first_name: 'E2E',
          last_name: 'Elector',
          email: unique('elec') + '@example.com',
          password_hash: hash,
          student_code: unique('ESC'),
          program_code: program,
          status: 'ACTIVE',
        },
      });
      electorIds.push(elector.id);
      return elector;
    };

    const admin = await createUser(RoleName.ADMINISTRATOR, 'Admin');
    const auditor = await createUser(RoleName.AUDITOR, 'Auditor');
    adminId = admin.id;

    electionId = (
      await prisma.election.create({
        data: {
          electionCode: await nextTestElectionCode(prisma),
          name: unique('REPORT-EL'),
          description: 'E2E reports election.',
          start_date: new Date(Date.UTC(2099, 0, 1)),
          start_time: new Date(Date.UTC(1970, 0, 1, 8)),
          end_date: new Date(Date.UTC(2099, 0, 1)),
          end_time: new Date(Date.UTC(1970, 0, 1, 18)),
          current_status: 'CLOSED',
          started_at: new Date('2099-01-01T08:00:00Z'),
          closed_at: new Date('2099-01-01T18:00:00Z'),
        },
      })
    ).id;

    activeElectionId = (
      await prisma.election.create({
        data: {
          electionCode: await nextTestElectionCode(prisma),
          name: unique('REPORT-ACTIVE-EL'),
          description: 'E2E reports active election.',
          start_date: new Date(Date.UTC(2099, 0, 1)),
          start_time: new Date(Date.UTC(1970, 0, 1, 8)),
          end_date: new Date(Date.UTC(2099, 0, 1)),
          end_time: new Date(Date.UTC(1970, 0, 1, 18)),
          current_status: 'ACTIVE',
        },
      })
    ).id;

    // SIS: 2 enabled / 2 voted, MED: 2 enabled / 0 voted.
    for (const [program, hasVoted] of [
      ['SIS', true],
      ['SIS', true],
      ['MED', false],
      ['MED', false],
    ] as const) {
      const elector = await createElector(program);
      await prisma.electoralRoll.create({
        data: { election_id: electionId, elector_id: elector.id, has_voted: hasVoted },
      });
    }
    await prisma.electionStatusHistory.createMany({
      data: [
        {
          election_id: electionId,
          user_id: null,
          old_status: 'PENDING',
          new_status: 'CREATED',
          changed_at: new Date('2098-12-01T00:00:00Z'),
        },
        {
          election_id: electionId,
          user_id: adminId,
          old_status: 'CREATED',
          new_status: 'ACTIVE',
          changed_at: new Date('2099-01-01T08:00:00Z'),
        },
        {
          election_id: electionId,
          user_id: null,
          old_status: 'ACTIVE',
          new_status: 'CLOSED',
          changed_at: new Date('2099-01-01T18:00:00Z'),
        },
      ],
    });

    const loginElector = await createElector('SIS');
    adminToken = await login('', admin.email, 201);
    auditorToken = await login('', auditor.email, 201);
    electorToken = await login('electors/', loginElector.email, 200);
  });

  afterAll(async () => {
    await prisma.electionStatusHistory.deleteMany({ where: { election_id: electionId } });
    await prisma.electoralRoll.deleteMany({ where: { election_id: electionId } });
    await prisma.election.deleteMany({ where: { id: { in: [electionId, activeElectionId] } } });
    await prisma.electorMfaChallenge.deleteMany({ where: { elector_id: { in: electorIds } } });
    await prisma.elector.deleteMany({ where: { id: { in: electorIds } } });
    await prisma.auditLog.deleteMany({ where: { user_id: { in: userIds } } });
    await prisma.mfaChallenge.deleteMany({ where: { user_id: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  describe.each(['participation', 'participation/programs', 'lifecycle'])('GET /:id/%s', (path) => {
    it('returns 401 without a session', async () => {
      await get(`${electionId}/${path}`).expect(401);
    });

    it('returns 403 for an elector', async () => {
      await get(`${electionId}/${path}`, electorToken).expect(403);
    });

    it('returns 400 for an invalid id', async () => {
      await get(`not-a-uuid/${path}`, adminToken).expect(400);
    });

    it('returns 404 when the election does not exist', async () => {
      await get(`${MISSING_ID}/${path}`, adminToken).expect(404);
    });

    it('returns 200 for an auditor', async () => {
      await get(`${electionId}/${path}`, auditorToken).expect(200);
    });
  });

  it.each(['participation', 'participation/programs'])(
    'returns 409 for %s while the election is not finished',
    async (path) => {
      const res = await get(`${activeElectionId}/${path}`, adminToken).expect(409);
      expect(res.body).toMatchObject({ error: 'ELECTION_REPORT_NOT_AVAILABLE' });
    },
  );

  it('R8: is available while the election is ACTIVE', async () => {
    await get(`${activeElectionId}/lifecycle`, adminToken).expect(200);
  });

  it('R2: returns participation for a finished election', async () => {
    const res = await get(`${electionId}/participation`, adminToken).expect(200);
    expect(res.body).toMatchObject({
      election: { id: electionId, status: 'CLOSED' },
      enabled: 4,
      voted: 2,
      notVoted: 2,
      participationRate: 50,
      abstentionRate: 50,
    });
  });

  it('R3: returns participation grouped by program, highest first', async () => {
    const res = await get(`${electionId}/participation/programs`, adminToken).expect(200);
    const body = res.body as { programs: Array<{ programCode: string }> };
    expect(body.programs).toEqual([
      {
        programCode: 'SIS',
        enabled: 2,
        voted: 2,
        notVoted: 0,
        participationRate: 100,
        abstentionRate: 0,
      },
      {
        programCode: 'MED',
        enabled: 2,
        voted: 0,
        notVoted: 2,
        participationRate: 0,
        abstentionRate: 100,
      },
    ]);
  });

  it('R8: returns the lifecycle timeline with system and user actors', async () => {
    const res = await get(`${electionId}/lifecycle`, adminToken).expect(200);
    expect(res.body).toMatchObject({
      election: {
        id: electionId,
        startedAt: '2099-01-01T08:00:00.000Z',
        closedAt: '2099-01-01T18:00:00.000Z',
        publishedAt: null,
      },
      transitions: [
        { fromStatus: 'PENDING', toStatus: 'CREATED', actor: { type: 'SYSTEM' } },
        {
          fromStatus: 'CREATED',
          toStatus: 'ACTIVE',
          changedAt: '2099-01-01T08:00:00.000Z',
          actor: { type: 'USER', id: adminId, name: 'E2E Admin' },
        },
        { fromStatus: 'ACTIVE', toStatus: 'CLOSED', actor: { type: 'SYSTEM' } },
      ],
    });
  });
});
