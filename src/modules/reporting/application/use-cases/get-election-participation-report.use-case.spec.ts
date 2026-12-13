import { ElectionReportNotAvailableError } from '../../domain/errors/election-report-not-available.error';
import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import { GetElectionParticipationReportUseCase } from './get-election-participation-report.use-case';
import { mockReportRepository, reportElection } from './report-repository.mock';

describe('GetElectionParticipationReportUseCase', () => {
  const repo = mockReportRepository();
  const useCase = new GetElectionParticipationReportUseCase(repo);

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
      expect(repo.countParticipation.mock.calls).toHaveLength(0);
    },
  );

  it('computes participation and abstention for a CLOSED election', async () => {
    repo.findElection.mockResolvedValue(reportElection({ status: 'CLOSED' }));
    repo.countParticipation.mockResolvedValue({ enabled: 8, voted: 6 });

    const report = await useCase.execute({ electionId: 'e-1' });

    expect(report).toMatchObject({
      enabled: 8,
      voted: 6,
      notVoted: 2,
      participationRate: 75,
      abstentionRate: 25,
    });
    expect(report.election.status).toBe('CLOSED');
  });

  it('returns zero rates for an empty electoral roll', async () => {
    repo.findElection.mockResolvedValue(reportElection());
    repo.countParticipation.mockResolvedValue({ enabled: 0, voted: 0 });

    const report = await useCase.execute({ electionId: 'e-1' });

    expect(report).toMatchObject({ notVoted: 0, participationRate: 0, abstentionRate: 0 });
  });
});
