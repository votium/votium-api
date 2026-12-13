import type { ElectionLifecycleReport } from '../../application/use-cases/get-election-lifecycle-report.use-case';
import type { ElectionParticipationByProgramReport } from '../../application/use-cases/get-election-participation-by-program-report.use-case';
import type {
  ElectionParticipationReport,
  ParticipationStats,
} from '../../application/use-cases/get-election-participation-report.use-case';
import {
  LifecycleElectionDto,
  LifecycleReportResponseDto,
  LifecycleTransitionDto,
  TransitionActorDto,
} from '../dtos/lifecycle-report-response.dto';
import {
  ParticipationByProgramReportResponseDto,
  ProgramParticipationDto,
} from '../dtos/participation-by-program-report-response.dto';
import { ParticipationReportResponseDto } from '../dtos/participation-report-response.dto';
import { ReportElectionSummaryDto } from '../dtos/report-election-summary.dto';

function stats(s: ParticipationStats) {
  return {
    enabled: s.enabled,
    voted: s.voted,
    notVoted: s.notVoted,
    participationRate: s.participationRate,
    abstentionRate: s.abstentionRate,
  };
}

export class ElectionReportPresenter {
  static toParticipation(report: ElectionParticipationReport): ParticipationReportResponseDto {
    return new ParticipationReportResponseDto({
      election: new ReportElectionSummaryDto(report.election),
      ...stats(report),
    });
  }

  static toParticipationByProgram(
    report: ElectionParticipationByProgramReport,
  ): ParticipationByProgramReportResponseDto {
    return new ParticipationByProgramReportResponseDto({
      election: new ReportElectionSummaryDto(report.election),
      programs: report.programs.map(
        (p) => new ProgramParticipationDto({ programCode: p.programCode, ...stats(p) }),
      ),
    });
  }

  static toLifecycle(report: ElectionLifecycleReport): LifecycleReportResponseDto {
    const { election } = report;
    return new LifecycleReportResponseDto({
      election: new LifecycleElectionDto({
        id: election.id,
        name: election.name,
        electionCode: election.electionCode,
        status: election.status,
        createdAt: election.createdAt,
        startedAt: election.startedAt,
        closedAt: election.closedAt,
        publishedAt: election.publishedAt,
        canceledAt: election.canceledAt,
      }),
      transitions: report.transitions.map(
        (t) =>
          new LifecycleTransitionDto({
            fromStatus: t.fromStatus,
            toStatus: t.toStatus,
            changedAt: t.changedAt,
            actor: new TransitionActorDto(t.actor),
          }),
      ),
    });
  }
}
