import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import { GetElectionLifecycleReportUseCase } from './get-election-lifecycle-report.use-case';
import { mockReportRepository, reportElection } from './report-repository.mock';

describe('GetElectionLifecycleReportUseCase', () => {
  const repo = mockReportRepository();
  const useCase = new GetElectionLifecycleReportUseCase(repo);

  beforeEach(() => jest.resetAllMocks());

  it('throws ElectionNotFoundError when the election does not exist', async () => {
    repo.findElection.mockResolvedValue(null);
    await expect(useCase.execute({ electionId: 'x' })).rejects.toBeInstanceOf(
      ElectionNotFoundError,
    );
  });

  it('maps user and system actors, keeping repository order', async () => {
    const election = reportElection();
    const t1 = new Date('2026-01-02T08:00:00Z');
    const t2 = new Date('2026-01-02T18:00:00Z');
    repo.findElection.mockResolvedValue(election);
    repo.findStatusHistory.mockResolvedValue([
      {
        oldStatus: 'CREATED',
        newStatus: 'ACTIVE',
        changedAt: t1,
        actor: { id: 'u-1', name: 'Ana Admin' },
      },
      { oldStatus: 'ACTIVE', newStatus: 'CLOSED', changedAt: t2, actor: null },
    ]);

    const report = await useCase.execute({ electionId: 'e-1' });

    expect(report.election).toBe(election);
    expect(report.transitions).toEqual([
      {
        fromStatus: 'CREATED',
        toStatus: 'ACTIVE',
        changedAt: t1,
        actor: { type: 'USER', id: 'u-1', name: 'Ana Admin' },
      },
      { fromStatus: 'ACTIVE', toStatus: 'CLOSED', changedAt: t2, actor: { type: 'SYSTEM' } },
    ]);
  });
});
