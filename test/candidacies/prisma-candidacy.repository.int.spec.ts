import { BLANK_VOTE_CANDIDATE_ID } from '../../src/shared/constants/blank-vote.constants';
import { PrismaService } from '../../src/shared/database/prisma.service';
import { CandidacyEntity } from '../../src/modules/candidacies/domain/entities/candidacy.entity';
import { CandidacyDuplicateError } from '../../src/modules/candidacies/domain/errors/candidacy-duplicate.error';
import { PrismaCandidacyRepository } from '../../src/modules/candidacies/infrastructure/repositories/prisma-candidacy.repository';
import { nextTestElectionCode } from '../elections/election-code.utils';

describe('PrismaCandidacyRepository integration', () => {
  let prisma: PrismaService;
  let repository: PrismaCandidacyRepository;

  const suffix = Date.now();
  const createdElectionIds: string[] = [];
  const createdCandidateIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaCandidacyRepository(prisma);
  });

  afterEach(async () => {
    await prisma.candiday.deleteMany({
      where: { election_id: { in: createdElectionIds } },
    });
  });

  afterAll(async () => {
    await prisma.candiday.deleteMany({
      where: { election_id: { in: createdElectionIds } },
    });
    await prisma.candidate.deleteMany({ where: { id: { in: createdCandidateIds } } });
    await prisma.election.deleteMany({ where: { id: { in: createdElectionIds } } });
    await prisma.$disconnect();
  });

  async function seedElection(name?: string): Promise<string> {
    const row = await prisma.election.create({
      data: {
        electionCode: await nextTestElectionCode(prisma),
        name: name ?? `INT-CAND-${suffix}-${Math.random()}`,
        description: 'Integration test election.',
        start_date: new Date(Date.UTC(2026, 9, 1)),
        start_time: new Date(Date.UTC(1970, 0, 1, 8, 0, 0)),
        end_date: new Date(Date.UTC(2026, 9, 1)),
        end_time: new Date(Date.UTC(1970, 0, 1, 18, 0, 0)),
        current_status: 'PENDING',
        blank_vote_enabled: false,
      },
    });
    createdElectionIds.push(row.id);
    return row.id;
  }

  async function seedCandidate(
    overrides: { firstName?: string; lastName?: string; status?: string } = {},
  ): Promise<string> {
    const row = await prisma.candidate.create({
      data: {
        first_name: overrides.firstName ?? 'INT',
        last_name: overrides.lastName ?? 'Candidate',
        student_code: `SC-${suffix}-${Math.random()}`,
        program_code: '1234',
        identification_number: `ID-${suffix}-${Math.random()}`,
        status: overrides.status ?? 'ACTIVE',
      },
    });
    createdCandidateIds.push(row.id);
    return row.id;
  }

  async function seedCandidacy(electionId: string, candidateId: string, positionNumber: number) {
    return repository.create(buildEntity(electionId, candidateId, positionNumber));
  }

  function buildEntity(
    electionId: string,
    candidateId: string,
    positionNumber: number,
  ): CandidacyEntity {
    return CandidacyEntity.create({ electionId, candidateId, positionNumber });
  }

  it('I-01: persists a candidacy and returns a Prisma-generated id and createdAt', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const entity = buildEntity(electionId, candidateId, 1);

    const saved = await repository.create(entity);

    expect(saved.id).toBeTruthy();
    expect(saved.id).not.toBeNull();
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.electionId).toBe(electionId);
    expect(saved.candidateId).toBe(candidateId);
    expect(saved.positionNumber).toBe(1);
    expect(saved.imageUrl).toBeNull();

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row).not.toBeNull();
    expect(row!.position_number).toBe(1);
    expect(row!.image_url).toBeNull();
  });

  it('I-02: rejects a duplicate (candidate_id, election_id) pair with CandidacyDuplicateError', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    await repository.create(buildEntity(electionId, candidateId, 1));

    await expect(repository.create(buildEntity(electionId, candidateId, 2))).rejects.toBeInstanceOf(
      CandidacyDuplicateError,
    );

    const rows = await prisma.candiday.findMany({ where: { election_id: electionId } });
    expect(rows).toHaveLength(1);
  });

  it('I-03: rejects a duplicate (position_number, election_id) pair with CandidacyDuplicateError', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    await repository.create(buildEntity(electionId, candidateA, 3));

    await expect(repository.create(buildEntity(electionId, candidateB, 3))).rejects.toBeInstanceOf(
      CandidacyDuplicateError,
    );

    const rows = await prisma.candiday.findMany({ where: { election_id: electionId } });
    expect(rows).toHaveLength(1);
  });

  it('I-04: findUsedPositions returns an empty list for an election with no candidacies', async () => {
    const electionId = await seedElection();

    const used = await repository.findUsedPositions(electionId);

    expect(used).toEqual([]);
  });

  it('I-05: findUsedPositions returns the used position_numbers ascending', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    await repository.create(buildEntity(electionId, candidateA, 1));
    await repository.create(buildEntity(electionId, candidateB, 3));

    const used = await repository.findUsedPositions(electionId);

    expect(used).toEqual([1, 3]);
  });

  it('I-06: findUsedPositions is scoped per election', async () => {
    const electionA = await seedElection();
    const electionB = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    await repository.create(buildEntity(electionA, candidateA, 5));
    await repository.create(buildEntity(electionB, candidateB, 8));
    await repository.create(buildEntity(electionB, candidateA, 1));

    expect(await repository.findUsedPositions(electionA)).toEqual([5]);
    expect(await repository.findUsedPositions(electionB)).toEqual([1, 8]);
  });

  it('I-07: returns candidacies ordered by position_number ascending', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    const candidateB = await seedCandidate({ firstName: 'Luis', lastName: 'Mora' });
    const candidateC = await seedCandidate({ firstName: 'Ursula', lastName: 'Ibarra' });
    await seedCandidacy(electionId, candidateA, 3);
    await seedCandidacy(electionId, candidateB, 1);
    await seedCandidacy(electionId, candidateC, 2);

    const result = await repository.findByElection(electionId);

    expect(result.map((row) => row.positionNumber)).toEqual([1, 2, 3]);
  });

  it('I-08: returns only the candidacies of the requested election', async () => {
    const electionA = await seedElection();
    const electionB = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    await seedCandidacy(electionA, candidateA, 1);
    await seedCandidacy(electionB, candidateB, 1);

    const result = await repository.findByElection(electionA);

    expect(result).toHaveLength(1);
    expect(result[0].electionId).toBe(electionA);
    expect(result[0].candidateId).toBe(candidateA);
  });

  it('I-09: exposes the candidate identity fields required by the query', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    await seedCandidacy(electionId, candidateId, 1);

    const result = await repository.findByElection(electionId);

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateId);
    expect(result[0].candidateFirstName).toBe('Ana');
    expect(result[0].candidateLastName).toBe('Lopez');
  });

  it('I-10: filters by a partial match on the candidate first name', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate({ firstName: 'Juan', lastName: 'Garcia' });
    const candidateB = await seedCandidate({ firstName: 'Maria', lastName: 'Garcia' });
    await seedCandidacy(electionId, candidateA, 1);
    await seedCandidacy(electionId, candidateB, 2);

    const result = await repository.findByElection(electionId, { candidateName: 'ju' });

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateA);
  });

  it('I-11: filters by a partial match on the candidate last name', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate({ firstName: 'Juan', lastName: 'Garcia' });
    const candidateB = await seedCandidate({ firstName: 'Juan', lastName: 'Perez' });
    await seedCandidacy(electionId, candidateA, 1);
    await seedCandidacy(electionId, candidateB, 2);

    const result = await repository.findByElection(electionId, { candidateName: 'per' });

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateB);
  });

  it('I-12: the candidateName filter is case-insensitive', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    await seedCandidacy(electionId, candidateId, 1);

    const result = await repository.findByElection(electionId, { candidateName: 'ANA' });

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateId);
  });

  it('I-13: trims the candidateName filter before matching', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    await seedCandidacy(electionId, candidateId, 1);

    const result = await repository.findByElection(electionId, { candidateName: '  lopez  ' });

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateId);
  });

  it('I-14: ignores an empty or whitespace-only candidateName and returns every candidacy', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    const candidateB = await seedCandidate({ firstName: 'Luis', lastName: 'Mora' });
    await seedCandidacy(electionId, candidateA, 1);
    await seedCandidacy(electionId, candidateB, 2);

    for (const candidateName of ['', '   ']) {
      const result = await repository.findByElection(electionId, { candidateName });
      expect(result).toHaveLength(2);
    }
  });

  it('I-15: the candidateName filter never returns INACTIVE candidates', async () => {
    const electionId = await seedElection();
    const active = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    const inactive = await seedCandidate({
      firstName: 'Ana',
      lastName: 'Ibarra',
      status: 'INACTIVE',
    });
    await seedCandidacy(electionId, active, 1);
    await seedCandidacy(electionId, inactive, 2);

    const result = await repository.findByElection(electionId, { candidateName: 'ana' });

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(active);
  });

  it('I-16: excludes INACTIVE candidates even without a candidateName filter', async () => {
    const electionId = await seedElection();
    const active = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    const inactive = await seedCandidate({
      firstName: 'Luis',
      lastName: 'Mora',
      status: 'INACTIVE',
    });
    await seedCandidacy(electionId, active, 1);
    await seedCandidacy(electionId, inactive, 2);

    const result = await repository.findByElection(electionId);

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(active);
  });

  it('I-17: returns rows with exactly the CandidacyWithCandidate projection shape', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
    await seedCandidacy(electionId, candidateId, 1);

    const result = await repository.findByElection(electionId);

    expect(result).toHaveLength(1);
    expect(Object.keys(result[0]).sort()).toEqual([
      'candidateFirstName',
      'candidateId',
      'candidateLastName',
      'createdAt',
      'electionId',
      'id',
      'imageUrl',
      'positionNumber',
    ]);
    expect(result[0].createdAt).toBeInstanceOf(Date);
    expect(result[0].imageUrl).toBeNull();
  });

  it('I-18: returns an empty list for an election with no candidacies', async () => {
    const electionId = await seedElection();

    const result = await repository.findByElection(electionId);

    expect(result).toEqual([]);
  });

  it('I-19: findById returns the fully-mapped entity for an existing row', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(buildEntity(electionId, candidateId, 1));

    const entity = await repository.findById(saved.id as string);

    expect(entity).not.toBeNull();
    expect(entity!.id).toBe(saved.id);
    expect(entity!.electionId).toBe(electionId);
    expect(entity!.candidateId).toBe(candidateId);
    expect(entity!.positionNumber).toBe(1);
    expect(entity!.imageUrl).toBeNull();
    expect(entity!.createdAt).toBeInstanceOf(Date);
  });

  it('I-20: findById returns null for an unknown id', async () => {
    const entity = await repository.findById('00000000-0000-0000-0000-000000000000');

    expect(entity).toBeNull();
  });

  it('I-21: update persists a new positionNumber', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(buildEntity(electionId, candidateId, 1));

    const updated = await repository.update(saved.id as string, { positionNumber: 5 });

    expect(updated).not.toBeNull();
    expect(updated!.positionNumber).toBe(5);

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row!.position_number).toBe(5);
    expect(row!.image_url).toBeNull();
  });

  it('I-22: update sets the imageUrl', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(buildEntity(electionId, candidateId, 1));

    const updated = await repository.update(saved.id as string, {
      imageUrl: 'https://example.com/photo.png',
    });

    expect(updated!.imageUrl).toBe('https://example.com/photo.png');

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row!.image_url).toBe('https://example.com/photo.png');
    expect(row!.position_number).toBe(1);
  });

  it('I-23: update clears the imageUrl with null', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(
      CandidacyEntity.create({
        electionId,
        candidateId,
        positionNumber: 1,
        imageUrl: 'https://example.com/photo.png',
      }),
    );

    const updated = await repository.update(saved.id as string, { imageUrl: null });

    expect(updated!.imageUrl).toBeNull();

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row!.image_url).toBeNull();
  });

  it('I-24: a partial update preserves the unset columns', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(
      CandidacyEntity.create({
        electionId,
        candidateId,
        positionNumber: 1,
        imageUrl: 'https://example.com/photo.png',
      }),
    );

    await repository.update(saved.id as string, { positionNumber: 2 });

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row!.position_number).toBe(2);
    expect(row!.image_url).toBe('https://example.com/photo.png');
  });

  it('I-25: update leaves unrelated fields untouched', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(buildEntity(electionId, candidateId, 1));

    await repository.update(saved.id as string, { positionNumber: 7 });

    const row = await prisma.candiday.findUnique({ where: { id: saved.id as string } });
    expect(row!.election_id).toBe(electionId);
    expect(row!.candidate_id).toBe(candidateId);
    expect(row!.created_at).toEqual(saved.createdAt);
  });

  it('I-26: update to a position used by another candidacy rejects with CandidacyDuplicateError', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    const rowA = await repository.create(buildEntity(electionId, candidateA, 1));
    const rowB = await repository.create(buildEntity(electionId, candidateB, 2));

    await expect(
      repository.update(rowB.id as string, { positionNumber: 1 }),
    ).rejects.toBeInstanceOf(CandidacyDuplicateError);

    const rows = await prisma.candiday.findMany({
      where: { election_id: electionId },
      orderBy: { position_number: 'asc' },
    });
    expect(rows.map((row) => row.position_number)).toEqual([1, 2]);
    expect(rows.map((row) => row.id)).toEqual([rowA.id, rowB.id]);
  });

  it('I-27: update to the same position of the same candidacy succeeds', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    const saved = await repository.create(buildEntity(electionId, candidateId, 1));

    const updated = await repository.update(saved.id as string, { positionNumber: 1 });

    expect(updated).not.toBeNull();
    expect(updated!.positionNumber).toBe(1);
  });

  it('I-28: same position in a different election does not conflict', async () => {
    const electionA = await seedElection();
    const electionB = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    await repository.create(buildEntity(electionA, candidateA, 1));
    const rowB = await repository.create(buildEntity(electionB, candidateB, 1));

    const updated = await repository.update(rowB.id as string, { positionNumber: 1 });

    expect(updated).not.toBeNull();
    expect(updated!.positionNumber).toBe(1);
    expect(updated!.electionId).toBe(electionB);
  });

  it('I-29: update for a missing id resolves to null', async () => {
    const updated = await repository.update('00000000-0000-0000-0000-000000000000', {
      positionNumber: 3,
    });

    expect(updated).toBeNull();
  });

  it('I-30: deleteByElectionAndCandidacyId removes only the matching row and preserves the other positions', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    const candidateC = await seedCandidate();
    const rowA = await repository.create(buildEntity(electionId, candidateA, 1));
    const rowB = await repository.create(buildEntity(electionId, candidateB, 2));
    const rowC = await repository.create(buildEntity(electionId, candidateC, 3));

    const deleted = await repository.deleteByElectionAndCandidacyId(electionId, rowB.id as string);

    expect(deleted).toBe(true);
    expect(await prisma.candiday.findUnique({ where: { id: rowB.id as string } })).toBeNull();
    const rows = await prisma.candiday.findMany({
      where: { election_id: electionId },
      orderBy: { position_number: 'asc' },
    });
    expect(rows.map((row) => row.position_number)).toEqual([1, 3]);
    expect(rows.map((row) => row.id)).toEqual([rowA.id, rowC.id]);
  });

  it('I-31: deleteByElectionAndCandidacyId with a wrong election id returns false and preserves the row', async () => {
    const electionA = await seedElection();
    const electionB = await seedElection();
    const candidateA = await seedCandidate();
    const rowA = await repository.create(buildEntity(electionA, candidateA, 1));

    const deleted = await repository.deleteByElectionAndCandidacyId(electionB, rowA.id as string);

    expect(deleted).toBe(false);
    expect(await prisma.candiday.findUnique({ where: { id: rowA.id as string } })).not.toBeNull();
  });

  it('I-32: deleteByElectionAndCandidacyId for an unknown id returns false', async () => {
    const electionId = await seedElection();

    const deleted = await repository.deleteByElectionAndCandidacyId(
      electionId,
      '00000000-0000-0000-0000-000000000000',
    );

    expect(deleted).toBe(false);
  });

  it('I-33: after deleting position 2 from 1,2,3, findUsedPositions reports the freed number', async () => {
    const electionId = await seedElection();
    const candidateA = await seedCandidate();
    const candidateB = await seedCandidate();
    const candidateC = await seedCandidate();
    await repository.create(buildEntity(electionId, candidateA, 1));
    const rowB = await repository.create(buildEntity(electionId, candidateB, 2));
    await repository.create(buildEntity(electionId, candidateC, 3));

    await repository.deleteByElectionAndCandidacyId(electionId, rowB.id as string);

    expect(await repository.findUsedPositions(electionId)).toEqual([1, 3]);
  });

  it('I-34: findUsedPositions includes candidacy rows of INACTIVE candidates', async () => {
    const electionId = await seedElection();
    const active = await seedCandidate({ status: 'ACTIVE' });
    const inactive = await seedCandidate({ status: 'INACTIVE' });
    await repository.create(buildEntity(electionId, active, 1));
    await repository.create(buildEntity(electionId, inactive, 2));

    const used = await repository.findUsedPositions(electionId);

    expect(used).toEqual([1, 2]);
  });

  it('I-35: deleteByElectionAndCandidacyId never touches the Candidate person record', async () => {
    const electionA = await seedElection();
    const electionB = await seedElection();
    const candidateId = await seedCandidate();
    const rowA = await repository.create(buildEntity(electionA, candidateId, 1));
    await repository.create(buildEntity(electionB, candidateId, 1));

    await repository.deleteByElectionAndCandidacyId(electionA, rowA.id as string);

    const candidate = await prisma.candidate.findUnique({ where: { id: candidateId } });
    expect(candidate).not.toBeNull();
    const remaining = await prisma.candiday.findMany({ where: { election_id: electionB } });
    expect(remaining).toHaveLength(1);
  });

  it('CAN-1: findUsedPositions for a deleted candidate is excluded from findByElection but keeps the position', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    await repository.create(buildEntity(electionId, candidateId, 3));

    await prisma.candidate.update({
      where: { id: candidateId },
      data: { deleted_at: new Date() },
    });

    const result = await repository.findByElection(electionId);
    expect(result).toEqual([]);

    // CAN-4 (regression I-34): the position of a deleted candidate stays occupied.
    expect(await repository.findUsedPositions(electionId)).toEqual([3]);
  });

  it('CAN-2: an INACTIVE candidate that is not deleted is still excluded from findByElection', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ status: 'INACTIVE' });
    await repository.create(buildEntity(electionId, candidateId, 1));

    const result = await repository.findByElection(electionId);

    expect(result).toEqual([]);
    expect(await repository.findUsedPositions(electionId)).toEqual([1]);
  });

  it('CAN-3: an ACTIVE candidate that is not deleted is still included in findByElection', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate({ status: 'ACTIVE' });
    await repository.create(buildEntity(electionId, candidateId, 1));

    const result = await repository.findByElection(electionId);

    expect(result).toHaveLength(1);
    expect(result[0].candidateId).toBe(candidateId);
  });

  describe('findPaginatedByElection', () => {
    it('IP-01: returns the first page ordered by position_number ascending with the total count', async () => {
      const electionId = await seedElection();
      const a = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
      const b = await seedCandidate({ firstName: 'Luis', lastName: 'Mora' });
      const c = await seedCandidate({ firstName: 'Ursula', lastName: 'Ibarra' });
      await seedCandidacy(electionId, a, 3);
      await seedCandidacy(electionId, b, 1);
      await seedCandidacy(electionId, c, 2);

      const result = await repository.findPaginatedByElection(electionId, { page: 1, limit: 2 });

      expect(result.candidacies.map((row) => row.positionNumber)).toEqual([1, 2]);
      expect(result.total).toBe(3);
    });

    it('IP-02: the second page returns the remaining rows with the same total', async () => {
      const electionId = await seedElection();
      const a = await seedCandidate();
      const b = await seedCandidate();
      const c = await seedCandidate();
      await seedCandidacy(electionId, a, 1);
      await seedCandidacy(electionId, b, 2);
      await seedCandidacy(electionId, c, 3);

      const result = await repository.findPaginatedByElection(electionId, { page: 2, limit: 2 });

      expect(result.candidacies.map((row) => row.positionNumber)).toEqual([3]);
      expect(result.total).toBe(3);
    });

    it('IP-03: a limit larger than the row count returns every row', async () => {
      const electionId = await seedElection();
      const a = await seedCandidate();
      const b = await seedCandidate();
      await seedCandidacy(electionId, a, 1);
      await seedCandidacy(electionId, b, 2);

      const result = await repository.findPaginatedByElection(electionId, { page: 1, limit: 50 });

      expect(result.candidacies).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('IP-04: candidateName filter applies to the total count, not just the page', async () => {
      const electionId = await seedElection();
      const garcia = await seedCandidate({ firstName: 'Juan', lastName: 'Garcia' });
      const perez = await seedCandidate({ firstName: 'Juan', lastName: 'Perez' });
      const lopez = await seedCandidate({ firstName: 'Maria', lastName: 'Lopez' });
      await seedCandidacy(electionId, garcia, 1);
      await seedCandidacy(electionId, perez, 2);
      await seedCandidacy(electionId, lopez, 3);

      const result = await repository.findPaginatedByElection(electionId, {
        page: 1,
        limit: 1,
        candidateName: 'juan',
      });

      expect(result.candidacies).toHaveLength(1);
      expect(result.total).toBe(2); // garcia + perez match; lopez does not
    });

    it('IP-05: an empty election returns an empty page with a zero total', async () => {
      const electionId = await seedElection();

      const result = await repository.findPaginatedByElection(electionId, { page: 1, limit: 10 });

      expect(result).toEqual({ candidacies: [], total: 0 });
    });

    it('IP-06: is scoped to the requested election only', async () => {
      const electionA = await seedElection();
      const electionB = await seedElection();
      const candidateA = await seedCandidate();
      const candidateB = await seedCandidate();
      await seedCandidacy(electionA, candidateA, 1);
      await seedCandidacy(electionB, candidateB, 1);

      const result = await repository.findPaginatedByElection(electionA, { page: 1, limit: 10 });

      expect(result.total).toBe(1);
      expect(result.candidacies).toHaveLength(1);
      expect(result.candidacies[0].candidateId).toBe(candidateA);
    });

    it('IP-07: excludes INACTIVE and soft-deleted candidates from both the page and the total', async () => {
      const electionId = await seedElection();
      const active = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
      const inactive = await seedCandidate({
        firstName: 'Luis',
        lastName: 'Mora',
        status: 'INACTIVE',
      });
      const deleted = await seedCandidate({ firstName: 'Ursula', lastName: 'Ibarra' });
      await seedCandidacy(electionId, active, 1);
      await seedCandidacy(electionId, inactive, 2);
      await seedCandidacy(electionId, deleted, 3);
      await prisma.candidate.update({ where: { id: deleted }, data: { deleted_at: new Date() } });

      const result = await repository.findPaginatedByElection(electionId, { page: 1, limit: 10 });

      expect(result.total).toBe(1);
      expect(result.candidacies).toHaveLength(1);
      expect(result.candidacies[0].candidateId).toBe(active);
    });

    it('IP-08: returns rows with exactly the CandidacyWithCandidate projection shape', async () => {
      const electionId = await seedElection();
      const candidateId = await seedCandidate({ firstName: 'Ana', lastName: 'Lopez' });
      await seedCandidacy(electionId, candidateId, 1);

      const result = await repository.findPaginatedByElection(electionId, { page: 1, limit: 10 });

      expect(result.candidacies).toHaveLength(1);
      expect(Object.keys(result.candidacies[0]).sort()).toEqual([
        'candidateFirstName',
        'candidateId',
        'candidateLastName',
        'createdAt',
        'electionId',
        'id',
        'imageUrl',
        'positionNumber',
      ]);
    });
  });

  describe('findByCandidate', () => {
    it('REPO-FC-01: returns the election id for each candidacy of the candidate', async () => {
      const electionId = await seedElection();
      const candidateId = await seedCandidate();
      const candidacy = await seedCandidacy(electionId, candidateId, 1);

      const result = await repository.findByCandidate(candidateId);

      expect(result).toHaveLength(1);
      expect(result[0].electionId).toBe(electionId);
      expect(result[0].id).toBe(candidacy.id);
      expect(result[0].id).not.toBe(electionId);
    });

    it('REPO-FC-02: keeps the candidacy id and the election id as distinct values', async () => {
      const electionId = await seedElection();
      const candidateId = await seedCandidate();
      await seedCandidacy(electionId, candidateId, 1);

      const result = await repository.findByCandidate(candidateId);

      expect(result).toHaveLength(1);
      expect(result[0].id).not.toBe(result[0].electionId);
    });

    it('REPO-FC-03: returns one item per associated election for a multi-election candidate', async () => {
      const electionA = await seedElection();
      const electionB = await seedElection();
      const candidateId = await seedCandidate();
      await seedCandidacy(electionA, candidateId, 1);
      await seedCandidacy(electionB, candidateId, 1);

      const result = await repository.findByCandidate(candidateId);

      expect(result).toHaveLength(2);
      expect(result.map((row) => row.electionId).sort()).toEqual([electionA, electionB].sort());
    });

    it('REPO-FC-04: returns an empty list for a candidate with no candidacies', async () => {
      const candidateId = await seedCandidate();

      const result = await repository.findByCandidate(candidateId);

      expect(result).toEqual([]);
    });
  });

  describe('findByElectionIds', () => {
    it('FBEI-01: returns candidacies of all requested elections ordered by election and position', async () => {
      const electionA = await seedElection();
      const electionB = await seedElection();
      const candidateA = await seedCandidate({ firstName: 'Ana' });
      const candidateB = await seedCandidate({ firstName: 'Beto' });
      const candidateC = await seedCandidate({ firstName: 'Carla' });

      await seedCandidacy(electionA, candidateB, 2);
      await seedCandidacy(electionA, candidateA, 1);
      await seedCandidacy(electionB, candidateC, 1);

      const result = await repository.findByElectionIds([electionA, electionB]);

      expect(
        result.filter((row) => row.electionId === electionA).map((row) => row.positionNumber),
      ).toEqual([1, 2]);
      expect(
        result.filter((row) => row.electionId === electionB).map((row) => row.positionNumber),
      ).toEqual([1]);
      expect(result).toHaveLength(3);
    });

    it('FBEI-02: excludes INACTIVE and soft-deleted candidates', async () => {
      const electionId = await seedElection();
      const visible = await seedCandidate({ firstName: 'Visible' });
      const inactive = await seedCandidate({ firstName: 'Inactive', status: 'INACTIVE' });
      const deleted = await seedCandidate({ firstName: 'Deleted' });
      await prisma.candidate.update({
        where: { id: deleted },
        data: { deleted_at: new Date() },
      });

      await seedCandidacy(electionId, visible, 1);
      await seedCandidacy(electionId, inactive, 2);
      await seedCandidacy(electionId, deleted, 3);

      const result = await repository.findByElectionIds([electionId]);

      expect(result.map((row) => row.candidateId)).toEqual([visible]);
    });

    it('FBEI-03: returns an empty array without querying for an empty id list', async () => {
      await expect(repository.findByElectionIds([])).resolves.toEqual([]);
    });
  });

  it('hides the reserved candidacy from admin listings but keeps it for ballot and ledger', async () => {
    const electionId = await seedElection();
    const candidateId = await seedCandidate();
    await seedCandidacy(electionId, BLANK_VOTE_CANDIDATE_ID, 0);
    await seedCandidacy(electionId, candidateId, 1);
    const ids = (rows: Array<{ candidateId: string }>) => rows.map((row) => row.candidateId);
    const all = [BLANK_VOTE_CANDIDATE_ID, candidateId];

    const page = await repository.findPaginatedByElection(electionId, { page: 1, limit: 10 });
    expect(page.total).toBe(1);
    expect(ids(page.candidacies)).toEqual([candidateId]);
    expect(ids(await repository.findByElection(electionId, { excludeBlankVote: true }))).toEqual([
      candidateId,
    ]);
    expect(ids(await repository.findByElection(electionId))).toEqual(all);
    expect(ids(await repository.findByElectionIds([electionId]))).toEqual(all);
  });
});
