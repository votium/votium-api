import { PrismaService } from '../../src/shared/database/prisma.service';
import {
  ElectionEntity,
  type ElectionStatus,
} from '../../src/modules/elections/domain/entities/election.entity';
import { BLANK_VOTE_CANDIDATE_ID } from '../../src/shared/constants/blank-vote.constants';
import { BlankVoteCandidateNotFoundError } from '../../src/modules/elections/domain/errors/blank-vote-candidate-not-found.error';
import { ElectionCodeConflictError } from '../../src/modules/elections/domain/errors/election-code-conflict.error';
import { ElectionCodeExhaustedError } from '../../src/modules/elections/domain/errors/election-code-exhausted.error';
import { ElectionNameConflictError } from '../../src/modules/elections/domain/errors/election-name-conflict.error';
import { ElectionNotFoundError } from '../../src/modules/elections/domain/errors/election-not-found.error';
import { PrismaElectionRepository } from '../../src/modules/elections/infrastructure/repositories/prisma-election.repository';
import { nextTestElectionCode } from './election-code.utils';

describe('PrismaElectionRepository integration', () => {
  let prisma: PrismaService;
  let repository: PrismaElectionRepository;

  const suffix = Date.now();
  const usedNames: string[] = [];
  const usedCodePeriods: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaElectionRepository(prisma);
  });

  afterEach(async () => {
    if (usedNames.length > 0) {
      await prisma.candiday.deleteMany({ where: { election: { name: { in: usedNames } } } });
      await prisma.election.deleteMany({ where: { name: { in: usedNames } } });
      usedNames.length = 0;
    }
    if (usedCodePeriods.length > 0) {
      await prisma.electionCodeCounter.deleteMany({
        where: { period: { in: usedCodePeriods } },
      });
      usedCodePeriods.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  let electionCodeSequence = Math.floor(Math.random() * 9000) + 1;
  function nextElectionCode(): string {
    electionCodeSequence += 1;
    return `ELECTION-122099-${String(electionCodeSequence).padStart(4, '0')}`;
  }

  function buildEntity(name: string, electionCode = nextElectionCode()): ElectionEntity {
    return ElectionEntity.create({
      electionCode,
      name,
      description: 'Integration test election.',
      startDate: new Date(Date.UTC(2026, 9, 1)),
      startTime: new Date(Date.UTC(1970, 0, 1, 8, 0, 0)),
      endDate: new Date(Date.UTC(2026, 9, 1)),
      endTime: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
    });
  }

  it('persists an election and returns a Prisma-generated id and createdAt', async () => {
    const name = `INT-${suffix}`;
    usedNames.push(name);

    const saved = await repository.create(buildEntity(name));

    expect(saved.id).toBeTruthy();
    expect(saved.id).not.toBeNull();
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.electionCode).toMatch(/^ELECTION-122099-\d{4}$/);
  });

  it('stores all provided fields and defaults correctly', async () => {
    const name = `FIELDS-${suffix}`;
    usedNames.push(name);

    const saved = await repository.create(buildEntity(name));

    expect(saved).toEqual(
      expect.objectContaining({
        name,
        description: 'Integration test election.',
        currentStatus: 'PENDING',
        blankVoteEnabled: false,
      }),
    );
    expect(saved.startDate).toBeInstanceOf(Date);
    expect(saved.endDate).toBeInstanceOf(Date);
  });

  it('stores the date/time components correctly in the database', async () => {
    const name = `DATE-${suffix}`;
    usedNames.push(name);

    await repository.create(buildEntity(name));

    const row = await prisma.election.findUnique({ where: { name } });
    expect(row).not.toBeNull();
    expect(row!.current_status).toBe('PENDING');
    expect(row!.blank_vote_enabled).toBe(false);
    expect(row!.start_date.getUTCFullYear()).toBe(2026);
    expect(row!.start_date.getUTCMonth()).toBe(9);
    expect(row!.start_date.getUTCDate()).toBe(1);
    expect(row!.start_time.getUTCHours()).toBe(8);
    expect(row!.start_time.getUTCMinutes()).toBe(0);
  });

  it('rejects a duplicate name with ElectionNameConflictError (P2002)', async () => {
    const name = `DUP-${suffix}`;
    usedNames.push(name);

    await repository.create(buildEntity(name));

    await expect(repository.create(buildEntity(name))).rejects.toBeInstanceOf(
      ElectionNameConflictError,
    );
  });

  it('never updates the original row when a duplicate name is rejected', async () => {
    const name = `NOUPD-${suffix}`;
    usedNames.push(name);

    await repository.create(buildEntity(name));

    await expect(repository.create(buildEntity(name))).rejects.toBeInstanceOf(
      ElectionNameConflictError,
    );

    const rows = await prisma.election.findMany({ where: { name } });
    expect(rows).toHaveLength(1);
  });

  describe('findById', () => {
    it('returns the entity for an existing election', async () => {
      const name = `FIND-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const found = await repository.findById(saved.id as string);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(saved.id);
      expect(found!.name).toBe(name);
      expect(found!.electionCode).toBe(saved.electionCode);
    });

    it('returns null for a missing election', async () => {
      const found = await repository.findById('00000000-0000-0000-0000-000000000000');
      expect(found).toBeNull();
    });
  });

  describe('update', () => {
    it('persists editable fields and returns the updated entity', async () => {
      const name = `UPD-${suffix}`;
      usedNames.push(name, `${name}-edited`);
      const saved = await repository.create(buildEntity(name));
      saved.update({ name: `${name}-edited`, description: 'Edited', blankVoteEnabled: true });
      const updated = await repository.update(saved);
      expect(updated.name).toBe(`${name}-edited`);
      expect(updated.blankVoteEnabled).toBe(true);
    });

    it('leaves id, current_status and created_at unchanged', async () => {
      const name = `IMM-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const updated = await repository.update(saved);
      expect(updated.id).toBe(saved.id);
      expect(updated.currentStatus).toBe('PENDING');
      expect(updated.createdAt).toEqual(saved.createdAt);
      expect(updated.electionCode).toBe(saved.electionCode);
    });

    it('rejects a duplicate name with ElectionNameConflictError (P2002)', async () => {
      const a = `DUP-A-${suffix}`;
      const b = `DUP-B-${suffix}`;
      usedNames.push(a, b);
      const electionA = await repository.create(buildEntity(a));
      const electionB = await repository.create(buildEntity(b));
      electionB.update({ name: a });
      await expect(repository.update(electionB)).rejects.toBeInstanceOf(ElectionNameConflictError);
      expect(await prisma.election.findMany({ where: { name: a } })).toHaveLength(1);
      void electionA;
    });

    it('self-rename (same name) succeeds', async () => {
      const name = `SELF-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      saved.update({ name });
      await expect(repository.update(saved)).resolves.toBeDefined();
    });

    it('rejects with ElectionNotFoundError when the row is gone (P2025)', async () => {
      const name = `GONE-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      await prisma.election.delete({ where: { id: saved.id as string } });
      await expect(repository.update(saved)).rejects.toBeInstanceOf(ElectionNotFoundError);
    });
  });

  describe('election code allocation', () => {
    it('starts at 0001 for a new period and increments sequentially', async () => {
      const period = '012081';
      usedCodePeriods.push(period);
      const now = new Date(Date.UTC(2081, 0, 15, 12, 0, 0));

      await expect(repository.nextElectionCode(now)).resolves.toBe(`ELECTION-${period}-0001`);
      await expect(repository.nextElectionCode(now)).resolves.toBe(`ELECTION-${period}-0002`);
    });

    it('keeps independent counters for different periods', async () => {
      usedCodePeriods.push('022081', '032081');
      const january = new Date(Date.UTC(2081, 1, 10));
      const february = new Date(Date.UTC(2081, 2, 10));

      await expect(repository.nextElectionCode(january)).resolves.toBe('ELECTION-022081-0001');
      await expect(repository.nextElectionCode(february)).resolves.toBe('ELECTION-032081-0001');
      await expect(repository.nextElectionCode(january)).resolves.toBe('ELECTION-022081-0002');
    });

    it('allocates unique sequential codes under concurrent calls', async () => {
      const period = '042081';
      usedCodePeriods.push(period);
      const now = new Date(Date.UTC(2081, 3, 10));

      const codes = await Promise.all(
        Array.from({ length: 20 }, () => repository.nextElectionCode(now)),
      );

      expect(new Set(codes).size).toBe(20);
      expect([...codes].sort()).toEqual(
        Array.from(
          { length: 20 },
          (_, i) => `ELECTION-${period}-${String(i + 1).padStart(4, '0')}`,
        ),
      );
    });

    it('throws ElectionCodeExhaustedError when the period reaches 9999', async () => {
      const period = '052081';
      usedCodePeriods.push(period);
      await prisma.electionCodeCounter.create({ data: { period, lastValue: 9999 } });

      await expect(
        repository.nextElectionCode(new Date(Date.UTC(2081, 4, 10))),
      ).rejects.toBeInstanceOf(ElectionCodeExhaustedError);
    });

    it('maps a duplicate election code to ElectionCodeConflictError', async () => {
      const a = `CODE-A-${suffix}`;
      const b = `CODE-B-${suffix}`;
      const code = nextElectionCode();
      usedNames.push(a, b);

      await repository.create(buildEntity(a, code));

      await expect(repository.create(buildEntity(b, code))).rejects.toBeInstanceOf(
        ElectionCodeConflictError,
      );
      expect(await prisma.election.findMany({ where: { electionCode: code } })).toHaveLength(1);
    });

    it('maps electionCode through create, findById and findAll', async () => {
      const name = `CODE-MAP-${suffix}`;
      usedNames.push(name);
      const code = nextElectionCode();

      const saved = await repository.create(buildEntity(name, code));
      const found = await repository.findById(saved.id as string);
      const listed = await repository.findAll({ page: 1, limit: 10, name });

      expect(saved.electionCode).toBe(code);
      expect(found!.electionCode).toBe(code);
      expect(listed.elections).toHaveLength(1);
      expect(listed.elections[0].electionCode).toBe(code);
    });

    it('keeps rejecting after exhaustion without overflowing the counter', async () => {
      const period = '062081';
      usedCodePeriods.push(period);
      await prisma.electionCodeCounter.create({ data: { period, lastValue: 9999 } });
      const now = new Date(Date.UTC(2081, 5, 10));

      await expect(repository.nextElectionCode(now)).rejects.toBeInstanceOf(
        ElectionCodeExhaustedError,
      );
      await expect(repository.nextElectionCode(now)).rejects.toBeInstanceOf(
        ElectionCodeExhaustedError,
      );

      const counter = await prisma.electionCodeCounter.findUnique({ where: { period } });
      expect(counter!.lastValue).toBe(9999);
    });

    it('enforces election_code uniqueness at the database level', async () => {
      const name = `UNIQUE-${suffix}`;
      const duplicateName = `UNIQUE-DUP-${suffix}`;
      const code = nextElectionCode();
      usedNames.push(name, duplicateName);

      await repository.create(buildEntity(name, code));

      await expect(
        prisma.$executeRaw`
          INSERT INTO "elections"
            ("id", "election_code", "name", "description", "start_date", "start_time",
             "end_date", "end_time")
          VALUES
            (gen_random_uuid(), ${code}, ${duplicateName}, 'duplicate', CURRENT_DATE,
             '08:00:00', CURRENT_DATE, '18:00:00')
        `,
      ).rejects.toThrow();
    });
  });

  describe('findAll', () => {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * 86_400_000);
    const timeAt = (hh: number, mm = 0, ss = 0): Date => new Date(Date.UTC(1970, 0, 1, hh, mm, ss));

    async function seedElection(
      name: string,
      over: Partial<{
        startDate: Date;
        startTime: Date;
        endDate: Date;
        endTime: Date;
        description: string;
        blankVoteEnabled: boolean;
      }> = {},
    ): Promise<ElectionEntity> {
      usedNames.push(name);
      return repository.create(
        ElectionEntity.create({
          electionCode: nextElectionCode(),
          name,
          description: 'findAll integration test election.',
          startDate: addDays(today, -1),
          startTime: timeAt(0, 0, 0),
          endDate: addDays(today, 1),
          endTime: timeAt(23, 59, 59),
          ...over,
        }),
      );
    }

    it('returns all seeded elections when no filters are provided, with a total count', async () => {
      const names = [`ALL-A-${suffix}`, `ALL-B-${suffix}`, `ALL-C-${suffix}`];
      // Early start dates keep the seeded rows first under start_date ascending
      // ordering, isolating this no-filter assertion from other suites' rows in the
      // shared database.
      for (const [index, name] of names.entries()) {
        await seedElection(name, {
          startDate: new Date(Date.UTC(2000, 0, 1 + index)),
          endDate: addDays(today, 1),
        });
      }

      const result = await repository.findAll({ page: 1, limit: 100 });

      const returnedNames = result.elections.map((e) => e.name);
      for (const name of names) expect(returnedNames).toContain(name);
      expect(result.total).toBeGreaterThanOrEqual(names.length);
    });

    it('orders results by start_date ascending', async () => {
      // Inserted in non-chronological order to prove ordering is start-date based,
      // not insertion or creation-order based.
      await seedElection(`ORDER-${suffix}-MID`, {
        startDate: addDays(today, 5),
        endDate: addDays(today, 30),
      });
      await seedElection(`ORDER-${suffix}-EARLY`, {
        startDate: addDays(today, -5),
        endDate: addDays(today, 30),
      });
      await seedElection(`ORDER-${suffix}-LATE`, {
        startDate: addDays(today, 15),
        endDate: addDays(today, 30),
      });

      const result = await repository.findAll({ page: 1, limit: 100, name: `ORDER-${suffix}` });
      expect(result.elections.map((e) => e.name)).toEqual([
        `ORDER-${suffix}-EARLY`,
        `ORDER-${suffix}-MID`,
        `ORDER-${suffix}-LATE`,
      ]);
    });

    it('uses a deterministic id tie-breaker for equal start dates', async () => {
      const sharedStart = addDays(today, 10);
      await seedElection(`TIE-${suffix}-A`, {
        startDate: sharedStart,
        endDate: addDays(today, 30),
      });
      await seedElection(`TIE-${suffix}-B`, {
        startDate: sharedStart,
        endDate: addDays(today, 30),
      });

      const first = await repository.findAll({ page: 1, limit: 100, name: `TIE-${suffix}` });
      const second = await repository.findAll({ page: 1, limit: 100, name: `TIE-${suffix}` });

      expect(first.elections.map((e) => e.name).sort()).toEqual([
        `TIE-${suffix}-A`,
        `TIE-${suffix}-B`,
      ]);
      // Deterministic: the same relative order across independent queries.
      expect(first.elections.map((e) => e.id)).toEqual(second.elections.map((e) => e.id));
    });

    it('paginates with page/limit slicing and reports the total count', async () => {
      for (let i = 0; i < 5; i += 1) {
        await seedElection(`PAGE-${suffix}-${i}`);
      }

      const page1 = await repository.findAll({ page: 1, limit: 2, name: `PAGE-${suffix}` });
      expect(page1.elections).toHaveLength(2);
      expect(page1.total).toBe(5);

      const page3 = await repository.findAll({ page: 3, limit: 2, name: `PAGE-${suffix}` });
      expect(page3.elections).toHaveLength(1);
      expect(page3.total).toBe(5);

      const page4 = await repository.findAll({ page: 4, limit: 2, name: `PAGE-${suffix}` });
      expect(page4.elections).toHaveLength(0);
      expect(page4.total).toBe(5);
    });

    it('filters by a partial, case-insensitive name and ignores whitespace-only names', async () => {
      // Early start dates keep these rows first under ascending ordering, so the
      // whitespace (no-filter) assertion below stays isolated from other suites' rows.
      await seedElection(`Student Council A ${suffix}`, {
        startDate: new Date(Date.UTC(2000, 0, 1)),
        endDate: addDays(today, 1),
      });
      await seedElection(`student council B ${suffix}`, {
        startDate: new Date(Date.UTC(2000, 0, 2)),
        endDate: addDays(today, 1),
      });
      await seedElection(`Other ${suffix}`, {
        startDate: new Date(Date.UTC(2000, 0, 3)),
        endDate: addDays(today, 1),
      });

      const matches = await repository.findAll({ page: 1, limit: 10, name: 'COUNCIL' });
      expect(matches.elections.map((e) => e.name).sort()).toEqual([
        `Student Council A ${suffix}`,
        `student council B ${suffix}`,
      ]);
      expect(matches.total).toBe(2);

      const lower = await repository.findAll({ page: 1, limit: 10, name: 'council' });
      expect(lower.total).toBe(2);

      const whitespace = await repository.findAll({ page: 1, limit: 10, name: '   ' });
      expect(whitespace.total).toBeGreaterThanOrEqual(3);
      const whitespaceNames = whitespace.elections.map((e) => e.name);
      for (const name of [`Student Council A ${suffix}`, `Other ${suffix}`]) {
        expect(whitespaceNames).toContain(name);
      }
    });

    it('filters by lifecycle status', async () => {
      // -A is explicitly CREATED so it cannot match the PENDING filter below; -B is
      // left at the creation default (PENDING).
      await seedElection(`STATUS-${suffix}-A`);
      await prisma.election.update({
        where: { name: `STATUS-${suffix}-A` },
        data: { current_status: 'CREATED' },
      });
      const pending = await seedElection(`STATUS-${suffix}-B`);
      await prisma.election.update({
        where: { id: pending.id as string },
        data: { current_status: 'PENDING' },
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `STATUS-${suffix}`,
        status: 'PENDING',
      });

      expect(result.elections.map((e) => e.name)).toEqual([`STATUS-${suffix}-B`]);
      expect(result.total).toBe(1);
    });

    it('filters by startDate (start_date >= startDate)', async () => {
      await seedElection(`START-${suffix}-Y`, {
        startDate: addDays(today, -1),
        endDate: addDays(today, 60),
      });
      await seedElection(`START-${suffix}-T`, {
        startDate: today,
        endDate: addDays(today, 60),
      });
      await seedElection(`START-${suffix}-F`, {
        startDate: addDays(today, 30),
        endDate: addDays(today, 60),
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `START-${suffix}`,
        startDate: today,
      });

      expect(result.elections.map((e) => e.name).sort()).toEqual([
        `START-${suffix}-F`,
        `START-${suffix}-T`,
      ]);
      expect(result.total).toBe(2);
    });

    it('filters by endDate (end_date <= endDate)', async () => {
      await seedElection(`END-${suffix}-Y`, {
        startDate: addDays(today, -30),
        endDate: addDays(today, -1),
      });
      await seedElection(`END-${suffix}-T`, {
        startDate: addDays(today, -30),
        endDate: today,
      });
      await seedElection(`END-${suffix}-F`, {
        startDate: addDays(today, -30),
        endDate: addDays(today, 30),
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `END-${suffix}`,
        endDate: today,
      });

      expect(result.elections.map((e) => e.name).sort()).toEqual([
        `END-${suffix}-T`,
        `END-${suffix}-Y`,
      ]);
      expect(result.total).toBe(2);
    });

    it('filters active=true to the schedule-active window (wide date margins)', async () => {
      await seedElection(`WIN-${suffix}-A`, {
        startDate: addDays(today, -1),
        startTime: timeAt(0, 0, 0),
        endDate: addDays(today, 1),
        endTime: timeAt(23, 59, 59),
      });
      await seedElection(`WIN-${suffix}-B`, {
        startDate: today,
        startTime: timeAt(0, 0, 0),
        endDate: today,
        endTime: timeAt(23, 59, 59),
      });
      await seedElection(`WIN-${suffix}-C`, {
        startDate: addDays(today, -2),
        endDate: addDays(today, -1),
        endTime: timeAt(0, 0, 0),
      });
      await seedElection(`WIN-${suffix}-D`, {
        startDate: addDays(today, 1),
        endDate: addDays(today, 2),
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `WIN-${suffix}`,
        active: true,
      });

      expect(result.elections.map((e) => e.name).sort()).toEqual([
        `WIN-${suffix}-A`,
        `WIN-${suffix}-B`,
      ]);
      expect(result.total).toBe(2);
    });

    it('filters active=false to the complement of the schedule-active window', async () => {
      await seedElection(`WINF-${suffix}-A`, {
        startDate: addDays(today, -1),
        startTime: timeAt(0, 0, 0),
        endDate: addDays(today, 1),
        endTime: timeAt(23, 59, 59),
      });
      await seedElection(`WINF-${suffix}-C`, {
        startDate: addDays(today, -2),
        endDate: addDays(today, -1),
        endTime: timeAt(0, 0, 0),
      });
      await seedElection(`WINF-${suffix}-D`, {
        startDate: addDays(today, 1),
        endDate: addDays(today, 2),
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `WINF-${suffix}`,
        active: false,
      });

      expect(result.elections.map((e) => e.name).sort()).toEqual([
        `WINF-${suffix}-C`,
        `WINF-${suffix}-D`,
      ]);
      expect(result.total).toBe(2);
    });

    describe('active-window boundaries (injected reference instant)', () => {
      // Fixed "now" so the exact-boundary branches (start/end equal to today's date
      // at a specific time) can be exercised deterministically instead of only via
      // wide margins. 2026-09-15T12:30:00Z.
      const refNow = new Date(Date.UTC(2026, 8, 15, 12, 30, 0));
      const refDate = new Date(Date.UTC(2026, 8, 15));
      const refTime = new Date(Date.UTC(1970, 0, 1, 12, 30, 0));

      it('includes elections starting exactly at or just before the reference instant, excludes one starting one second later', async () => {
        await seedElection(`BD-START-${suffix}-NOW`, {
          startDate: refDate,
          startTime: refTime,
          endDate: addDays(refDate, 1),
          endTime: timeAt(23, 59, 59),
        });
        await seedElection(`BD-START-${suffix}-PREV`, {
          startDate: refDate,
          startTime: timeAt(12, 29, 59),
          endDate: addDays(refDate, 1),
          endTime: timeAt(23, 59, 59),
        });
        await seedElection(`BD-START-${suffix}-NEXT`, {
          startDate: refDate,
          startTime: timeAt(12, 30, 1),
          endDate: addDays(refDate, 1),
          endTime: timeAt(23, 59, 59),
        });

        const result = await repository.findAll({
          page: 1,
          limit: 10,
          name: `BD-START-${suffix}`,
          active: true,
          now: refNow,
        });

        expect(result.elections.map((e) => e.name).sort()).toEqual([
          `BD-START-${suffix}-NOW`,
          `BD-START-${suffix}-PREV`,
        ]);
        expect(result.total).toBe(2);
      });

      it('includes elections ending exactly at or after the reference instant, excludes one ending one second earlier', async () => {
        await seedElection(`BD-END-${suffix}-NOW`, {
          startDate: addDays(refDate, -1),
          startTime: timeAt(0, 0, 0),
          endDate: refDate,
          endTime: refTime,
        });
        await seedElection(`BD-END-${suffix}-PLUS`, {
          startDate: addDays(refDate, -1),
          startTime: timeAt(0, 0, 0),
          endDate: refDate,
          endTime: timeAt(12, 30, 1),
        });
        await seedElection(`BD-END-${suffix}-MINUS`, {
          startDate: addDays(refDate, -1),
          startTime: timeAt(0, 0, 0),
          endDate: refDate,
          endTime: timeAt(12, 29, 59),
        });

        const result = await repository.findAll({
          page: 1,
          limit: 10,
          name: `BD-END-${suffix}`,
          active: true,
          now: refNow,
        });

        expect(result.elections.map((e) => e.name).sort()).toEqual([
          `BD-END-${suffix}-NOW`,
          `BD-END-${suffix}-PLUS`,
        ]);
        expect(result.total).toBe(2);
      });

      it('active=false returns the complement of the boundary window', async () => {
        await seedElection(`BD-NOT-${suffix}-ACTIVE`, {
          startDate: refDate,
          startTime: refTime,
          endDate: addDays(refDate, 1),
          endTime: timeAt(23, 59, 59),
        });
        await seedElection(`BD-NOT-${suffix}-NOT-STARTED`, {
          startDate: refDate,
          startTime: timeAt(12, 30, 1),
          endDate: addDays(refDate, 1),
          endTime: timeAt(23, 59, 59),
        });
        await seedElection(`BD-NOT-${suffix}-ENDED`, {
          startDate: addDays(refDate, -1),
          startTime: timeAt(0, 0, 0),
          endDate: refDate,
          endTime: timeAt(12, 29, 59),
        });

        const result = await repository.findAll({
          page: 1,
          limit: 10,
          name: `BD-NOT-${suffix}`,
          active: false,
          now: refNow,
        });

        expect(result.elections.map((e) => e.name).sort()).toEqual([
          `BD-NOT-${suffix}-ENDED`,
          `BD-NOT-${suffix}-NOT-STARTED`,
        ]);
        expect(result.total).toBe(2);
      });
    });

    it('combines name, status and active filters into the exact intersection', async () => {
      const active = await seedElection(`COMB-${suffix}-OK`);
      await prisma.election.update({
        where: { id: active.id as string },
        data: { current_status: 'PENDING' },
      });
      await seedElection(`COMB-${suffix}-WRONG-STATUS`);
      await prisma.election.update({
        where: { name: `COMB-${suffix}-WRONG-STATUS` },
        data: { current_status: 'CREATED' },
      });
      const notActive = await seedElection(`COMB-${suffix}-NOT-ACTIVE`, {
        startDate: addDays(today, 1),
        endDate: addDays(today, 2),
      });
      await prisma.election.update({
        where: { id: notActive.id as string },
        data: { current_status: 'PENDING' },
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `COMB-${suffix}`,
        status: 'PENDING',
        active: true,
      });

      expect(result.elections.map((e) => e.name)).toEqual([`COMB-${suffix}-OK`]);
      expect(result.total).toBe(1);
    });

    it('combines active with a lifecycle status', async () => {
      const pendingActive = await seedElection(`AST-${suffix}-P-OK`);
      await prisma.election.update({
        where: { id: pendingActive.id as string },
        data: { current_status: 'PENDING' },
      });
      const pendingPast = await seedElection(`AST-${suffix}-P-PAST`, {
        startDate: addDays(today, -2),
        endDate: addDays(today, -1),
        endTime: timeAt(0, 0, 0),
      });
      await prisma.election.update({
        where: { id: pendingPast.id as string },
        data: { current_status: 'PENDING' },
      });

      const result = await repository.findAll({
        page: 1,
        limit: 10,
        name: `AST-${suffix}`,
        status: 'PENDING',
        active: true,
      });

      expect(result.elections.map((e) => e.name)).toEqual([`AST-${suffix}-P-OK`]);
      expect(result.total).toBe(1);
    });

    it('returns an empty result when no election matches', async () => {
      const result = await repository.findAll({ page: 1, limit: 10, name: `NO-MATCH-${suffix}` });

      expect(result.elections).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('hasElectoralRoll', () => {
    const seededElectorIds: string[] = [];

    afterEach(async () => {
      await prisma.electoralRoll.deleteMany({ where: { elector_id: { in: seededElectorIds } } });
      await prisma.elector.deleteMany({ where: { id: { in: seededElectorIds } } });
      seededElectorIds.length = 0;
    });

    async function seedElector(): Promise<string> {
      const elector = await prisma.elector.create({
        data: {
          first_name: 'Test',
          last_name: 'Elector',
          email: `roll-${suffix}-${Math.random()}@example.com`,
          password_hash: 'hash',
          student_code: `RL-${Date.now()}-${Math.random()}`,
          program_code: 'PC',
          status: 'ACTIVE',
        },
      });
      seededElectorIds.push(elector.id);
      return elector.id;
    }

    async function seedRoll(electionId: string, electorId: string): Promise<void> {
      await prisma.electoralRoll.create({
        data: { election_id: electionId, elector_id: electorId },
      });
    }

    it('R-1: returns false for a fresh election with no roll rows', async () => {
      const name = `HASROLL-EMPTY-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));

      expect(await repository.hasElectoralRoll(saved.id as string)).toBe(false);
    });

    it('R-2: returns true once a single roll row exists', async () => {
      const name = `HASROLL-ONE-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const electorId = await seedElector();
      await seedRoll(saved.id as string, electorId);

      expect(await repository.hasElectoralRoll(saved.id as string)).toBe(true);
    });

    it('R-3: returns true when multiple roll rows exist (count-gated existence)', async () => {
      const name = `HASROLL-MANY-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const electorA = await seedElector();
      const electorB = await seedElector();
      await seedRoll(saved.id as string, electorA);
      await seedRoll(saved.id as string, electorB);

      expect(await repository.hasElectoralRoll(saved.id as string)).toBe(true);
    });

    it('R-4: returns false again after all roll rows are removed (current persisted state)', async () => {
      const name = `HASROLL-GONE-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const electorId = await seedElector();
      await seedRoll(saved.id as string, electorId);
      expect(await repository.hasElectoralRoll(saved.id as string)).toBe(true);

      await prisma.electoralRoll.deleteMany({ where: { election_id: saved.id as string } });
      expect(await repository.hasElectoralRoll(saved.id as string)).toBe(false);
    });

    it('R-5: returns false without throwing for a nonexistent election id', async () => {
      expect(await repository.hasElectoralRoll('00000000-0000-0000-0000-000000000000')).toBe(false);
    });
  });

  describe('hasCandidates / hasVotes / delete', () => {
    const seededCandidateIds: string[] = [];
    const seededVoteIds: string[] = [];
    const seededElectorIds: string[] = [];

    afterEach(async () => {
      await prisma.voteMetadata.deleteMany({ where: { id: { in: seededVoteIds } } });
      await prisma.candiday.deleteMany({
        where: { candidate_id: { in: seededCandidateIds } },
      });
      await prisma.candidate.deleteMany({ where: { id: { in: seededCandidateIds } } });
      await prisma.electoralRoll.deleteMany({ where: { elector_id: { in: seededElectorIds } } });
      await prisma.elector.deleteMany({ where: { id: { in: seededElectorIds } } });
      seededCandidateIds.length = 0;
      seededVoteIds.length = 0;
      seededElectorIds.length = 0;
    });

    async function seedCandidacy(electionId: string): Promise<void> {
      const candidate = await prisma.candidate.create({
        data: {
          first_name: 'Test',
          last_name: 'Candidate',
          student_code: `SC-${Date.now()}-${Math.random()}`,
          program_code: 'PC',
          identification_number: `ID-${Date.now()}-${Math.random()}`,
          status: 'ACTIVE',
        },
      });
      seededCandidateIds.push(candidate.id);
      await prisma.candiday.create({
        data: { candidate_id: candidate.id, election_id: electionId, position_number: 1 },
      });
    }

    async function seedVote(electionId: string): Promise<void> {
      const vote = await prisma.voteMetadata.create({
        data: { election_id: electionId, tx_hash: `0x${Date.now()}-${Math.random()}` },
      });
      seededVoteIds.push(vote.id);
    }

    it('hasCandidates returns false for an empty election and true after a candidacy is added', async () => {
      const name = `HASCAND-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const id = saved.id as string;

      expect(await repository.hasCandidates(id)).toBe(false);

      await seedCandidacy(id);
      expect(await repository.hasCandidates(id)).toBe(true);
    });

    it('hasVotes returns false for an empty election and true after a vote is added', async () => {
      const name = `HASVOTE-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const id = saved.id as string;

      expect(await repository.hasVotes(id)).toBe(false);

      await seedVote(id);
      expect(await repository.hasVotes(id)).toBe(true);
    });

    it('delete removes a CREATED election with no related rows', async () => {
      const name = `DEL-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const id = saved.id as string;

      await repository.delete(id);

      expect(await prisma.election.findUnique({ where: { id } })).toBeNull();
    });

    it('delete removes the election and related electoral rolls without orphans', async () => {
      const name = `DELCHILD-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      const id = saved.id as string;

      const elector = await prisma.elector.create({
        data: {
          first_name: 'Test',
          last_name: 'Elector',
          email: `e2e-${suffix}-${Math.random()}@example.com`,
          password_hash: 'hash',
          student_code: `ELE-${Date.now()}-${Math.random()}`,
          program_code: 'PC',
          status: 'ACTIVE',
        },
      });
      seededElectorIds.push(elector.id);
      await prisma.electoralRoll.create({
        data: { election_id: id, elector_id: elector.id },
      });

      await repository.delete(id);

      expect(await prisma.election.findUnique({ where: { id } })).toBeNull();
      expect(await prisma.electoralRoll.findMany({ where: { election_id: id } })).toHaveLength(0);
      // The elector itself is preserved (no cleanup of unrelated entities).
      expect(await prisma.elector.findUnique({ where: { id: elector.id } })).not.toBeNull();
    });

    it('delete throws ElectionNotFoundError when the election does not exist', async () => {
      await expect(
        repository.delete('00000000-0000-0000-0000-000000000000'),
      ).rejects.toBeInstanceOf(ElectionNotFoundError);
    });
  });

  describe('findExpiredActive', () => {
    // Fixed reference instant so every boundary branch is deterministic:
    // 2026-10-01T12:30:00Z. Reference window mirrors the entity fixtures (end 18:00Z).
    const refNow = new Date(Date.UTC(2026, 9, 1, 12, 30, 0));
    const refToday = new Date(Date.UTC(2026, 9, 1));
    const refYesterday = new Date(Date.UTC(2026, 8, 30));
    const refTomorrow = new Date(Date.UTC(2026, 9, 2));
    const timeAt = (hh: number, mm = 0, ss = 0): Date => new Date(Date.UTC(1970, 0, 1, hh, mm, ss));

    async function seedExpiredCandidate(
      name: string,
      over: Partial<{
        startDate: Date;
        startTime: Date;
        endDate: Date;
        endTime: Date;
      }> = {},
      status: ElectionStatus = 'ACTIVE',
    ): Promise<ElectionEntity> {
      usedNames.push(name);
      const saved = await repository.create(
        ElectionEntity.create({
          electionCode: nextElectionCode(),
          name,
          description: 'findExpiredActive integration test election.',
          startDate: refYesterday,
          startTime: timeAt(0, 0, 0),
          endDate: refToday,
          endTime: timeAt(18, 0, 0),
          ...over,
        }),
      );
      await prisma.election.update({
        where: { id: saved.id as string },
        data: { current_status: status },
      });
      return saved;
    }

    it('EXP-1: returns an ACTIVE election whose end_date is a previous day (downtime recovery)', async () => {
      const saved = await seedExpiredCandidate(`EXP1-${suffix}`, { endDate: refYesterday });

      const results = await repository.findExpiredActive(refNow);

      expect(results.some((e) => e.id === saved.id)).toBe(true);
    });

    it('EXP-2: returns an ACTIVE election at the exact inclusive boundary (end_time == now time)', async () => {
      const saved = await seedExpiredCandidate(`EXP2-${suffix}`, {
        endDate: refToday,
        endTime: timeAt(12, 30, 0),
      });

      const results = await repository.findExpiredActive(refNow);

      expect(results.some((e) => e.id === saved.id)).toBe(true);
    });

    it('EXP-3: returns an ACTIVE election whose end_time is one second before now (same day)', async () => {
      const saved = await seedExpiredCandidate(`EXP3-${suffix}`, {
        endDate: refToday,
        endTime: timeAt(12, 29, 59),
      });

      const results = await repository.findExpiredActive(refNow);

      expect(results.some((e) => e.id === saved.id)).toBe(true);
    });

    it('EXP-4: does NOT return an ACTIVE election whose end_time is one second after now (same day)', async () => {
      const saved = await seedExpiredCandidate(`EXP4-${suffix}`, {
        endDate: refToday,
        endTime: timeAt(12, 30, 1),
      });

      const results = await repository.findExpiredActive(refNow);

      expect(results.some((e) => e.id === saved.id)).toBe(false);
    });

    it('EXP-5: does NOT return an ACTIVE election whose end_date is tomorrow', async () => {
      const saved = await seedExpiredCandidate(`EXP5-${suffix}`, { endDate: refTomorrow });

      const results = await repository.findExpiredActive(refNow);

      expect(results.some((e) => e.id === saved.id)).toBe(false);
    });

    it.each(['CREATED', 'PENDING', 'PUBLISHED', 'CLOSED', 'CANCELLED'] as const)(
      'EXP-6: does NOT return a %s election with a past end date (only ACTIVE is eligible)',
      async (status) => {
        const saved = await seedExpiredCandidate(
          `EXP6-${status}-${suffix}`,
          { endDate: refYesterday },
          status,
        );

        const results = await repository.findExpiredActive(refNow);

        expect(results.some((e) => e.id === saved.id)).toBe(false);
      },
    );

    it('EXP-7: returns exactly the matching ACTIVE-ended elections as ElectionEntity instances', async () => {
      const matchA = await seedExpiredCandidate(`EXP7-A-${suffix}`, { endDate: refYesterday });
      const matchB = await seedExpiredCandidate(`EXP7-B-${suffix}`, {
        endDate: refToday,
        endTime: timeAt(12, 0, 0),
      });
      const notEnded = await seedExpiredCandidate(`EXP7-F-${suffix}`, { endDate: refTomorrow });
      const endsAfterNow = await seedExpiredCandidate(`EXP7-N-${suffix}`, {
        endDate: refToday,
        endTime: timeAt(12, 31, 0),
      });
      const notActive = await seedExpiredCandidate(
        `EXP7-P-${suffix}`,
        { endDate: refYesterday },
        'PENDING',
      );

      const results = await repository.findExpiredActive(refNow);
      const returnedIds = results.map((e) => e.id);

      expect(returnedIds.sort()).toEqual([matchA.id, matchB.id].sort());
      expect(returnedIds).not.toContain(notEnded.id);
      expect(returnedIds).not.toContain(endsAfterNow.id);
      expect(returnedIds).not.toContain(notActive.id);
      for (const election of results) {
        expect(election).toBeInstanceOf(ElectionEntity);
        expect(election.currentStatus).toBe('ACTIVE');
        expect(election.id).toBeTruthy();
      }
    });

    it('EXP-8: returns an empty array when no matching rows exist (not null, no throw)', async () => {
      const results = await repository.findExpiredActive(refNow);

      expect(results).toEqual([]);
      expect(Array.isArray(results)).toBe(true);
    });
  });

  describe('findStatusHistory', () => {
    const usedUserIds: string[] = [];

    afterEach(async () => {
      // History rows are removed first (restrictive FK), then their users; the
      // outer suite removes the elections afterwards.
      if (usedUserIds.length > 0) {
        await prisma.electionStatusHistory.deleteMany({
          where: { user_id: { in: usedUserIds } },
        });

        await prisma.user.deleteMany({
          where: { id: { in: usedUserIds } },
        });

        usedUserIds.length = 0;
      }
    });

    async function seedUser(): Promise<string> {
      const role = await prisma.role.upsert({
        where: { name: 'ADMINISTRATOR' },
        update: {},
        create: { name: 'ADMINISTRATOR' },
      });

      const user = await prisma.user.create({
        data: {
          first_name: 'History',
          last_name: 'Reader',
          email: `history-reader-${suffix}-${Math.random()}@example.com`,
          password_hash: 'pbkdf2$placeholder',
          role_id: role.id,
          status: 'ACTIVE',
        },
      });

      usedUserIds.push(user.id);
      return user.id;
    }

    async function seedHistory(
      electionId: string,
      userId: string,
      newStatus: ElectionStatus,
      changedAt: Date,
    ): Promise<void> {
      await prisma.electionStatusHistory.create({
        data: {
          election_id: electionId,
          user_id: userId,
          old_status: 'CREATED',
          new_status: newStatus,
          changed_at: changedAt,
        },
      });
    }

    it('IR-01: returns an empty list for an election with no recorded transitions', async () => {
      const name = `FH-EMPTY-${suffix}`;
      usedNames.push(name);

      const saved = await repository.create(buildEntity(name));

      const history = await repository.findStatusHistory(saved.id as string);

      expect(history).toEqual([]);
    });

    it('IR-02: returns transitions recorded via updateStatus ordered from oldest to newest', async () => {
      const name = `FH-ROUNDTRIP-${suffix}`;
      usedNames.push(name);

      const saved = await repository.create(buildEntity(name));
      const userId = await seedUser();

      await repository.updateStatus(saved.id as string, 'PENDING', userId);
      await repository.updateStatus(saved.id as string, 'ACTIVE', userId);

      const history = await repository.findStatusHistory(saved.id as string);

      expect(history).toHaveLength(2);
      expect(history[0].status).toBe('PENDING');
      expect(history[0].timestamp).toBeInstanceOf(Date);
      expect(history[1].status).toBe('ACTIVE');
      expect(history[1].timestamp.getTime()).toBeGreaterThanOrEqual(history[0].timestamp.getTime());
    });

    it('IR-02b: persists the lifecycle instant matching each status transition', async () => {
      const lifecycleName = `FH-LIFECYCLE-${suffix}`;
      const cancelName = `FH-CANCEL-${suffix}`;
      usedNames.push(lifecycleName, cancelName);

      const userId = await seedUser();
      const lifecycle = await repository.create(buildEntity(lifecycleName));
      const canceled = await repository.create(buildEntity(cancelName));

      await repository.updateStatus(lifecycle.id as string, 'ACTIVE', userId);
      await repository.updateStatus(lifecycle.id as string, 'CLOSED', userId);
      await repository.updateStatus(lifecycle.id as string, 'PUBLISHED', userId);
      await repository.updateStatus(canceled.id as string, 'CANCELLED', userId);

      const lifecycleRow = await prisma.election.findUnique({
        where: { id: lifecycle.id as string },
      });
      const canceledRow = await prisma.election.findUnique({
        where: { id: canceled.id as string },
      });
      const lifecycleHistory = await repository.findStatusHistory(lifecycle.id as string);
      const canceledHistory = await repository.findStatusHistory(canceled.id as string);

      expect(lifecycleRow!.started_at).toEqual(lifecycleHistory[0].timestamp);
      expect(lifecycleRow!.closed_at).toEqual(lifecycleHistory[1].timestamp);
      expect(lifecycleRow!.published_at).toEqual(lifecycleHistory[2].timestamp);
      expect(canceledRow!.canceled_at).toEqual(canceledHistory[0].timestamp);
    });

    it('IR-03: orders directly seeded rows by changed_at ascending, exposing new_status as status', async () => {
      const name = `FH-ORDER-${suffix}`;
      usedNames.push(name);

      const saved = await repository.create(buildEntity(name));
      const userId = await seedUser();

      // Deliberately out of chronological order: the repository must sort them.
      await seedHistory(saved.id as string, userId, 'ACTIVE', new Date('2026-08-21T10:00:00.000Z'));

      await seedHistory(
        saved.id as string,
        userId,
        'PENDING',
        new Date('2026-08-20T10:00:00.000Z'),
      );

      const history = await repository.findStatusHistory(saved.id as string);

      expect(history.map((entry) => entry.status)).toEqual(['PENDING', 'ACTIVE']);

      expect(history.map((entry) => entry.timestamp)).toEqual([
        new Date('2026-08-20T10:00:00.000Z'),
        new Date('2026-08-21T10:00:00.000Z'),
      ]);
    });

    it('IR-04: is scoped to the requested election and never returns another election history', async () => {
      const nameA = `FH-SCOPE-A-${suffix}`;
      const nameB = `FH-SCOPE-B-${suffix}`;
      usedNames.push(nameA, nameB);

      const electionA = await repository.create(buildEntity(nameA));
      const electionB = await repository.create(buildEntity(nameB));
      const userId = await seedUser();

      await seedHistory(
        electionA.id as string,
        userId,
        'PENDING',
        new Date('2026-08-20T10:00:00.000Z'),
      );

      await seedHistory(
        electionB.id as string,
        userId,
        'ACTIVE',
        new Date('2026-08-21T10:00:00.000Z'),
      );

      const historyA = await repository.findStatusHistory(electionA.id as string);

      expect(historyA.map((entry) => entry.status)).toEqual(['PENDING']);
      expect(historyA[0].timestamp).toEqual(new Date('2026-08-20T10:00:00.000Z'));
    });

    it('IR-05: returns an empty list without throwing for a nonexistent election id', async () => {
      const history = await repository.findStatusHistory('00000000-0000-0000-0000-000000000000');

      expect(history).toEqual([]);
    });
  });

  describe('updateStatus to CANCELLED and enum round-trip', () => {
    const usedUserIds: string[] = [];

    afterEach(async () => {
      if (usedUserIds.length > 0) {
        await prisma.electionStatusHistory.deleteMany({
          where: { user_id: { in: usedUserIds } },
        });
        await prisma.user.deleteMany({ where: { id: { in: usedUserIds } } });
        usedUserIds.length = 0;
      }
    });

    async function seedUser(): Promise<string> {
      const role = await prisma.role.upsert({
        where: { name: 'ADMINISTRATOR' },
        update: {},
        create: { name: 'ADMINISTRATOR' },
      });
      const user = await prisma.user.create({
        data: {
          first_name: 'Cancel',
          last_name: 'Actor',
          email: `cancel-actor-${suffix}-${Math.random()}@example.com`,
          password_hash: 'pbkdf2$placeholder',
          role_id: role.id,
          status: 'ACTIVE',
        },
      });
      usedUserIds.push(user.id);
      return user.id;
    }

    it('IU-10: guarded updateStatus to CANCELLED records exactly one history row per source state', async () => {
      const sources: ElectionStatus[] = ['PENDING', 'CREATED', 'ACTIVE', 'CLOSED'];
      const userId = await seedUser();

      for (const source of sources) {
        const name = `IU10-${source}-${suffix}-${Math.random()}`;
        usedNames.push(name);
        const saved = await repository.create(buildEntity(name));
        await prisma.election.update({
          where: { id: saved.id as string },
          data: { current_status: source },
        });

        const updated = await repository.updateStatus(
          saved.id as string,
          'CANCELLED',
          userId,
          source,
        );

        expect(updated).not.toBeNull();
        expect(updated!.currentStatus).toBe('CANCELLED');

        const row = await prisma.election.findUnique({ where: { id: saved.id as string } });
        expect(row!.current_status).toBe('CANCELLED');

        const history = await prisma.electionStatusHistory.findMany({
          where: { election_id: saved.id as string },
        });
        expect(history).toHaveLength(1);
        expect(history[0].old_status).toBe(source);
        expect(history[0].new_status).toBe('CANCELLED');
        expect(history[0].user_id).toBe(userId);
      }
    });

    it('IU-11: guarded updateStatus to CANCELLED with a stale source resolves null and writes no history', async () => {
      const name = `IU11-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      await prisma.election.update({
        where: { id: saved.id as string },
        data: { current_status: 'CANCELLED' },
      });
      const userId = await seedUser();

      // The election is already CANCELLED, so a guarded transition keyed on ACTIVE (the
      // stale source) loses the race: it must resolve null and write no duplicate history.
      const result = await repository.updateStatus(
        saved.id as string,
        'CANCELLED',
        userId,
        'ACTIVE',
      );

      expect(result).toBeNull();
      expect(
        await prisma.electionStatusHistory.count({ where: { election_id: saved.id as string } }),
      ).toBe(0);
    });

    it('IU-12: two concurrent ACTIVE -> CANCELLED writes produce exactly one history row', async () => {
      const name = `IU12-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      await prisma.election.update({
        where: { id: saved.id as string },
        data: { current_status: 'ACTIVE' },
      });
      const userId = await seedUser();

      const [a, b] = await Promise.all([
        repository.updateStatus(saved.id as string, 'CANCELLED', userId, 'ACTIVE'),
        repository.updateStatus(saved.id as string, 'CANCELLED', userId, 'ACTIVE'),
      ]);

      const nonNull = [a, b].filter((r) => r !== null);
      expect(nonNull).toHaveLength(1);
      expect(
        await prisma.electionStatusHistory.count({ where: { election_id: saved.id as string } }),
      ).toBe(1);
    });

    it('MIG-01: a CANCELLED value round-trips through the mapper into the domain entity', async () => {
      const name = `MIG1-${suffix}`;
      usedNames.push(name);
      const saved = await repository.create(buildEntity(name));
      await prisma.election.update({
        where: { id: saved.id as string },
        data: { current_status: 'CANCELLED' },
      });

      const found = await repository.findById(saved.id as string);
      expect(found).not.toBeNull();
      expect(found!.currentStatus).toBe('CANCELLED');
    });
  });

  describe('blank-vote candidacy synchronization', () => {
    const createdIds: string[] = [];

    afterEach(async () => {
      await prisma.candiday.deleteMany({ where: { election_id: { in: createdIds } } });
      await prisma.election.deleteMany({ where: { id: { in: createdIds } } });
      createdIds.length = 0;
    });

    async function createElection(label: string, enabled: boolean): Promise<ElectionEntity> {
      const entity = buildEntity(`BLANK-${label}-${suffix}`);
      entity.blankVoteEnabled = enabled;
      const saved = await repository.create(entity);
      createdIds.push(saved.id as string);
      return saved;
    }

    function candidaciesOf(election: ElectionEntity) {
      return prisma.candiday.findMany({ where: { election_id: election.id as string } });
    }

    // Hides the reserved candidate from this transaction only, never from the database.
    function repositoryWithoutReservedCandidate(): PrismaElectionRepository {
      const client = prisma.$extends({
        query: { candidate: { findFirst: () => Promise.resolve(null) } },
      });
      return new PrismaElectionRepository(client as unknown as PrismaService);
    }

    it('the migration seeds one reserved candidate and rejects a second one', async () => {
      const rows = await prisma.candidate.findMany({ where: { esVotoEnBlanco: true } });
      expect(rows.map((row) => row.id)).toEqual([BLANK_VOTE_CANDIDATE_ID]);

      await expect(
        prisma.candidate.create({
          data: {
            first_name: 'Other',
            last_name: 'Blank',
            student_code: `BLANK-${suffix}`,
            program_code: '0000',
            identification_number: `BLANK-${suffix}`,
            status: 'ACTIVE',
            esVotoEnBlanco: true,
          },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('create associates the candidacy at position 0 only when enabled', async () => {
      const enabled = await createElection('ON', true);
      const disabled = await createElection('OFF', false);

      expect(await candidaciesOf(enabled)).toEqual([
        expect.objectContaining({ candidate_id: BLANK_VOTE_CANDIDATE_ID, position_number: 0 }),
      ]);
      expect(await candidaciesOf(disabled)).toEqual([]);
    });

    it('update follows the flag idempotently and keeps the reserved candidate', async () => {
      const election = await createElection('TOGGLE', false);

      for (const enabled of [false, true, true, false]) {
        election.blankVoteEnabled = enabled;
        await repository.update(election);
        expect(await candidaciesOf(election)).toHaveLength(enabled ? 1 : 0);
      }
      expect(
        await prisma.candidate.findUnique({ where: { id: BLANK_VOTE_CANDIDATE_ID } }),
      ).not.toBeNull();
    });

    it('concurrent toggles leave the flag and the candidacy consistent', async () => {
      const election = await createElection('RACE', false);
      const on = await repository.findById(election.id as string);
      const off = await repository.findById(election.id as string);
      on!.blankVoteEnabled = true;

      await Promise.all([repository.update(on!), repository.update(off!), repository.update(on!)]);

      const stored = await repository.findById(election.id as string);
      expect(await candidaciesOf(election)).toHaveLength(stored!.blankVoteEnabled ? 1 : 0);
    });

    it('rolls back create and update when the reserved candidate is missing', async () => {
      const broken = repositoryWithoutReservedCandidate();
      const name = `BLANK-MISSING-${suffix}`;
      const entity = buildEntity(name);
      entity.blankVoteEnabled = true;
      await expect(broken.create(entity)).rejects.toBeInstanceOf(BlankVoteCandidateNotFoundError);
      expect(await prisma.election.findUnique({ where: { name } })).toBeNull();

      const election = await createElection('ROLLBACK', false);
      election.blankVoteEnabled = true;
      await expect(broken.update(election)).rejects.toBeInstanceOf(BlankVoteCandidateNotFoundError);
      const stored = await repository.findById(election.id as string);
      expect(stored!.blankVoteEnabled).toBe(false);
    });
  });
});

describe('PrismaElectionRepository voter eligibility integration', () => {
  let prisma: PrismaService;
  let repository: PrismaElectionRepository;

  const suffix = Date.now();
  const electionIds: string[] = [];
  const electorIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaElectionRepository(prisma);
  });

  afterEach(async () => {
    if (electionIds.length > 0) {
      await prisma.electoralRoll.deleteMany({ where: { election_id: { in: electionIds } } });
      await prisma.electionStatusHistory.deleteMany({
        where: { election_id: { in: electionIds } },
      });
      await prisma.election.deleteMany({ where: { id: { in: electionIds } } });
      electionIds.length = 0;
    }
    if (electorIds.length > 0) {
      await prisma.elector.deleteMany({ where: { id: { in: electorIds } } });
      electorIds.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedElector(label: string): Promise<string> {
    const row = await prisma.elector.create({
      data: {
        first_name: 'Voter',
        last_name: label,
        email: `voter-int-${suffix}-${label}-${Math.random()}@example.com`,
        password_hash: 'pbkdf2$placeholder',
        student_code: `VOTER-${suffix}-${label}-${electorIds.length}`,
        program_code: '2710',
        status: 'ACTIVE',
      },
    });
    electorIds.push(row.id);
    return row.id;
  }

  async function seedElection(options: {
    name: string;
    status?: ElectionStatus;
    startDate?: Date;
    electionCode?: string;
  }): Promise<string> {
    const row = await prisma.election.create({
      data: {
        electionCode: options.electionCode ?? (await nextTestElectionCode(prisma)),
        name: options.name,
        description: 'Voter eligibility integration election.',
        start_date: options.startDate ?? new Date(Date.UTC(2026, 9, 1)),
        start_time: new Date(Date.UTC(1970, 0, 1, 8, 0, 0)),
        end_date: new Date(Date.UTC(2026, 11, 31)),
        end_time: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
        current_status: options.status ?? 'PENDING',
        blank_vote_enabled: false,
      },
    });
    electionIds.push(row.id);
    return row.id;
  }

  it('VE-01: returns only elections with a roll for the authenticated elector', async () => {
    const electorId = await seedElector('ve01');
    const otherElectorId = await seedElector('ve01-other');
    const eligible = await seedElection({ name: `VE01-ELIGIBLE-${suffix}` });
    const notEligible = await seedElection({ name: `VE01-OTHER-${suffix}` });

    await prisma.electoralRoll.create({
      data: { election_id: eligible, elector_id: electorId },
    });
    await prisma.electoralRoll.create({
      data: { election_id: notEligible, elector_id: otherElectorId },
    });

    const result = await repository.findEligibleByElector({
      electorId,
      page: 1,
      limit: 10,
    });

    expect(result.total).toBe(1);
    expect(result.rows.map((row) => row.election.id)).toEqual([eligible]);
  });

  it('VE-02: includes every status when the elector is in the roll', async () => {
    const electorId = await seedElector('ve02');
    const pending = await seedElection({ name: `VE02-PENDING-${suffix}`, status: 'PENDING' });
    const active = await seedElection({ name: `VE02-ACTIVE-${suffix}`, status: 'ACTIVE' });
    const closed = await seedElection({ name: `VE02-CLOSED-${suffix}`, status: 'CLOSED' });

    await prisma.electoralRoll.createMany({
      data: [pending, active, closed].map((electionId) => ({
        election_id: electionId,
        elector_id: electorId,
      })),
    });

    const result = await repository.findEligibleByElector({ electorId, page: 1, limit: 10 });

    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.election.currentStatus).sort()).toEqual([
      'ACTIVE',
      'CLOSED',
      'PENDING',
    ]);
  });

  it('VE-03: maps participation from the elector own roll only', async () => {
    const electorId = await seedElector('ve03');
    const otherElectorId = await seedElector('ve03-other');
    const electionId = await seedElection({ name: `VE03-${suffix}` });
    const participationDate = new Date('2026-10-05T14:30:00.000Z');

    await prisma.electoralRoll.create({
      data: { election_id: electionId, elector_id: electorId },
    });
    await prisma.electoralRoll.create({
      data: {
        election_id: electionId,
        elector_id: otherElectorId,
        has_voted: true,
        last_vote_registered_at: participationDate,
      },
    });

    const result = await repository.findEligibleByElector({ electorId, page: 1, limit: 10 });

    expect(result.rows[0].hasVoted).toBe(false);
    expect(result.rows[0].participationDate).toBeNull();
    expect(result.rows[0]).not.toHaveProperty('lastVoteCandidacyId');

    await prisma.electoralRoll.update({
      where: { election_id_elector_id: { election_id: electionId, elector_id: electorId } },
      data: { has_voted: true, last_vote_registered_at: participationDate },
    });

    const participatory = await repository.findEligibleByElector({
      electorId,
      page: 1,
      limit: 10,
    });

    expect(participatory.rows[0].hasVoted).toBe(true);
    expect(participatory.rows[0].participationDate).toEqual(participationDate);
  });

  it('VE-04: applies electionCode, status and inclusive start_date filters', async () => {
    const electorId = await seedElector('ve04');
    const matching = await seedElection({
      name: `VE04-MATCH-${suffix}`,
      status: 'ACTIVE',
      startDate: new Date(Date.UTC(2026, 9, 15)),
      electionCode: `ELECTION-102026-77${suffix % 10}1`,
    });
    const wrongStatus = await seedElection({
      name: `VE04-STATUS-${suffix}`,
      status: 'CLOSED',
      startDate: new Date(Date.UTC(2026, 9, 15)),
    });
    const outsideRange = await seedElection({
      name: `VE04-RANGE-${suffix}`,
      status: 'ACTIVE',
      startDate: new Date(Date.UTC(2026, 8, 30)),
    });

    await prisma.electoralRoll.createMany({
      data: [matching, wrongStatus, outsideRange].map((electionId) => ({
        election_id: electionId,
        elector_id: electorId,
      })),
    });

    const result = await repository.findEligibleByElector({
      electorId,
      page: 1,
      limit: 10,
      electionCode: '102026',
      status: 'ACTIVE',
      startDateFrom: new Date(Date.UTC(2026, 9, 15)),
      startDateTo: new Date(Date.UTC(2026, 9, 15)),
    });

    expect(result.total).toBe(1);
    expect(result.rows[0].election.id).toBe(matching);
  });

  it('VE-05: paginates with total independent of the offset and deterministic order', async () => {
    const electorId = await seedElector('ve05');
    const first = await seedElection({
      name: `VE05-A-${suffix}`,
      startDate: new Date(Date.UTC(2026, 9, 1)),
    });
    const second = await seedElection({
      name: `VE05-B-${suffix}`,
      startDate: new Date(Date.UTC(2026, 9, 2)),
    });
    const third = await seedElection({
      name: `VE05-C-${suffix}`,
      startDate: new Date(Date.UTC(2026, 9, 3)),
    });

    await prisma.electoralRoll.createMany({
      data: [first, second, third].map((electionId) => ({
        election_id: electionId,
        elector_id: electorId,
      })),
    });

    const result = await repository.findEligibleByElector({ electorId, page: 2, limit: 2 });

    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.election.id)).toEqual([third]);
  });

  it('VE-06: batch status history is grouped and chronological per election', async () => {
    const first = await seedElection({ name: `VE06-A-${suffix}` });
    const second = await seedElection({ name: `VE06-B-${suffix}` });

    await prisma.electionStatusHistory.createMany({
      data: [
        {
          election_id: first,
          old_status: 'CREATED',
          new_status: 'ACTIVE',
          changed_at: new Date('2026-10-01T10:00:00.000Z'),
        },
        {
          election_id: first,
          old_status: 'PENDING',
          new_status: 'CREATED',
          changed_at: new Date('2026-09-01T10:00:00.000Z'),
        },
        {
          election_id: second,
          old_status: 'PENDING',
          new_status: 'CREATED',
          changed_at: new Date('2026-09-02T10:00:00.000Z'),
        },
      ],
    });

    const history = await repository.findStatusHistoryByElectionIds([first, second]);

    expect(
      history.filter((entry) => entry.electionId === first).map((entry) => entry.status),
    ).toEqual(['CREATED', 'ACTIVE']);
    expect(history.filter((entry) => entry.electionId === second)).toHaveLength(1);
    await expect(repository.findStatusHistoryByElectionIds([])).resolves.toEqual([]);
  });
  describe('hasVoted filter', () => {
    const participationDate = new Date('2026-10-05T14:30:00.000Z');

    // One elector with a voted and a non-voted election, plus another elector who
    // voted in the "not voted" election (must not influence the filter).
    async function seedParticipation(label: string) {
      const electorId = await seedElector(label);
      const otherElectorId = await seedElector(`${label}-other`);
      const voted = await seedElection({
        name: `${label}-VOTED-${suffix}`,
        status: 'CLOSED',
        startDate: new Date(Date.UTC(2026, 9, 1)),
      });
      const notVoted = await seedElection({
        name: `${label}-NOT-VOTED-${suffix}`,
        status: 'CLOSED',
        startDate: new Date(Date.UTC(2026, 9, 2)),
      });
      await prisma.electoralRoll.createMany({
        data: [
          {
            election_id: voted,
            elector_id: electorId,
            has_voted: true,
            last_vote_registered_at: participationDate,
          },
          { election_id: notVoted, elector_id: electorId },
          {
            election_id: notVoted,
            elector_id: otherElectorId,
            has_voted: true,
            last_vote_registered_at: participationDate,
          },
        ],
      });
      return { electorId, voted, notVoted };
    }

    it('HV-I-01: hasVoted = true returns only elections the elector voted in', async () => {
      const { electorId, voted } = await seedParticipation('hvi01');

      const result = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        hasVoted: true,
      });

      expect(result.total).toBe(1);
      expect(result.rows.map((row) => row.election.id)).toEqual([voted]);
    });

    it('HV-I-02: hasVoted = false returns only elections not voted by the elector', async () => {
      const { electorId, notVoted } = await seedParticipation('hvi02');

      const result = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        hasVoted: false,
      });

      expect(result.total).toBe(1);
      expect(result.rows.map((row) => row.election.id)).toEqual([notVoted]);
    });

    it('HV-I-03: without hasVoted returns voted and non-voted elections', async () => {
      const { electorId, voted, notVoted } = await seedParticipation('hvi03');

      const result = await repository.findEligibleByElector({ electorId, page: 1, limit: 10 });

      expect(result.total).toBe(2);
      expect(result.rows.map((row) => row.election.id)).toEqual([voted, notVoted]);
    });

    it('HV-I-04: combines hasVoted with status, electionCode and date range (AND)', async () => {
      const electorId = await seedElector('hvi04');
      const code = `ELECTION-102026-88${suffix % 10}1`;
      const matching = await seedElection({
        name: `HVI04-MATCH-${suffix}`,
        status: 'ACTIVE',
        startDate: new Date(Date.UTC(2026, 9, 15)),
        electionCode: code,
      });
      const wrongStatus = await seedElection({
        name: `HVI04-STATUS-${suffix}`,
        status: 'CLOSED',
        startDate: new Date(Date.UTC(2026, 9, 15)),
      });
      const outsideRange = await seedElection({
        name: `HVI04-RANGE-${suffix}`,
        status: 'ACTIVE',
        startDate: new Date(Date.UTC(2026, 8, 1)),
      });
      const notVoted = await seedElection({
        name: `HVI04-NOTVOTED-${suffix}`,
        status: 'ACTIVE',
        startDate: new Date(Date.UTC(2026, 9, 15)),
      });
      await prisma.electoralRoll.createMany({
        data: [
          ...[matching, wrongStatus, outsideRange].map((electionId) => ({
            election_id: electionId,
            elector_id: electorId,
            has_voted: true,
          })),
          { election_id: notVoted, elector_id: electorId },
        ],
      });

      const result = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        status: 'ACTIVE',
        startDateFrom: new Date(Date.UTC(2026, 9, 1)),
        startDateTo: new Date(Date.UTC(2026, 9, 31)),
        hasVoted: true,
      });
      expect(result.rows.map((row) => row.election.id)).toEqual([matching]);

      const byCode = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        electionCode: code.toLowerCase(),
        hasVoted: false,
      });
      expect(byCode.total).toBe(0);
    });

    it('HV-I-05: total reflects the filtered set regardless of page and limit', async () => {
      const electorId = await seedElector('hvi05');
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) {
        ids.push(
          await seedElection({
            name: `HVI05-${i}-${suffix}`,
            startDate: new Date(Date.UTC(2026, 9, 1 + i)),
          }),
        );
      }
      await prisma.electoralRoll.createMany({
        data: ids.map((electionId, i) => ({
          election_id: electionId,
          elector_id: electorId,
          has_voted: i < 3,
        })),
      });

      const firstPage = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 2,
        hasVoted: true,
      });
      const secondPage = await repository.findEligibleByElector({
        electorId,
        page: 2,
        limit: 2,
        hasVoted: true,
      });

      expect(firstPage.total).toBe(3);
      expect(secondPage.total).toBe(3);
      expect(firstPage.rows.map((row) => row.election.id)).toEqual(ids.slice(0, 2));
      expect(secondPage.rows.map((row) => row.election.id)).toEqual([ids[2]]);
    });

    it('HV-I-06: keeps mapping hasVoted and participationDate from the elector own row', async () => {
      const { electorId } = await seedParticipation('hvi06');

      const voted = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        hasVoted: true,
      });
      const notVoted = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        hasVoted: false,
      });

      expect(voted.rows[0].hasVoted).toBe(true);
      expect(voted.rows[0].participationDate).toEqual(participationDate);
      expect(notVoted.rows[0].hasVoted).toBe(false);
      expect(notVoted.rows[0].participationDate).toBeNull();
    });

    it('HV-I-07: does not expose vote content properties', async () => {
      const { electorId } = await seedParticipation('hvi07');

      const result = await repository.findEligibleByElector({
        electorId,
        page: 1,
        limit: 10,
        hasVoted: true,
      });

      expect(Object.keys(result.rows[0]).sort()).toEqual([
        'election',
        'hasVoted',
        'participationDate',
      ]);
      expect(JSON.stringify(result.rows)).not.toMatch(/candidacy|idempotency/i);
    });
  });
  describe('countEligibleByElector', () => {
    const roll = (electionId: string, electorId: string) => ({
      election_id: electionId,
      elector_id: electorId,
    });

    it('SC-I-01: counts only CREATED elections with a roll row for the elector', async () => {
      const electorId = await seedElector('sci01');
      const first = await seedElection({ name: `SCI01-A-${suffix}`, status: 'CREATED' });
      const second = await seedElection({ name: `SCI01-B-${suffix}`, status: 'CREATED' });
      await prisma.electoralRoll.createMany({
        data: [roll(first, electorId), roll(second, electorId)],
      });

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(2);
    });

    it('SC-I-02: excludes every non-CREATED status even with a roll row', async () => {
      const electorId = await seedElector('sci02');
      const created = await seedElection({ name: `SCI02-CREATED-${suffix}`, status: 'CREATED' });
      const others: string[] = [];
      for (const status of [
        'PENDING',
        'ACTIVE',
        'CLOSED',
        'PUBLISHED',
        'CANCELLED',
        'FINALIZING',
        'SYNC_ERROR',
      ] as const) {
        others.push(await seedElection({ name: `SCI02-${status}-${suffix}`, status }));
      }
      await prisma.electoralRoll.createMany({
        data: [created, ...others].map((electionId) => roll(electionId, electorId)),
      });

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(1);
    });

    it('SC-I-03: excludes CREATED elections where the elector is not in the roll', async () => {
      const electorId = await seedElector('sci03');
      const inRoll = await seedElection({ name: `SCI03-IN-${suffix}`, status: 'CREATED' });
      await seedElection({ name: `SCI03-OUT-${suffix}`, status: 'CREATED' });
      await prisma.electoralRoll.create({ data: roll(inRoll, electorId) });

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(1);
    });

    it('SC-I-04: roll rows of other electors do not increase the count', async () => {
      const electorId = await seedElector('sci04');
      const otherId = await seedElector('sci04-other');
      const mine = await seedElection({ name: `SCI04-MINE-${suffix}`, status: 'CREATED' });
      const theirs = await seedElection({ name: `SCI04-THEIRS-${suffix}`, status: 'CREATED' });
      await prisma.electoralRoll.createMany({
        data: [roll(mine, electorId), roll(mine, otherId), roll(theirs, otherId)],
      });

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(1);
    });

    it('SC-I-05: each election counts once even when it has many roll rows', async () => {
      const electorId = await seedElector('sci05');
      const others = [await seedElector('sci05-a'), await seedElector('sci05-b')];
      const electionId = await seedElection({ name: `SCI05-${suffix}`, status: 'CREATED' });
      await prisma.electoralRoll.createMany({
        data: [electorId, ...others].map((id) => roll(electionId, id)),
      });

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(1);
    });

    it('SC-I-06: returns 0 when the elector has no eligible elections', async () => {
      const electorId = await seedElector('sci06');

      await expect(
        repository.countEligibleByElector({ electorId, status: 'CREATED' }),
      ).resolves.toBe(0);
    });

    it('SC-I-07: without status counts every eligible election', async () => {
      const electorId = await seedElector('sci07');
      const created = await seedElection({ name: `SCI07-C-${suffix}`, status: 'CREATED' });
      const active = await seedElection({ name: `SCI07-A-${suffix}`, status: 'ACTIVE' });
      const closed = await seedElection({ name: `SCI07-X-${suffix}`, status: 'CLOSED' });
      await prisma.electoralRoll.createMany({
        data: [created, active, closed].map((electionId) => roll(electionId, electorId)),
      });

      await expect(repository.countEligibleByElector({ electorId })).resolves.toBe(3);
    });

    it('SC-I-08: returns a plain number, ignoring participation state', async () => {
      const electorId = await seedElector('sci08');
      const voted = await seedElection({ name: `SCI08-V-${suffix}`, status: 'CREATED' });
      const notVoted = await seedElection({ name: `SCI08-N-${suffix}`, status: 'CREATED' });
      await prisma.electoralRoll.createMany({
        data: [{ ...roll(voted, electorId), has_voted: true }, roll(notVoted, electorId)],
      });

      const count = await repository.countEligibleByElector({ electorId, status: 'CREATED' });

      expect(typeof count).toBe('number');
      expect(count).toBe(2);
    });
  });
});

