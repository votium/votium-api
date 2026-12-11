import { ElectionReportNotAvailableError } from '../../domain/errors/election-report-not-available.error';
import { isElectionFinished } from '../../domain/services/report-availability';
import type { ElectionStatus } from 'src/modules/elections/domain/entities/election.entity';
import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import type {
  ElectionReportRepository,
  ParticipationCounts,
} from '../../domain/repositories/election-report.repository.interface';
import { rate } from '../../domain/services/report-rate';

export interface ParticipationStats {
  enabled: number;
  voted: number;
  notVoted: number;
  participationRate: number;
  abstentionRate: number;
}

export interface ElectionParticipationReport extends ParticipationStats {
  election: { id: string; name: string; electionCode: string; status: ElectionStatus };
}

export function toParticipationStats({ enabled, voted }: ParticipationCounts): ParticipationStats {
  const notVoted = enabled - voted;
  return {
    enabled,
    voted,
    notVoted,
    participationRate: rate(voted, enabled),
    abstentionRate: rate(notVoted, enabled),
  };
}

export class GetElectionParticipationReportUseCase {
  constructor(private readonly reports: ElectionReportRepository) {}

  async execute(input: { electionId: string }): Promise<ElectionParticipationReport> {
    const election = await this.reports.findElection(input.electionId);
    if (!election) throw new ElectionNotFoundError(input.electionId);
    if (!isElectionFinished(election.status)) throw new ElectionReportNotAvailableError();

    const counts = await this.reports.countParticipation(election.id);
    return {
      election: {
        id: election.id,
        name: election.name,
        electionCode: election.electionCode,
        status: election.status,
      },
      ...toParticipationStats(counts),
    };
  }
}
