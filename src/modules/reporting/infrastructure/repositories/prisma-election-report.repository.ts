import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/shared/database/prisma.service';
import type {
  ElectionReportRepository,
  ParticipationCounts,
  ProgramParticipationCounts,
  ReportElectionRow,
  StatusHistoryRow,
} from '../../domain/repositories/election-report.repository.interface';

// Ballot secrecy: no query here reads `electoral_rolls.last_vote_candidacy_id`.
@Injectable()
export class PrismaElectionReportRepository implements ElectionReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findElection(electionId: string): Promise<ReportElectionRow | null> {
    const row = await this.prisma.election.findUnique({ where: { id: electionId } });
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      electionCode: row.electionCode,
      status: row.current_status,
      createdAt: row.created_at,
      startedAt: row.started_at,
      closedAt: row.closed_at,
      publishedAt: row.published_at,
      canceledAt: row.canceled_at,
    };
  }

  async countParticipation(electionId: string): Promise<ParticipationCounts> {
    const [enabled, voted] = await Promise.all([
      this.prisma.electoralRoll.count({ where: { election_id: electionId } }),
      this.prisma.electoralRoll.count({ where: { election_id: electionId, has_voted: true } }),
    ]);
    return { enabled, voted };
  }

  async countParticipationByProgram(electionId: string): Promise<ProgramParticipationCounts[]> {
    const rows = await this.prisma.electoralRoll.findMany({
      where: { election_id: electionId },
      select: { has_voted: true, elector: { select: { program_code: true } } },
    });

    const byProgram = new Map<string, ProgramParticipationCounts>();
    for (const row of rows) {
      const programCode = row.elector.program_code;
      const counts = byProgram.get(programCode) ?? { programCode, enabled: 0, voted: 0 };
      counts.enabled += 1;
      if (row.has_voted) counts.voted += 1;
      byProgram.set(programCode, counts);
    }
    return [...byProgram.values()];
  }

  async findStatusHistory(electionId: string): Promise<StatusHistoryRow[]> {
    const rows = await this.prisma.electionStatusHistory.findMany({
      where: { election_id: electionId },
      orderBy: { changed_at: 'asc' },
      include: { user: { select: { id: true, first_name: true, last_name: true } } },
    });
    return rows.map((row) => ({
      oldStatus: row.old_status,
      newStatus: row.new_status,
      changedAt: row.changed_at,
      actor: row.user
        ? { id: row.user.id, name: `${row.user.first_name} ${row.user.last_name}`.trim() }
        : null,
    }));
  }
}
