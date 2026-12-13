import { ElectionReportPresenter } from './election-report.presenter';

const election = { id: 'e-1', name: 'Consejo', electionCode: 'EL-0001', status: 'ACTIVE' as const };

describe('ElectionReportPresenter', () => {
  it('maps the participation report', () => {
    const dto = ElectionReportPresenter.toParticipation({
      election,
      enabled: 4,
      voted: 3,
      notVoted: 1,
      participationRate: 75,
      abstentionRate: 25,
    });
    expect(dto).toEqual({
      election,
      enabled: 4,
      voted: 3,
      notVoted: 1,
      participationRate: 75,
      abstentionRate: 25,
    });
  });

  it('maps the per-program report', () => {
    const program = {
      programCode: 'SIS',
      enabled: 2,
      voted: 1,
      notVoted: 1,
      participationRate: 50,
      abstentionRate: 50,
    };
    const dto = ElectionReportPresenter.toParticipationByProgram({ election, programs: [program] });
    expect(dto.programs).toEqual([program]);
  });

  it('maps user and system actors in the lifecycle report', () => {
    const at = new Date('2026-01-02T08:00:00Z');
    const dto = ElectionReportPresenter.toLifecycle({
      election: {
        ...election,
        createdAt: at,
        startedAt: at,
        closedAt: null,
        publishedAt: null,
        canceledAt: null,
      },
      transitions: [
        { fromStatus: 'CREATED', toStatus: 'ACTIVE', changedAt: at, actor: { type: 'SYSTEM' } },
        {
          fromStatus: 'ACTIVE',
          toStatus: 'CLOSED',
          changedAt: at,
          actor: { type: 'USER', id: 'u-1', name: 'Ana' },
        },
      ],
    });
    expect(dto.election.closedAt).toBeNull();
    expect(dto.transitions.map((t) => t.actor)).toEqual([
      { type: 'SYSTEM' },
      { type: 'USER', id: 'u-1', name: 'Ana' },
    ]);
  });
});
