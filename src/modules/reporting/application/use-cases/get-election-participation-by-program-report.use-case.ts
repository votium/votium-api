import type { ElectionStatus } from 'src/modules/elections/domain/entities/election.entity';
import { ElectionNotFoundError } from 'src/modules/elections/domain/errors/election-not-found.error';
import { ElectionReportNotAvailableError } from '../../domain/errors/election-report-not-available.error';
import { isElectionFinished } from '../../domain/services/report-availability';
import type { ElectionReportRepository } from '../../domain/repositories/election-report.repository.interface';
import {
  toParticipationStats,
  type ParticipationStats,
} from './get-election-participation-report.use-case';

export interface ProgramParticipation extends ParticipationStats {
  programCode: string;
}

export interface ElectionParticipationByProgramReport {
  election: { id: string; name: string; electionCode: string; status: ElectionStatus };
  programs: ProgramParticipation[];
}

export class GetElectionParticipationByProgramReportUseCase {
  constructor(private readonly reports: ElectionReportRepository) {}

  async execute(input: { electionId: string }): Promise<ElectionParticipationByProgramReport> {
    const election = await this.reports.findElection(input.electionId);
    if (!election) throw new ElectionNotFoundError(input.electionId);
    if (!isElectionFinished(election.status)) throw new ElectionReportNotAvailableError();

    const rows = await this.reports.countParticipationByProgram(election.id);
    const programs = rows
      .map((row) => ({ programCode: row.programCode, ...toParticipationStats(row) }))
      .sort(
        (a, b) =>
          b.participationRate - a.participationRate || a.programCode.localeCompare(b.programCode),
      );

    return {
      election: {
        id: election.id,
        name: election.name,
        electionCode: election.electionCode,
        status: election.status,
      },
      programs,
    };
  }
}
