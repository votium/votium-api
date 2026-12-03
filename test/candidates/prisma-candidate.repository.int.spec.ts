import { BLANK_VOTE_CANDIDATE_ID } from '../../src/shared/constants/blank-vote.constants';
import { PrismaService } from '../../src/shared/database/prisma.service';
import { CandidateEntity } from '../../src/modules/candidates/domain/entities/candidate.entity';
import { CandidateDuplicateError } from '../../src/modules/candidates/domain/errors/candidate-duplicate.error';
import type { CandidateSearchParams } from '../../src/modules/candidates/domain/repositories/candidate.repository.interface';
import { PrismaCandidateRepository } from '../../src/modules/candidates/infrastructure/repositories/prisma-candidate.repository';

describe('PrismaCandidateRepository integration', () => {
  let prisma: PrismaService;
  let repository: PrismaCandidateRepository;

  const suffix = Date.now();
  const usedStudentCodes: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaCandidateRepository(prisma);
  });

  afterEach(async () => {
    if (usedStudentCodes.length > 0) {
      await prisma.candidate.deleteMany({
        where: { student_code: { in: usedStudentCodes } },
      });
      usedStudentCodes.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function buildEntity(studentCode: string, identificationNumber: string): CandidateEntity {
    return CandidateEntity.create({
      firstName: 'Juan',
      lastName: 'Garcia',
      studentCode,
      programCode: '1234',
      identificationNumber,
    });
  }

  function buildEntityWithCompanion(
    studentCode: string,
    identificationNumber: string,
    companion: {
      companionFirstName: string;
      companionLastName: string;
      companionStudentCode: string;
      companionProgramCode: string;
      companionIdentification: string;
    },
  ): CandidateEntity {
    return CandidateEntity.create({
      firstName: 'Juan',
      lastName: 'Garcia',
      studentCode,
      programCode: '1234',
      identificationNumber,
      ...companion,
    });
  }

  const companionSet = {
    companionFirstName: 'Maria',
    companionLastName: 'Lopez',
    companionStudentCode: '20209999',
    companionProgramCode: '9999',
    companionIdentification: '2000000000',
  };

  it('persists a candidate and returns a Prisma-generated id', async () => {
    const code = `INT-${suffix}`;
    usedStudentCodes.push(code);

    const saved = await repository.create(buildEntity(code, `ID-INT-${suffix}`));

    expect(saved.id).toBeTruthy();
    expect(saved.id).not.toBeNull();
  });

  it('returns a Prisma-generated createdAt', async () => {
    const code = `DATE-${suffix}`;
    usedStudentCodes.push(code);

    const saved = await repository.create(buildEntity(code, `ID-DATE-${suffix}`));

    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.createdAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(saved.createdAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('stores all provided fields correctly', async () => {
    const code = `FIELDS-${suffix}`;
    usedStudentCodes.push(code);

    const saved = await repository.create(buildEntity(code, `ID-FIELDS-${suffix}`));

    expect(saved).toEqual(
      expect.objectContaining({
        firstName: 'Juan',
        lastName: 'Garcia',
        studentCode: code,
        programCode: '1234',
        identificationNumber: `ID-FIELDS-${suffix}`,
      }),
    );
  });

  it('stores the initial status ACTIVE (application-supplied, no DB default)', async () => {
    const code = `STATUS-${suffix}`;
    usedStudentCodes.push(code);

    const saved = await repository.create(buildEntity(code, `ID-STATUS-${suffix}`));

    expect(saved.status).toBe(CandidateEntity.DEFAULT_STATUS);
    expect(saved.status).toBe('ACTIVE');
  });

  it('rejects a duplicate student_code with CandidateDuplicateError', async () => {
    const code = `DUPCODE-${suffix}`;
    usedStudentCodes.push(code);

    await repository.create(buildEntity(code, `ID-DUP-1-${suffix}`));

    await expect(repository.create(buildEntity(code, `ID-DUP-2-${suffix}`))).rejects.toBeInstanceOf(
      CandidateDuplicateError,
    );
  });

  it('rejects a duplicate identification_number with CandidateDuplicateError', async () => {
    const idNumber = `IDDUP-${suffix}`;
    const code1 = `MAIL-1-${suffix}`;
    const code2 = `MAIL-2-${suffix}`;
    usedStudentCodes.push(code1, code2);

    await repository.create(buildEntity(code1, idNumber));

    await expect(repository.create(buildEntity(code2, idNumber))).rejects.toBeInstanceOf(
      CandidateDuplicateError,
    );
  });

  it('persists distinct candidates independently', async () => {
    const code1 = `IND-1-${suffix}`;
    const code2 = `IND-2-${suffix}`;
    usedStudentCodes.push(code1, code2);

    const first = await repository.create(buildEntity(code1, `ID-IND-1-${suffix}`));
    const second = await repository.create(buildEntity(code2, `ID-IND-2-${suffix}`));

    expect(first.id).not.toBe(second.id);
  });

  it('never updates an existing candidate when a unique constraint rejects the row', async () => {
    const code = `NOUPD-${suffix}`;
    usedStudentCodes.push(code);

    const original = await repository.create(buildEntity(code, `ID-NOUPD-${suffix}`));

    await expect(
      repository.create(buildEntity(code, `ID-NOUPD-2-${suffix}`)),
    ).rejects.toBeInstanceOf(CandidateDuplicateError);

    const rows = await prisma.candidate.findMany({ where: { student_code: code } });
    expect(rows).toHaveLength(1);
    expect(rows[0].identification_number).toBe(`ID-NOUPD-${suffix}`);
    expect(rows[0].first_name).toBe(original.firstName);
  });

  it('sends only the persisted fields: no id/created_at, and includes status', async () => {
    const code = `SPY-${suffix}`;
    usedStudentCodes.push(code);

    const createSpy = jest.spyOn(prisma.candidate, 'create');

    await repository.create(buildEntity(code, `ID-SPY-${suffix}`));

    const data = createSpy.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty('id');
    expect(data).not.toHaveProperty('created_at');
    expect(data).toMatchObject({
      first_name: 'Juan',
      last_name: 'Garcia',
      student_code: code,
      program_code: '1234',
      identification_number: `ID-SPY-${suffix}`,
      status: 'ACTIVE',
    });

    createSpy.mockRestore();
  });

  describe('findById', () => {
    it('returns the candidate with the given id', async () => {
      const code = `FIND-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-FIND-${suffix}`));

      const found = await repository.findById(saved.id!);

      expect(found).not.toBeNull();
      expect(found!.id).toBe(saved.id);
      expect(found!.studentCode).toBe(code);
    });

    it('returns null when the candidate does not exist', async () => {
      const found = await repository.findById(crypto.randomUUID());

      expect(found).toBeNull();
    });

    it('returns an inactive candidate (no status filter)', async () => {
      const code = `FIND-IN-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-FIND-IN-${suffix}`));
      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const found = await repository.findById(saved.id!);

      expect(found).not.toBeNull();
      expect(found!.status).toBe(CandidateEntity.INACTIVE_STATUS);
    });
  });

  describe('updateStatus', () => {
    it('updates only the status field and returns the updated candidate', async () => {
      const code = `STAT-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-STAT-${suffix}`));

      const updated = await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      expect(updated).not.toBeNull();
      expect(updated!.id).toBe(saved.id);
      expect(updated!.status).toBe(CandidateEntity.INACTIVE_STATUS);

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row).not.toBeNull();
      expect(row!.status).toBe('INACTIVE');
      expect(row!.first_name).toBe('Juan');
      expect(row!.last_name).toBe('Garcia');
      expect(row!.student_code).toBe(code);
      expect(row!.program_code).toBe('1234');
      expect(row!.identification_number).toBe(`ID-STAT-${suffix}`);
      expect(row!.created_at).toBeInstanceOf(Date);
    });

    it('does not delete the row', async () => {
      const code = `STAT-NODEL-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-STAT-NODEL-${suffix}`));

      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const rows = await prisma.candidate.findMany({ where: { student_code: code } });
      expect(rows).toHaveLength(1);
    });

    it('returns null when the candidate does not exist', async () => {
      const updated = await repository.updateStatus(
        crypto.randomUUID(),
        CandidateEntity.INACTIVE_STATUS,
      );

      expect(updated).toBeNull();
    });

    it('returns null when the row disappeared between read and update (P2025)', async () => {
      const code = `STAT-GONE-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-STAT-GONE-${suffix}`));

      await prisma.candidate.deleteMany({ where: { student_code: code } });

      const updated = await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      expect(updated).toBeNull();
    });
  });

  describe('reactivate (status reversal)', () => {
    it('INT-R1: flips an INACTIVE candidate back to ACTIVE and preserves other columns', async () => {
      const code = `REACT-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-REACT-${suffix}`));
      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const updated = await repository.updateStatus(saved.id!, CandidateEntity.DEFAULT_STATUS);

      expect(updated).not.toBeNull();
      expect(updated!.id).toBe(saved.id);
      expect(updated!.status).toBe(CandidateEntity.DEFAULT_STATUS);
      expect(updated!.status).toBe('ACTIVE');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.status).toBe('ACTIVE');
      expect(row!.first_name).toBe('Juan');
      expect(row!.student_code).toBe(code);
      expect(row!.identification_number).toBe(`ID-REACT-${suffix}`);
      expect(row!.created_at).toBeInstanceOf(Date);
    });

    it('INT-R2: a reactivated candidate flips to ACTIVE in search() results', async () => {
      const code = `REACTSRCH-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-REACTSRCH-${suffix}`));
      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const before = await repository.search({ page: 1, limit: 100, studentCode: code });
      expect(before.candidates).toHaveLength(1);
      expect(before.candidates[0].status).toBe(CandidateEntity.INACTIVE_STATUS);
      expect(before.total).toBe(1);

      const notActive = await repository.search({
        page: 1,
        limit: 100,
        studentCode: code,
        status: 'ACTIVE',
      });
      expect(notActive.candidates).toEqual([]);
      expect(notActive.total).toBe(0);

      await repository.updateStatus(saved.id!, CandidateEntity.DEFAULT_STATUS);

      const visible = await repository.search({ page: 1, limit: 100, studentCode: code });
      expect(visible.candidates).toHaveLength(1);
      expect(visible.candidates[0].id).toBe(saved.id);
      expect(visible.candidates[0].status).toBe(CandidateEntity.DEFAULT_STATUS);
      expect(visible.total).toBe(1);
    });
  });

  describe('update', () => {
    it('R-01: updates all editable fields and returns the updated entity', async () => {
      const code = `UPD-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-UPD-${suffix}`));

      const updated = await repository.update(saved.id!, {
        firstName: 'Maria',
        lastName: 'Lopez',
        programCode: '2710',
        identificationNumber: `ID-UPD-2-${suffix}`,
      });

      expect(updated).not.toBeNull();
      expect(updated!.firstName).toBe('Maria');
      expect(updated!.lastName).toBe('Lopez');
      expect(updated!.programCode).toBe('2710');
      expect(updated!.identificationNumber).toBe(`ID-UPD-2-${suffix}`);

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.first_name).toBe('Maria');
      expect(row!.last_name).toBe('Lopez');
      expect(row!.program_code).toBe('2710');
      expect(row!.identification_number).toBe(`ID-UPD-2-${suffix}`);
    });

    it('R-02: partial update changes only the provided field', async () => {
      const code = `UPDP-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-UPDP-${suffix}`));

      const updated = await repository.update(saved.id!, { firstName: 'OnlyFirst' });

      expect(updated!.firstName).toBe('OnlyFirst');
      expect(updated!.lastName).toBe('Garcia');
      expect(updated!.programCode).toBe('1234');
      expect(updated!.identificationNumber).toBe(`ID-UPDP-${suffix}`);
    });

    it('R-03: returns null when the candidate does not exist', async () => {
      const updated = await repository.update(crypto.randomUUID(), { firstName: 'X' });

      expect(updated).toBeNull();
    });

    it('R-04: rejects a duplicate identificationNumber with CandidateDuplicateError', async () => {
      const codeA = `UPDDUP-A-${suffix}`;
      const codeB = `UPDDUP-B-${suffix}`;
      usedStudentCodes.push(codeA, codeB);
      const a = await repository.create(buildEntity(codeA, `ID-DUP-A-${suffix}`));
      await repository.create(buildEntity(codeB, `ID-DUP-B-${suffix}`));

      await expect(
        repository.update(a.id!, { identificationNumber: `ID-DUP-B-${suffix}` }),
      ).rejects.toBeInstanceOf(CandidateDuplicateError);

      const after = await prisma.candidate.findUnique({ where: { id: a.id! } });
      expect(after!.identification_number).toBe(`ID-DUP-A-${suffix}`);
    });

    it('R-05: sends only the provided fields to the Prisma client', async () => {
      const code = `UPDSPY-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-UPDSPY-${suffix}`));

      const updateSpy = jest.spyOn(prisma.candidate, 'update');

      await repository.update(saved.id!, { firstName: 'Spy' });

      const data = updateSpy.mock.calls[0][0].data as Record<string, unknown>;
      expect(data).toMatchObject({ first_name: 'Spy' });
      expect(data).not.toHaveProperty('id');
      expect(data).not.toHaveProperty('created_at');
      expect(data).not.toHaveProperty('student_code');
      expect(data).not.toHaveProperty('status');
      expect(data).not.toHaveProperty('last_name');
      expect(data).not.toHaveProperty('program_code');
      expect(data).not.toHaveProperty('identification_number');

      updateSpy.mockRestore();
    });

    it('R-06: updates a logically deleted (INACTIVE) candidate at the repository level', async () => {
      const code = `UPDIN-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-UPDIN-${suffix}`));
      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const updated = await repository.update(saved.id!, { firstName: 'Changed' });

      expect(updated).not.toBeNull();
      expect(updated!.firstName).toBe('Changed');
      expect(updated!.status).toBe(CandidateEntity.INACTIVE_STATUS);
    });
  });

  describe('companion fields', () => {
    it('INT-CP-01: persists the full companion set on create', async () => {
      const code = `CP-${suffix}`;
      usedStudentCodes.push(code);

      const saved = await repository.create(
        buildEntityWithCompanion(code, `ID-CP-${suffix}`, companionSet),
      );

      expect(saved.companionFirstName).toBe('Maria');
      expect(saved.companionLastName).toBe('Lopez');
      expect(saved.companionStudentCode).toBe('20209999');
      expect(saved.companionProgramCode).toBe('9999');
      expect(saved.companionIdentification).toBe('2000000000');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row).not.toBeNull();
      expect(row!.companion_first_name).toBe('Maria');
      expect(row!.companion_last_name).toBe('Lopez');
      expect(row!.companion_student_code).toBe('20209999');
      expect(row!.companion_program_code).toBe('9999');
      expect(row!.companion_identification).toBe('2000000000');
    });

    it('INT-CP-02: persists null companion columns when no companion is provided', async () => {
      const code = `CPNULL-${suffix}`;
      usedStudentCodes.push(code);

      const saved = await repository.create(buildEntity(code, `ID-CPNULL-${suffix}`));

      expect(saved.companionFirstName).toBeNull();
      expect(saved.companionIdentification).toBeNull();

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBeNull();
      expect(row!.companion_last_name).toBeNull();
      expect(row!.companion_student_code).toBeNull();
      expect(row!.companion_program_code).toBeNull();
      expect(row!.companion_identification).toBeNull();
    });

    it('INT-CP-03: create sends the companion columns to the Prisma client', async () => {
      const code = `CPSPY-${suffix}`;
      usedStudentCodes.push(code);

      const createSpy = jest.spyOn(prisma.candidate, 'create');

      await repository.create(buildEntityWithCompanion(code, `ID-CPSPY-${suffix}`, companionSet));

      const data = createSpy.mock.calls[0][0].data as Record<string, unknown>;
      expect(data).toMatchObject({
        companion_first_name: 'Maria',
        companion_last_name: 'Lopez',
        companion_student_code: '20209999',
        companion_program_code: '9999',
        companion_identification: '2000000000',
      });
      expect(data).not.toHaveProperty('id');
      expect(data).not.toHaveProperty('created_at');

      createSpy.mockRestore();
    });

    it('INT-CP-04: updates all five companion fields on the entity and the row', async () => {
      const code = `CPUPD-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-CPUPD-${suffix}`));

      const next = {
        companionFirstName: 'Ana',
        companionLastName: 'Rojas',
        companionStudentCode: '20208888',
        companionProgramCode: '0000',
        companionIdentification: '2000000111',
      };
      const updated = await repository.update(saved.id!, next);

      expect(updated!.companionFirstName).toBe('Ana');
      expect(updated!.companionLastName).toBe('Rojas');
      expect(updated!.companionStudentCode).toBe('20208888');
      expect(updated!.companionProgramCode).toBe('0000');
      expect(updated!.companionIdentification).toBe('2000000111');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBe('Ana');
      expect(row!.companion_last_name).toBe('Rojas');
      expect(row!.companion_student_code).toBe('20208888');
      expect(row!.companion_program_code).toBe('0000');
      expect(row!.companion_identification).toBe('2000000111');
    });

    it('INT-CP-05: partial companion update changes only that column', async () => {
      const code = `CPPAR-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(
        buildEntityWithCompanion(code, `ID-CPPAR-${suffix}`, companionSet),
      );

      const updated = await repository.update(saved.id!, { companionFirstName: 'NewName' });

      expect(updated!.companionFirstName).toBe('NewName');
      expect(updated!.companionLastName).toBe('Lopez');
      expect(updated!.companionStudentCode).toBe('20209999');
      expect(updated!.companionProgramCode).toBe('9999');
      expect(updated!.companionIdentification).toBe('2000000000');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBe('NewName');
      expect(row!.companion_last_name).toBe('Lopez');
      expect(row!.companion_student_code).toBe('20209999');
      expect(row!.companion_program_code).toBe('9999');
      expect(row!.companion_identification).toBe('2000000000');
      expect(row!.first_name).toBe('Juan');
      expect(row!.status).toBe('ACTIVE');
    });

    it('INT-CP-06: updates a companion field on a row with null companions', async () => {
      const code = `CPNULLUPD-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-CPNULLUPD-${suffix}`));

      const updated = await repository.update(saved.id!, { companionFirstName: 'Maria' });

      expect(updated!.companionFirstName).toBe('Maria');
      expect(updated!.companionLastName).toBeNull();
      expect(updated!.companionStudentCode).toBeNull();
      expect(updated!.companionProgramCode).toBeNull();
      expect(updated!.companionIdentification).toBeNull();

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBe('Maria');
      expect(row!.companion_last_name).toBeNull();
      expect(row!.companion_student_code).toBeNull();
      expect(row!.companion_program_code).toBeNull();
      expect(row!.companion_identification).toBeNull();
    });

    it('INT-CP-07: partial companion update sends only the provided companion column', async () => {
      const code = `CPSPYUPD-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-CPSPYUPD-${suffix}`));

      const updateSpy = jest.spyOn(prisma.candidate, 'update');

      await repository.update(saved.id!, { companionProgramCode: '9999' });

      const data = updateSpy.mock.calls[0][0].data as Record<string, unknown>;
      expect(data).toMatchObject({ companion_program_code: '9999' });
      expect(data).not.toHaveProperty('id');
      expect(data).not.toHaveProperty('created_at');
      expect(data).not.toHaveProperty('student_code');
      expect(data).not.toHaveProperty('status');
      expect(data).not.toHaveProperty('companion_first_name');
      expect(data).not.toHaveProperty('companion_last_name');
      expect(data).not.toHaveProperty('companion_student_code');
      expect(data).not.toHaveProperty('companion_identification');

      updateSpy.mockRestore();
    });

    it('INT-CP-08: search ignores companion fields and keeps existing filters', async () => {
      const code = `CPSRCH-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(
        buildEntityWithCompanion(code, `ID-CPSRCH-${suffix}`, companionSet),
      );

      const byCode = await repository.search({ page: 1, limit: 100, studentCode: code });
      expect(byCode.candidates).toHaveLength(1);
      expect(byCode.candidates[0].id).toBe(saved.id);
      expect(byCode.candidates[0].companionFirstName).toBe('Maria');
    });

    it('INT-CP-09: create with explicit null companion values persists a NULL row', async () => {
      const code = `CPNULLEX-${suffix}`;
      usedStudentCodes.push(code);

      const saved = await repository.create(
        CandidateEntity.create({
          firstName: 'Juan',
          lastName: 'Garcia',
          studentCode: code,
          programCode: '1234',
          identificationNumber: `ID-CPNULLEX-${suffix}`,
          companionFirstName: null,
          companionLastName: null,
          companionStudentCode: null,
          companionProgramCode: null,
          companionIdentification: null,
        }),
      );

      expect(saved.companionFirstName).toBeNull();
      expect(saved.companionIdentification).toBeNull();

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBeNull();
      expect(row!.companion_last_name).toBeNull();
      expect(row!.companion_student_code).toBeNull();
      expect(row!.companion_program_code).toBeNull();
      expect(row!.companion_identification).toBeNull();
    });

    it('INT-CP-10: updating with a null companion value leaves the row unchanged', async () => {
      const code = `CPNULLUP2-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(
        buildEntityWithCompanion(code, `ID-CPNULLUP2-${suffix}`, companionSet),
      );

      const updated = await repository.update(saved.id!, { companionFirstName: null });

      expect(updated!.companionFirstName).toBe('Maria');
      expect(updated!.companionLastName).toBe('Lopez');
      expect(updated!.companionStudentCode).toBe('20209999');
      expect(updated!.companionProgramCode).toBe('9999');
      expect(updated!.companionIdentification).toBe('2000000000');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.companion_first_name).toBe('Maria');
      expect(row!.companion_last_name).toBe('Lopez');
      expect(row!.companion_student_code).toBe('20209999');
      expect(row!.companion_program_code).toBe('9999');
      expect(row!.companion_identification).toBe('2000000000');
    });

    it('INT-CP-11: an all-null update payload performs no database write', async () => {
      const code = `CPNULNO-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(
        buildEntityWithCompanion(code, `ID-CPNULNO-${suffix}`, companionSet),
      );

      const updateSpy = jest.spyOn(prisma.candidate, 'update');

      const updated = await repository.update(saved.id!, {
        firstName: null,
        companionFirstName: null,
        companionLastName: null,
        companionStudentCode: null,
        companionProgramCode: null,
        companionIdentification: null,
      });

      expect(updateSpy).not.toHaveBeenCalled();
      expect(updated!.firstName).toBe('Juan');
      expect(updated!.companionFirstName).toBe('Maria');

      updateSpy.mockRestore();
    });

    it('INT-CP-12: updating a base field with null leaves the NOT NULL column untouched', async () => {
      const code = `CPBASEN-${suffix}`;
      usedStudentCodes.push(code);
      const saved = await repository.create(buildEntity(code, `ID-CPBASEN-${suffix}`));

      const updated = await repository.update(saved.id!, { firstName: null });

      expect(updated!.firstName).toBe('Juan');

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.first_name).toBe('Juan');
      expect(row!.last_name).toBe('Garcia');
    });
  });

  describe('search', () => {
    const searchCodes: string[] = [];
    // ACTIVE subset of searchCodes, used only as a lower bound for total in the
    // unfiltered cases (INACTIVE rows are also returned by default now, so this is
    // not the full result set).
    const activeSearchCodes: string[] = [];
    let candidateA: CandidateEntity;
    let candidateB: CandidateEntity;
    let candidateC: CandidateEntity;
    let candidateD: CandidateEntity;

    // Pagination seeds with explicit staggered created_at (deterministic order:
    // pgSeeds[2] newest, pgSeeds[0] oldest).
    const pgSeeds: Array<{ studentCode: string }> = [];
    // INACTIVE seed used by the status cases.
    let inactiveRow: { id: string; studentCode: string };
    // 2 ACTIVE + 1 INACTIVE rows sharing the same prefix (status + pagination).
    const comboSeeds: Array<{ studentCode: string }> = [];

    // search helper: page/limit are required by the contract, so they default to
    // generous values here to keep existing assertions scoped to the suite's own
    // rows (the pagination slices are exercised by the dedicated page/limit cases).
    const search = (
      params: Omit<CandidateSearchParams, 'page' | 'limit'> = {},
      page = 1,
      limit = 100,
    ) => repository.search({ ...params, page, limit });

    async function seedSearchCandidate(data: {
      firstName: string;
      lastName: string;
      programCode: string;
      studentCode: string;
      identificationNumber: string;
    }): Promise<CandidateEntity> {
      const saved = await repository.create(
        CandidateEntity.create({
          firstName: data.firstName,
          lastName: data.lastName,
          programCode: data.programCode,
          studentCode: data.studentCode,
          identificationNumber: data.identificationNumber,
        }),
      );
      searchCodes.push(saved.studentCode);
      activeSearchCodes.push(saved.studentCode);
      return saved;
    }

    beforeAll(async () => {
      // Assertions below are scoped to this suite's own seeded rows via
      // searchCodes, so they stay deterministic even when other integration
      // suites seed candidates concurrently. Do NOT wipe the global candidates
      // table here: the tests run in parallel over a shared database and such a
      // wipe can delete rows another suite depends on.
      candidateA = await seedSearchCandidate({
        firstName: 'Juan',
        lastName: 'Garcia',
        programCode: '1234',
        studentCode: `SRCH-A-${suffix}`,
        identificationNumber: `ID-A-${suffix}`,
      });
      candidateB = await seedSearchCandidate({
        firstName: 'Maria',
        lastName: 'Rodriguez',
        programCode: '2710',
        studentCode: `SRCH-B-${suffix}`,
        identificationNumber: `ID-B-${suffix}`,
      });
      candidateC = await seedSearchCandidate({
        firstName: 'Juan',
        lastName: 'Perez',
        programCode: '1234',
        studentCode: `SRCH-C-${suffix}`,
        identificationNumber: `ID-C-${suffix}`,
      });
      candidateD = await seedSearchCandidate({
        firstName: 'Ana',
        lastName: 'Lopez',
        programCode: '9999',
        studentCode: `SRCH-D-${suffix}`,
        identificationNumber: `ID-D-${suffix}`,
      });

      // Pagination seeds (ACTIVE) with explicit staggered created_at.
      const now = Date.now();
      const pgRows = [
        { tag: 'A', createdAt: new Date(now - 3 * 60_000) },
        { tag: 'B', createdAt: new Date(now - 2 * 60_000) },
        { tag: 'C', createdAt: new Date(now - 1 * 60_000) },
      ];
      for (const { tag, createdAt } of pgRows) {
        const row = await prisma.candidate.create({
          data: {
            first_name: `PG-${suffix}-${tag}`,
            last_name: `Row${tag}`,
            student_code: `PG-${suffix}-${tag}`,
            program_code: '7777',
            identification_number: `IDPG-${suffix}-${tag}`,
            status: 'ACTIVE',
            created_at: createdAt,
          },
        });
        searchCodes.push(row.student_code);
        pgSeeds.push({ studentCode: row.student_code });
        activeSearchCodes.push(row.student_code);
      }

      // INACTIVE seed (lastName 'Row') used by the status cases.
      const inactive = await prisma.candidate.create({
        data: {
          first_name: `INAC-${suffix}`,
          last_name: 'Row',
          student_code: `SRCH-IN-${suffix}`,
          program_code: '1234',
          identification_number: `ID-IN-${suffix}`,
          status: 'INACTIVE',
        },
      });
      searchCodes.push(inactive.student_code);
      inactiveRow = { id: inactive.id, studentCode: inactive.student_code };

      // 2 ACTIVE + 1 INACTIVE rows sharing the same prefix (I10).
      for (const tag of ['1', '2', '3']) {
        const row = await prisma.candidate.create({
          data: {
            first_name: `C10-${suffix}-${tag}`,
            last_name: `Combo${tag}`,
            student_code: `C10-${suffix}-${tag}`,
            program_code: '8888',
            identification_number: `IDC10-${suffix}-${tag}`,
            status: tag === '3' ? 'INACTIVE' : 'ACTIVE',
          },
        });
        searchCodes.push(row.student_code);
        comboSeeds.push({ studentCode: row.student_code });
        if (tag !== '3') {
          activeSearchCodes.push(row.student_code);
        }
      }
    });

    afterAll(async () => {
      if (searchCodes.length > 0) {
        await prisma.candidate.deleteMany({ where: { student_code: { in: searchCodes } } });
      }
    });

    it('I1: returns all owned candidates with the correct total when no filters are provided', async () => {
      const result = await search({});

      const own = result.candidates.filter((row) => searchCodes.includes(row.studentCode));
      expect(own.map((row) => row.studentCode)).toEqual(
        expect.arrayContaining([
          candidateA.studentCode,
          candidateB.studentCode,
          candidateC.studentCode,
          candidateD.studentCode,
        ]),
      );
      expect(result.total).toBeGreaterThanOrEqual(activeSearchCodes.length);

      const times = own.map((row) => row.createdAt!.getTime());
      for (let i = 1; i < times.length; i++) {
        expect(times[i]).toBeLessThanOrEqual(times[i - 1]);
      }
    });

    it('filters firstName with a case-insensitive partial match', async () => {
      const byLower = await search({ firstName: 'jua' });
      expect(
        byLower.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());

      const byUpper = await search({ firstName: 'JUAN' });
      expect(
        byUpper.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());
    });

    it('filters lastName with a case-insensitive partial match', async () => {
      const rows = await search({ lastName: 'rodri' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode),
      ).toEqual([candidateB.studentCode]);
    });

    it('INT-170-01: program code full match still works through contains', async () => {
      const exact = await search({ programCode: '1234' });
      expect(
        exact.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode, inactiveRow.studentCode].sort());
    });

    it('INT-170-02: program code prefix partial match (not exact equality)', async () => {
      const partial = await search({ programCode: '123' });
      expect(
        partial.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode, inactiveRow.studentCode].sort());
      expect(partial.total).toBeGreaterThanOrEqual(3);
    });

    it('INT-170-03: program code middle-substring partial match', async () => {
      const rows = await search({ programCode: '71' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode),
      ).toEqual([candidateB.studentCode]);
    });

    it('INT-170-04: program code tail partial match', async () => {
      const rows = await search({ programCode: '999' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode),
      ).toEqual([candidateD.studentCode]);
    });

    it('INT-170-05: student code full match still works through contains', async () => {
      const rows = await search({ studentCode: candidateB.studentCode });
      expect(rows.candidates.map((row) => row.studentCode)).toEqual([candidateB.studentCode]);
    });

    it('INT-170-06: student code prefix partial match (not exact equality)', async () => {
      const rows = await search({ studentCode: 'SRCH-B-' });
      expect(rows.candidates.map((row) => row.studentCode)).toEqual([candidateB.studentCode]);
    });

    it('INT-170-07: student code middle-substring partial match (not exact equality)', async () => {
      const rows = await search({ studentCode: '-C-' });
      expect(rows.candidates.map((row) => row.studentCode)).toEqual([candidateC.studentCode]);
    });

    it('INT-170-08: partial code filters combine with another filter using AND', async () => {
      const byNameAndPartialPlan = await search({ firstName: 'Juan', programCode: '12' });
      expect(
        byNameAndPartialPlan.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());

      const allThree = await search({
        firstName: 'Juan',
        programCode: '1234',
        studentCode: candidateA.studentCode,
      });
      expect(allThree.candidates.map((row) => row.studentCode)).toEqual([candidateA.studentCode]);
    });

    it('INT-170-09: pagination and total reflect the partial filtered set', async () => {
      const page1 = await search({ programCode: '123' }, 1, 1);
      expect(page1.candidates).toHaveLength(1);
      expect(page1.total).toBeGreaterThanOrEqual(3);

      const page2 = await search({ programCode: '123' }, 2, 1);
      expect(page2.candidates).toHaveLength(1);
      // `total` reflects the whole filtered set (>= the 3 owned rows matching
      // '123'), never the page slice. Asserted as a stable lower bound instead of
      // a strict cross-query equality: the `contains '123'` filter also matches
      // rows seeded concurrently by other suites over the shared database, so the
      // absolute total is not stable between two reads.
      expect(page2.total).toBeGreaterThanOrEqual(3);
    });

    it('INT-170-10: partial student filter preserves INACTIVE inclusion', async () => {
      const rows = await search({ studentCode: 'SRCH-IN-' });
      expect(rows.candidates.map((row) => row.studentCode)).toEqual([inactiveRow.studentCode]);
      expect(rows.candidates[0].status).toBe(CandidateEntity.INACTIVE_STATUS);
      expect(rows.total).toBe(1);
    });

    it('filters identificationNumber with an exact match', async () => {
      const rows = await search({ identificationNumber: candidateD.identificationNumber });
      expect(rows.candidates.map((row) => row.studentCode)).toEqual([candidateD.studentCode]);
    });

    it('combines multiple filters with AND semantics', async () => {
      const byNameAndPlan = await search({ firstName: 'Juan', programCode: '1234' });
      expect(
        byNameAndPlan.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());

      const allThree = await search({
        firstName: 'Juan',
        programCode: '1234',
        studentCode: candidateA.studentCode,
      });
      expect(allThree.candidates.map((row) => row.studentCode)).toEqual([candidateA.studentCode]);
    });

    it('ignores empty and whitespace-only filter values', async () => {
      const result = await search({ firstName: '   ', studentCode: '' });

      const own = result.candidates
        .filter((row) => searchCodes.includes(row.studentCode))
        .map((row) => row.studentCode)
        .sort();

      // Every owned row, including the INACTIVE one (returned by default now).
      const expected = [
        candidateA.studentCode,
        candidateB.studentCode,
        candidateC.studentCode,
        candidateD.studentCode,
        inactiveRow.studentCode,
        ...pgSeeds.map((s) => s.studentCode),
        ...comboSeeds.map((s) => s.studentCode),
      ].sort();
      expect(own).toEqual(expected);
    });

    it('trims filter values before matching', async () => {
      const rows = await search({ programCode: ' 1234 ', firstName: ' Juan ' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());
    });

    it('I19: returns an empty page when no candidate matches', async () => {
      const rows = await search({ identificationNumber: 'NOPE' });
      expect(rows.candidates).toEqual([]);
      expect(rows.total).toBe(0);
    });

    it('I18: does not create, update, or delete rows', async () => {
      const before = await prisma.candidate.count({
        where: { student_code: { in: usedStudentCodes } },
      });

      await search({});
      await search({ firstName: 'x' });

      const after = await prisma.candidate.count({
        where: { student_code: { in: usedStudentCodes } },
      });
      expect(after).toBe(before);
    });

    it('I6: returns INACTIVE candidates by default', async () => {
      const byCode = await search({ studentCode: inactiveRow.studentCode });
      expect(byCode.candidates.map((row) => row.studentCode)).toEqual([inactiveRow.studentCode]);
      expect(byCode.candidates[0].status).toBe(CandidateEntity.INACTIVE_STATUS);
      expect(byCode.total).toBe(1);

      const all = await search({});
      expect(all.candidates.map((row) => row.studentCode)).toContain(inactiveRow.studentCode);
    });

    it('I2: pages through results with a stable slice and consistent total', async () => {
      const page1 = await search({ name: `PG-${suffix}` }, 1, 1);
      expect(page1.candidates.map((row) => row.studentCode)).toEqual([pgSeeds[2].studentCode]);
      expect(page1.total).toBe(3);

      const page2 = await search({ name: `PG-${suffix}` }, 2, 1);
      expect(page2.candidates.map((row) => row.studentCode)).toEqual([pgSeeds[1].studentCode]);
      expect(page2.total).toBe(3);

      const page3 = await search({ name: `PG-${suffix}` }, 3, 1);
      expect(page3.candidates.map((row) => row.studentCode)).toEqual([pgSeeds[0].studentCode]);
      expect(page3.total).toBe(3);
    });

    it('I3: total reflects the whole filtered set, not the paginated slice', async () => {
      const page1 = await search({ name: `PG-${suffix}` }, 1, 1);
      expect(page1.candidates).toHaveLength(1);
      expect(page1.total).toBe(3);

      const withoutFilter = await search({});
      expect(withoutFilter.total).toBeGreaterThanOrEqual(activeSearchCodes.length);
    });

    it('I4: an out-of-range page returns an empty slice but keeps the real total', async () => {
      const result = await search({ name: `PG-${suffix}` }, 999, 1);
      expect(result.candidates).toEqual([]);
      expect(result.total).toBe(3);
    });

    it('I5: a limit larger than the total returns everything in one page', async () => {
      const result = await search({ name: `PG-${suffix}` }, 1, 100);
      expect(result.candidates).toHaveLength(3);
      expect(result.candidates.length).toBe(result.total);
    });

    it('I7: status=ACTIVE returns only ACTIVE candidates', async () => {
      const result = await search({ studentCode: inactiveRow.studentCode, status: 'ACTIVE' });
      expect(result.candidates).toEqual([]);
      expect(result.total).toBe(0);
    });

    it('I8: status=INACTIVE returns only INACTIVE candidates and counts them in total', async () => {
      const result = await search({ studentCode: inactiveRow.studentCode, status: 'INACTIVE' });
      expect(result.candidates).toHaveLength(1);
      expect(result.candidates[0].status).toBe(CandidateEntity.INACTIVE_STATUS);
      expect(result.total).toBe(1);
    });

    it('I9: status combined with another filter respects AND', async () => {
      const byName = await search({ name: `INAC-${suffix}`, status: 'INACTIVE' });
      expect(byName.candidates.map((row) => row.studentCode)).toEqual([inactiveRow.studentCode]);
      expect(byName.total).toBe(1);

      const wrongStatus = await search({ name: `INAC-${suffix}`, status: 'ACTIVE' });
      expect(wrongStatus.candidates).toEqual([]);
      expect(wrongStatus.total).toBe(0);
    });

    it('I10: status combined with pagination keeps total consistent', async () => {
      const all = await search({ name: `C10-${suffix}` });
      expect(all.total).toBe(3);

      const activePage1 = await search({ name: `C10-${suffix}`, status: 'ACTIVE' }, 1, 1);
      expect(activePage1.candidates).toHaveLength(1);
      expect(activePage1.total).toBe(2);

      const activePage2 = await search({ name: `C10-${suffix}`, status: 'ACTIVE' }, 2, 1);
      expect(activePage2.candidates).toHaveLength(1);
      expect(activePage2.total).toBe(2);

      const inactivePage = await search({ name: `C10-${suffix}`, status: 'INACTIVE' }, 1, 2);
      expect(inactivePage.candidates).toHaveLength(1);
      expect(inactivePage.total).toBe(1);
    });

    it('I11: the name filter matches a partial first name', async () => {
      const rows = await search({ name: 'jua' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());
    });

    it('I12: the name filter matches a partial last name', async () => {
      const rows = await search({ name: 'rodri' });
      expect(
        rows.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode),
      ).toEqual([candidateB.studentCode]);
    });

    it('I13: the name filter is case-insensitive and partial', async () => {
      const byUpper = await search({ name: 'JUAN' });
      expect(
        byUpper.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode)
          .sort(),
      ).toEqual([candidateA.studentCode, candidateC.studentCode].sort());

      const byPartial = await search({ name: 'per' });
      expect(
        byPartial.candidates
          .filter((row) => searchCodes.includes(row.studentCode))
          .map((row) => row.studentCode),
      ).toEqual([candidateC.studentCode]);
    });

    it('I14: the name filter combines with other filters via AND and pagination', async () => {
      const page1 = await search({ name: `PG-${suffix}`, programCode: '7777' }, 1, 1);
      expect(page1.candidates).toHaveLength(1);
      expect(page1.candidates[0].studentCode).toBe(pgSeeds[2].studentCode);
      expect(page1.total).toBe(3);
    });

    it('I20: total is consistent with the same where used for the page', async () => {
      const byName = await search({ name: `PG-${suffix}` }, 1, 1);
      const count = await prisma.candidate.count({
        where: { first_name: { contains: `PG-${suffix}`, mode: 'insensitive' } },
      });
      expect(byName.total).toBe(count);

      const byNameInactive = await search({ name: `INAC-${suffix}`, status: 'INACTIVE' });
      const countInactive = await prisma.candidate.count({
        where: {
          first_name: { contains: `INAC-${suffix}`, mode: 'insensitive' },
          status: 'INACTIVE',
          deleted_at: null,
        },
      });
      expect(byNameInactive.total).toBe(countInactive);
      expect(byNameInactive.total).toBe(1);
    });
  });

  describe('softDelete', () => {
    async function seed(code: string, idNumber: string): Promise<CandidateEntity> {
      usedStudentCodes.push(code);
      return repository.create(buildEntity(code, idNumber));
    }

    it('SDC-1: softDelete(id) sets deleted_at and returns the entity with deletedAt', async () => {
      const code = `SD-${suffix}`;
      const saved = await seed(code, `ID-SD-${suffix}`);

      const deleted = await repository.softDelete(saved.id!);

      expect(deleted).not.toBeNull();
      expect(deleted!.id).toBe(saved.id);
      expect(deleted!.deletedAt).toBeInstanceOf(Date);

      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row).not.toBeNull();
      expect(row!.deleted_at).toBeInstanceOf(Date);
    });

    it('SDC-2: findById excludes a logically deleted candidate', async () => {
      const code = `SDFIND-${suffix}`;
      const saved = await seed(code, `ID-SDFIND-${suffix}`);

      await repository.softDelete(saved.id!);

      expect(await repository.findById(saved.id!)).toBeNull();
    });

    it('SDC-3: findById still returns an INACTIVE candidate that is not deleted', async () => {
      const code = `SDIN-${suffix}`;
      const saved = await seed(code, `ID-SDIN-${suffix}`);
      await repository.updateStatus(saved.id!, CandidateEntity.INACTIVE_STATUS);

      const found = await repository.findById(saved.id!);

      expect(found).not.toBeNull();
      expect(found!.status).toBe(CandidateEntity.INACTIVE_STATUS);
      expect(found!.deletedAt).toBeNull();
    });

    it('SDC-4: search excludes deleted rows and keeps total consistent', async () => {
      const code = `SDSRCH-${suffix}`;
      const saved = await seed(code, `ID-SDSRCH-${suffix}`);
      await repository.softDelete(saved.id!);

      const result = await repository.search({ page: 1, limit: 100, studentCode: code });
      expect(result.candidates).toEqual([]);
      expect(result.total).toBe(0);

      const count = await prisma.candidate.count({ where: { student_code: code } });
      expect(count).toBe(1);
    });

    it('SDC-5: search still excludes deleted rows regardless of status', async () => {
      const deletedCode = `SDINC-DEL-${suffix}`;
      const deleted = await seed(deletedCode, `ID-SDINC-DEL-${suffix}`);
      await repository.updateStatus(deleted.id!, CandidateEntity.INACTIVE_STATUS);
      await repository.softDelete(deleted.id!);

      const byDefault = await repository.search({
        page: 1,
        limit: 100,
        studentCode: deletedCode,
      });
      expect(byDefault.candidates).toEqual([]);
      expect(byDefault.total).toBe(0);

      const deletedResult = await repository.search({
        page: 1,
        limit: 100,
        studentCode: deletedCode,
        status: 'INACTIVE',
      });
      expect(deletedResult.candidates).toEqual([]);
      expect(deletedResult.total).toBe(0);

      const inactiveCode = `SDINC-IN-${suffix}`;
      const inactive = await seed(inactiveCode, `ID-SDINC-IN-${suffix}`);
      await repository.updateStatus(inactive.id!, CandidateEntity.INACTIVE_STATUS);

      const inactiveResult = await repository.search({
        page: 1,
        limit: 100,
        studentCode: inactiveCode,
        status: 'INACTIVE',
      });
      expect(inactiveResult.candidates).toHaveLength(1);
      expect(inactiveResult.total).toBe(1);
    });

    it('SDC-6: updateStatus on a deleted row does not clear deleted_at', async () => {
      const code = `SDSTAT-${suffix}`;
      const saved = await seed(code, `ID-SDSTAT-${suffix}`);
      await repository.softDelete(saved.id!);

      await repository.updateStatus(saved.id!, CandidateEntity.DEFAULT_STATUS);

      expect(await repository.findById(saved.id!)).toBeNull();
      const row = await prisma.candidate.findUnique({ where: { id: saved.id! } });
      expect(row!.deleted_at).toBeInstanceOf(Date);
      expect(row!.status).toBe(CandidateEntity.DEFAULT_STATUS);
    });

    it('SDC-7: softDelete on a missing id returns null (P2025)', async () => {
      const deleted = await repository.softDelete(crypto.randomUUID());

      expect(deleted).toBeNull();
    });

    it('SDC-8: softDelete never physically deletes the row', async () => {
      const code = `SDKEEP-${suffix}`;
      const saved = await seed(code, `ID-SDKEEP-${suffix}`);

      await repository.softDelete(saved.id!);

      const rows = await prisma.candidate.findMany({ where: { student_code: code } });
      expect(rows).toHaveLength(1);
      expect(rows[0].first_name).toBe('Juan');
      expect(rows[0].last_name).toBe('Garcia');
      expect(rows[0].identification_number).toBe(`ID-SDKEEP-${suffix}`);
      expect(rows[0].status).toBe(CandidateEntity.DEFAULT_STATUS);
    });
  });

  it('search never returns the reserved blank-vote candidate but findById does', async () => {
    const result = await repository.search({ page: 1, limit: 10, studentCode: '__BLANK_VOTE__' });

    expect(result).toEqual({ candidates: [], total: 0 });
    expect((await repository.findById(BLANK_VOTE_CANDIDATE_ID))!.esVotoEnBlanco).toBe(true);
  });
});