describe('PrismaElectionRepository upcoming and active elections for a voter', () => {
  let prisma: PrismaService;
  let repository: PrismaElectionRepository;

  const suffix = Date.now();
  const electionIds: string[] = [];
  const electorIds: string[] = [];

  // Fixed reference instant so the in-course window is deterministic.
  const now = new Date('2026-11-10T12:00:00.000Z');
  const DAY = 24 * 60 * 60 * 1000;
  const at = (offsetMs: number) => new Date(now.getTime() + offsetMs);

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaElectionRepository(prisma);
  });

  afterEach(async () => {
    if (electionIds.length > 0) {
      await prisma.electoralRoll.deleteMany({ where: { election_id: { in: electionIds } } });
      await prisma.election.deleteMany({ where: { id: { in: electionIds } } });
      electionIds.length = 0;
    }
    if (electorIds.length > 0) {
      await prisma.elector.deleteMany({ where: { id: { in: electorIds } } });
      electorIds.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function dateOf(instant: Date): Date {
    return new Date(
      Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate()),
    );
  }

  function timeOf(instant: Date): Date {
    return new Date(
      Date.UTC(1970, 0, 1, instant.getUTCHours(), instant.getUTCMinutes(), instant.getUTCSeconds()),
    );
  }

  async function seedElector(label: string): Promise<string> {
    const row = await prisma.elector.create({
      data: {
        first_name: 'Upcoming',
        last_name: label,
        email: `upcoming-int-${suffix}-${label}-${Math.random()}@example.com`,
        password_hash: 'pbkdf2$placeholder',
        student_code: `UPC-${suffix}-${label}-${electorIds.length}`,
        program_code: '2710',
        status: 'ACTIVE',
      },
    });
    electorIds.push(row.id);
    return row.id;
  }

  async function seedElection(options: {
    label: string;
    status: ElectionStatus;
    start: Date;
    end: Date;
    electorId?: string;
    hasVoted?: boolean;
  }): Promise<string> {
    const row = await prisma.election.create({
      data: {
        electionCode: await nextTestElectionCode(prisma),
        name: `UPC-${options.label}-${suffix}-${Math.random()}`,
        description: 'Upcoming elections integration election.',
        start_date: dateOf(options.start),
        start_time: timeOf(options.start),
        end_date: dateOf(options.end),
        end_time: timeOf(options.end),
        current_status: options.status,
        blank_vote_enabled: false,
      },
    });
    electionIds.push(row.id);
    if (options.electorId) {
      await prisma.electoralRoll.create({
        data: {
          election_id: row.id,
          elector_id: options.electorId,
          has_voted: options.hasVoted ?? false,
        },
      });
    }
    return row.id;
  }

  async function idsFor(electorId: string): Promise<string[]> {
    const rows = await repository.findUpcomingAndActiveByElector({ electorId, now });
    return rows.map((row) => row.election.id as string);
  }

  it('UP-01: excludes CREATED elections starting within (now, now+30d] (TS-248)', async () => {
    const electorId = await seedElector('up01');
    await seedElection({
      label: 'soon',
      status: 'CREATED',
      start: at(2 * DAY),
      end: at(3 * DAY),
      electorId,
    });
    await seedElection({
      label: 'boundary',
      status: 'CREATED',
      start: at(30 * DAY),
      end: at(31 * DAY),
      electorId,
    });

    expect(await idsFor(electorId)).toEqual([]);
  });

  it('UP-02: excludes CREATED beyond 30 days, already started, and PENDING elections', async () => {
    const electorId = await seedElector('up02');
    await seedElection({
      label: 'far',
      status: 'CREATED',
      start: at(30 * DAY + 1000),
      end: at(31 * DAY),
      electorId,
    });
    await seedElection({
      label: 'started',
      status: 'CREATED',
      start: at(-1000),
      end: at(DAY),
      electorId,
    });
    await seedElection({
      label: 'pending',
      status: 'PENDING',
      start: at(2 * DAY),
      end: at(3 * DAY),
      electorId,
    });

    expect(await idsFor(electorId)).toEqual([]);
  });

  it('UP-03: includes ACTIVE elections in course even if they started over 30 days ago', async () => {
    const electorId = await seedElector('up03');
    const longRunning = await seedElection({
      label: 'long',
      status: 'ACTIVE',
      start: at(-40 * DAY),
      end: at(DAY),
      electorId,
    });

    expect(await idsFor(electorId)).toEqual([longRunning]);
  });

  it('UP-04: excludes ACTIVE elections already ended and CLOSED/PUBLISHED/CANCELLED', async () => {
    const electorId = await seedElector('up04');
    await seedElection({
      label: 'expired',
      status: 'ACTIVE',
      start: at(-2 * DAY),
      end: at(-1000),
      electorId,
    });
    for (const status of ['CLOSED', 'PUBLISHED', 'CANCELLED'] as const) {
      await seedElection({
        label: status,
        status,
        start: at(-DAY),
        end: at(DAY),
        electorId,
      });
    }

    expect(await idsFor(electorId)).toEqual([]);
  });

  it('UP-05: excludes elections where the voter is not in the electoral roll', async () => {
    const electorId = await seedElector('up05');
    const otherId = await seedElector('up05-other');
    await seedElection({
      label: 'other-roll',
      status: 'ACTIVE',
      start: at(-DAY),
      end: at(DAY),
      electorId: otherId,
    });
    // ACTIVE and in course: only the missing roll row excludes it.
    await seedElection({ label: 'no-roll', status: 'ACTIVE', start: at(-DAY), end: at(DAY) });

    expect(await idsFor(electorId)).toEqual([]);
  });

  it('UP-06: includes already-voted elections with hasVoted true and no vote content', async () => {
    const electorId = await seedElector('up06');
    await seedElection({
      label: 'voted',
      status: 'ACTIVE',
      start: at(-DAY),
      end: at(DAY),
      electorId,
      hasVoted: true,
    });

    const rows = await repository.findUpcomingAndActiveByElector({ electorId, now });

    expect(rows).toHaveLength(1);
    expect(rows[0].hasVoted).toBe(true);
    expect(Object.keys(rows[0]).sort()).toEqual(['election', 'hasVoted', 'participationDate']);
  });

  it('UP-07: orders ACTIVE elections by start_date, start_time, id ascending', async () => {
    const electorId = await seedElector('up07');
    const later = await seedElection({
      label: 'later',
      status: 'ACTIVE',
      start: at(-DAY),
      end: at(DAY),
      electorId,
    });
    const earliest = await seedElection({
      label: 'earliest',
      status: 'ACTIVE',
      start: at(-5 * DAY),
      end: at(DAY),
      electorId,
    });
    const sameDayEarlier = await seedElection({
      label: 'same-day-earlier',
      status: 'ACTIVE',
      start: at(-DAY - 60 * 60 * 1000),
      end: at(DAY),
      electorId,
    });

    expect(await idsFor(electorId)).toEqual([earliest, sameDayEarlier, later]);
  });

  it('UP-08: includes ACTIVE elections starting or ending exactly at now (inclusive bounds)', async () => {
    const electorId = await seedElector('up08');
    const startsNow = await seedElection({
      label: 'starts-now',
      status: 'ACTIVE',
      start: now,
      end: at(DAY),
      electorId,
    });
    const endsNow = await seedElection({
      label: 'ends-now',
      status: 'ACTIVE',
      start: at(-DAY),
      end: now,
      electorId,
    });

    expect(await idsFor(electorId)).toEqual([endsNow, startsNow]);
  });

  it('UP-09: excludes FINALIZING and SYNC_ERROR elections in course', async () => {
    const electorId = await seedElector('up09');
    for (const status of ['FINALIZING', 'SYNC_ERROR'] as const) {
      await seedElection({ label: status, status, start: at(-DAY), end: at(DAY), electorId });
    }

    expect(await idsFor(electorId)).toEqual([]);
  });
});
