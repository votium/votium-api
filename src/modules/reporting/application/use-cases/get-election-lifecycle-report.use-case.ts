import type { ElectionStatus } from 'src/modules/elections/domain/entities/election.entity';
import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import type {
  ElectionReportRepository,
  ReportElectionRow,
} from '../../domain/repositories/election-report.repository.interface';

export type TransitionActor = { type: 'USER'; id: string; name: string } | { type: 'SYSTEM' };

export interface LifecycleTransition {
  fromStatus: ElectionStatus;
  toStatus: ElectionStatus;
  changedAt: Date;
  actor: TransitionActor;
}

export interface ElectionLifecycleReport {
  election: ReportElectionRow;
  transitions: LifecycleTransition[];
}

export class GetElectionLifecycleReportUseCase {
  constructor(private readonly reports: ElectionReportRepository) {}

  async execute(input: { electionId: string }): Promise<ElectionLifecycleReport> {
    const election = await this.reports.findElection(input.electionId);
    if (!election) throw new ElectionNotFoundError(input.electionId);

    const history = await this.reports.findStatusHistory(election.id);
    const transitions = history.map(
      (row): LifecycleTransition => ({
        fromStatus: row.oldStatus,
        toStatus: row.newStatus,
        changedAt: row.changedAt,
        actor: row.actor
          ? { type: 'USER', id: row.actor.id, name: row.actor.name }
          : { type: 'SYSTEM' },
      }),
    );

    return { election, transitions };
  }
}
