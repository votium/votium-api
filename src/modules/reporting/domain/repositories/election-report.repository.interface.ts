import type { ElectionStatus } from 'src/modules/elections/domain/entities/election.entity';

export const ELECTION_REPORT_REPOSITORY = 'ElectionReportRepository';

export interface ReportElectionRow {
  id: string;
  name: string;
  electionCode: string;
  status: ElectionStatus;
  createdAt: Date;
  startedAt: Date | null;
  closedAt: Date | null;
  publishedAt: Date | null;
  canceledAt: Date | null;
}

export interface ParticipationCounts {
  enabled: number;
  voted: number;
}

export interface ProgramParticipationCounts extends ParticipationCounts {
  programCode: string;
}

export interface StatusHistoryRow {
  oldStatus: ElectionStatus;
  newStatus: ElectionStatus;
  changedAt: Date;
  // null = automatic/system transition.
  actor: { id: string; name: string } | null;
}

// Read-only query port for election reports. It never reads which candidacy an
// elector voted for: reports must preserve ballot secrecy.
export interface ElectionReportRepository {
  findElection(electionId: string): Promise<ReportElectionRow | null>;
  countParticipation(electionId: string): Promise<ParticipationCounts>;
  countParticipationByProgram(electionId: string): Promise<ProgramParticipationCounts[]>;
  findStatusHistory(electionId: string): Promise<StatusHistoryRow[]>;
}
