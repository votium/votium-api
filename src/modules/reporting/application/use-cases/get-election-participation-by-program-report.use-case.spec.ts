import { ElectionReportNotAvailableError } from '../../domain/errors/election-report-not-available.error';
import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import { GetElectionParticipationByProgramReportUseCase } from './get-election-participation-by-program-report.use-case';
import { mockReportRepository, reportElection } from './report-repository.mock';

describe('GetElectionParticipationByProgramReportUseCase', () => {
  const repo = mockReportRepository();
  const useCase = new GetElectionParticipationByProgramReportUseCase(repo);

  beforeEach(() => jest.resetAllMocks());

  it('throws ElectionNotFoundError when the election does not exist', async () => {
    repo.findElection.mockResolvedValue(null);
    await expect(useCase.execute({ electionId: 'x' })).rejects.toBeInstanceOf(
      ElectionNotFoundError,
    );
  });

  it.each(['PENDING', 'CREATED', 'ACTIVE', 'CANCELLED', 'FINALIZING', 'SYNC_ERROR'] as const)(
    'rejects status %s (election not finished)',
    async (status) => {
      repo.findElection.mockResolvedValue(reportElection({ status }));
      await expect(useCase.execute({ electionId: 'e-1' })).rejects.toBeInstanceOf(
        ElectionReportNotAvailableError,
      );
      expect(repo.countParticipationByProgram.mock.calls).toHaveLength(0);
    },
  );

  it('computes per-program stats sorted by participation desc, then program code', async () => {
    repo.findElection.mockResolvedValue(reportElection());
    repo.countParticipationByProgram.mockResolvedValue([
      { programCode: 'MED', enabled: 4, voted: 1 },
      { programCode: 'SIS', enabled: 2, voted: 1 },
      { programCode: 'ADM', enabled: 4, voted: 2 },
    ]);

    const report = await useCase.execute({ electionId: 'e-1' });

    expect(report.programs.map((p) => [p.programCode, p.participationRate, p.notVoted])).toEqual([
      ['ADM', 50, 2],
      ['SIS', 50, 1],
      ['MED', 25, 3],
    ]);
  });

  it('returns an empty list when the roll is empty', async () => {
    repo.findElection.mockResolvedValue(reportElection());
    repo.countParticipationByProgram.mockResolvedValue([]);

    expect((await useCase.execute({ electionId: 'e-1' })).programs).toEqual([]);
  });
});
