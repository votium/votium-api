import { PrismaService } from '../../src/shared/database/prisma.service';
import { PrismaElectionReportRepository } from '../../src/modules/reporting/infrastructure/repositories/prisma-election-report.repository';
import { nextTestElectionCode } from '../elections/election-code.utils';

describe('PrismaElectionReportRepository integration', () => {
  let prisma: PrismaService;
  let repository: PrismaElectionReportRepository;

  const suffix = Date.now();
  let seq = 0;
  const unique = (prefix: string): string => `${prefix}-${suffix}-${++seq}`;

  let roleId = '';
  let userId = '';
  let electionId = '';
  const electorIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaElectionReportRepository(prisma);

    roleId = (await prisma.role.create({ data: { name: unique('ROLE') } })).id;
    userId = (
      await prisma.user.create({
        data: {
          first_name: 'Ana',
          last_name: 'Admin',
          email: unique('U') + '@example.com',
          password_hash: 'pbkdf2$placeholder',
          role_id: roleId,
        },
      })
    ).id;

    electionId = (
      await prisma.election.create({
        data: {
          electionCode: await nextTestElectionCode(prisma),
          name: unique('EL'),
          description: 'Reporting integration test.',
          start_date: new Date(Date.UTC(2099, 0, 1)),
          start_time: new Date(Date.UTC(1970, 0, 1, 8)),
          end_date: new Date(Date.UTC(2099, 0, 1)),
          end_time: new Date(Date.UTC(1970, 0, 1, 18)),
          current_status: 'CLOSED',
          closed_at: new Date('2099-01-01T18:00:00Z'),
        },
      })
    ).id;

    // SIS: 2 enabled / 1 voted; MED: 1 enabled / 1 voted.
    const roll: Array<[string, boolean]> = [
      ['SIS', true],
      ['SIS', false],
      ['MED', true],
    ];
    for (const [program, hasVoted] of roll) {
      const elector = await prisma.elector.create({
        data: {
          first_name: 'Elec',
          last_name: unique('L'),
          email: unique('E') + '@example.com',
          password_hash: 'pbkdf2$placeholder',
          student_code: unique('SC'),
          program_code: program,
          status: 'ACTIVE',
        },
      });
      electorIds.push(elector.id);
      await prisma.electoralRoll.create({
        data: { election_id: electionId, elector_id: elector.id, has_voted: hasVoted },
      });
    }

    await prisma.electionStatusHistory.createMany({
      data: [
        {
          election_id: electionId,
          user_id: null,
          old_status: 'ACTIVE',
          new_status: 'CLOSED',
          changed_at: new Date('2099-01-01T18:00:00Z'),
        },
        {
          election_id: electionId,
          user_id: userId,
          old_status: 'CREATED',
          new_status: 'ACTIVE',
          changed_at: new Date('2099-01-01T08:00:00Z'),
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.electionStatusHistory.deleteMany({ where: { election_id: electionId } });
    await prisma.electoralRoll.deleteMany({ where: { election_id: electionId } });
    await prisma.election.deleteMany({ where: { id: electionId } });
    await prisma.elector.deleteMany({ where: { id: { in: electorIds } } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.role.deleteMany({ where: { id: roleId } });
    await prisma.$disconnect();
  });

  it('findElection maps the election row and returns null when missing', async () => {
    const election = await repository.findElection(electionId);
    expect(election).toMatchObject({ id: electionId, status: 'CLOSED', publishedAt: null });
    expect(election?.closedAt).toEqual(new Date('2099-01-01T18:00:00Z'));
    expect(await repository.findElection('00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('countParticipation counts the roll and those who voted', async () => {
    expect(await repository.countParticipation(electionId)).toEqual({ enabled: 3, voted: 2 });
  });

  it('countParticipationByProgram groups by elector program', async () => {
    const rows = await repository.countParticipationByProgram(electionId);
    expect(rows.sort((a, b) => a.programCode.localeCompare(b.programCode))).toEqual([
      { programCode: 'MED', enabled: 1, voted: 1 },
      { programCode: 'SIS', enabled: 2, voted: 1 },
    ]);
  });

  it('findStatusHistory returns transitions ascending with user or system actor', async () => {
    const history = await repository.findStatusHistory(electionId);
    expect(history.map((h) => [h.oldStatus, h.newStatus, h.actor])).toEqual([
      ['CREATED', 'ACTIVE', { id: userId, name: 'Ana Admin' }],
      ['ACTIVE', 'CLOSED', null],
    ]);
  });
});
