import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../../../generated/prisma/client';
import { PrismaService } from 'src/shared/database/prisma.service';
import { ElectionEntity, type ElectionStatus } from '../../domain/entities/election.entity';
import {
  BLANK_VOTE_CANDIDACY_POSITION,
  BLANK_VOTE_CANDIDATE_ID,
} from 'src/shared/constants/blank-vote.constants';
import { BlankVoteCandidateNotFoundError } from '../../domain/errors/blank-vote-candidate-not-found.error';
import { ElectionCodeConflictError } from '../../domain/errors/election-code-conflict.error';
import { ElectionCodeExhaustedError } from '../../domain/errors/election-code-exhausted.error';
import { ElectionNameConflictError } from '../../domain/errors/election-name-conflict.error';
import { ElectionNotFoundError } from '../../domain/errors/election-not-found.error';
import {
  type ElectionListParams,
  type ElectionListResult,
  type ElectionRepository,
  type ElectionStatusHistoryEntry,
  type VoterElectionListParams,
  type VoterElectionListResult,
  type VoterElectionRow,
  type VoterUpcomingElectionParams,
} from '../../domain/repositories/election.repository.interface';
import { ElectionCodeVO } from '../../domain/value-objects/election-code.vo';
import { PrismaElectionMapper } from '../mappers/prisma-election.mapper';

@Injectable()
export class PrismaElectionRepository implements ElectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async nextElectionCode(now: Date = new Date()): Promise<string> {
    const period = ElectionCodeVO.periodFor(now);

    const rows = await this.prisma.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "election_code_counters" ("period", "last_value")
      VALUES (${period}, 1)
      ON CONFLICT ("period") DO UPDATE
        SET "last_value" = "election_code_counters"."last_value" + 1
        WHERE "election_code_counters"."last_value" < 9999
      RETURNING "last_value"
    `;

    if (rows.length === 0) {
      throw new ElectionCodeExhaustedError(period);
    }

    return ElectionCodeVO.generate(period, rows[0].last_value).value;
  }

  async findAll(params: ElectionListParams): Promise<ElectionListResult> {
    const skip = (params.page - 1) * params.limit;
    const name = params.name?.trim();

    const where: Prisma.ElectionWhereInput = {
      ...(name ? { name: { contains: name, mode: 'insensitive' } } : {}),
      ...(params.status ? { current_status: params.status } : {}),
      ...(params.startDate ? { start_date: { gte: params.startDate } } : {}),
      ...(params.endDate ? { end_date: { lte: params.endDate } } : {}),
      ...(params.active !== undefined ? buildActiveFilter(params.active, params.now) : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.election.count({ where }),
      this.prisma.election.findMany({
        where,
        orderBy: [{ start_date: 'asc' }, { id: 'asc' }],
        skip,
        take: params.limit,
      }),
    ]);

    return { elections: rows.map((row) => PrismaElectionMapper.toDomain(row)), total };
  }

  async create(entity: ElectionEntity): Promise<ElectionEntity> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.election.create({
          data: PrismaElectionMapper.toPersistence(entity),
        });
        if (entity.blankVoteEnabled) await this.syncBlankVoteCandidacy(tx, created.id, true);
        return created;
      });
      return PrismaElectionMapper.toDomain(row);
    } catch (error) {
      throwUniqueConstraint(error);
      throw error;
    }
  }

  async findById(id: string): Promise<ElectionEntity | null> {
    const row = await this.prisma.election.findUnique({ where: { id } });
    return row ? PrismaElectionMapper.toDomain(row) : null;
  }

  async findStatusHistory(electionId: string): Promise<ElectionStatusHistoryEntry[]> {
    const rows = await this.prisma.electionStatusHistory.findMany({
      where: { election_id: electionId },
      orderBy: { changed_at: 'asc' },
    });
    // `new_status as ElectionStatus` mirrors the mapper's cast technique: the
    // Prisma StatusElection enum is assignable to the domain literal union.
    return rows.map((row) => ({
      status: row.new_status,
      timestamp: row.changed_at,
    }));
  }

  async countEligibleByElector(params: {
    electorId: string;
    status?: ElectionStatus;
  }): Promise<number> {
    // Same eligibility predicate as findEligibleByElector; only a number is returned.
    return this.prisma.election.count({
      where: {
        electoralRolls: { some: { elector_id: params.electorId } },
        ...(params.status ? { current_status: params.status } : {}),
      },
    });
  }

  async findEligibleByElector(params: VoterElectionListParams): Promise<VoterElectionListResult> {
    const skip = (params.page - 1) * params.limit;
    const electionCode = params.electionCode?.trim();

    const where: Prisma.ElectionWhereInput = {
      electoralRolls: {
        some: {
          elector_id: params.electorId,
          // false is a valid filter, so compare against undefined (never truthiness).
          ...(params.hasVoted !== undefined ? { has_voted: params.hasVoted } : {}),
        },
      },
      ...(electionCode ? { electionCode: { contains: electionCode, mode: 'insensitive' } } : {}),
      ...(params.status ? { current_status: params.status } : {}),
      ...(params.startDateFrom || params.startDateTo
        ? {
            start_date: {
              ...(params.startDateFrom ? { gte: params.startDateFrom } : {}),
              ...(params.startDateTo ? { lte: params.startDateTo } : {}),
            },
          }
        : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.election.count({ where }),
      this.prisma.election.findMany({
        where,
        include: {
          // Only the authenticated elector's own roll, and only participation
          // metadata. last_vote_candidacy_id (vote content) is never selected.
          electoralRolls: {
            where: { elector_id: params.electorId },
            select: { has_voted: true, last_vote_registered_at: true },
            take: 1,
          },
        },
        orderBy: [{ start_date: 'asc' }, { id: 'asc' }],
        skip,
        take: params.limit,
      }),
    ]);

    return {
      rows: rows.map((row) => {
        const roll = row.electoralRolls[0];
        return {
          election: PrismaElectionMapper.toDomain(row),
          hasVoted: roll?.has_voted ?? false,
          participationDate: roll?.last_vote_registered_at ?? null,
        };
      }),
      total,
    };
  }

  async findUpcomingAndActiveByElector(
    params: VoterUpcomingElectionParams,
  ): Promise<VoterElectionRow[]> {
    const now = params.now ?? new Date();
    // Only ACTIVE elections in course (TS-248). windowDays no longer has any effect.
    const activeInCourse: Prisma.ElectionWhereInput = {
      current_status: 'ACTIVE',
      ...buildActiveFilter(true, now),
    };

    const rows = await this.prisma.election.findMany({
      where: {
        electoralRolls: { some: { elector_id: params.electorId } },
        ...activeInCourse,
      },
      include: {
        // Only the authenticated elector's own roll, and only participation
        // metadata. last_vote_candidacy_id (vote content) is never selected.
        electoralRolls: {
          where: { elector_id: params.electorId },
          select: { has_voted: true, last_vote_registered_at: true },
          take: 1,
        },
      },
      orderBy: [{ start_date: 'asc' }, { start_time: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => {
      const roll = row.electoralRolls[0];
      return {
        election: PrismaElectionMapper.toDomain(row),
        hasVoted: roll?.has_voted ?? false,
        participationDate: roll?.last_vote_registered_at ?? null,
      };
    });
  }

  async findStatusHistoryByElectionIds(
    electionIds: string[],
  ): Promise<Array<ElectionStatusHistoryEntry & { electionId: string }>> {
    if (electionIds.length === 0) return [];

    const rows = await this.prisma.electionStatusHistory.findMany({
      where: { election_id: { in: electionIds } },
      orderBy: [{ election_id: 'asc' }, { changed_at: 'asc' }],
    });

    return rows.map((row) => ({
      electionId: row.election_id,
      status: row.new_status,
      timestamp: row.changed_at,
    }));
  }

  async update(entity: ElectionEntity): Promise<ElectionEntity> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        // The row lock taken here serializes concurrent blank-vote toggles.
        const updated = await tx.election.update({
          where: { id: entity.id as string },
          data: PrismaElectionMapper.toUpdateData(entity),
        });
        await this.syncBlankVoteCandidacy(tx, updated.id, entity.blankVoteEnabled);
        return updated;
      });
      return PrismaElectionMapper.toDomain(row);
    } catch (error) {
      if (isRecordNotFoundError(error)) throw new ElectionNotFoundError(entity.id as string);
      throwUniqueConstraint(error);
      throw error;
    }
  }

  async updateStatus(
    id: string,
    status: ElectionStatus,
    requestingUserId: string | null,
    expectedCurrentStatus?: ElectionStatus,
  ): Promise<ElectionEntity | null> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const changedAt = new Date();

        // Guarded branch: only transition if the election is STILL in the expected
        // status (conditional updateMany). Used by automatic closure
        // (ACTIVE -> CLOSED) for idempotency under concurrency — only one concurrent
        // caller wins; losers get count 0 and create no duplicate history row.
        if (expectedCurrentStatus !== undefined) {
          const res = await tx.election.updateMany({
            where: { id, current_status: expectedCurrentStatus },
            data: {
              current_status: status,
              ...statusTimestampData(status, changedAt),
            },
          });
          if (res.count === 0) return null; // already transitioned / not in expected status

          await tx.electionStatusHistory.create({
            data: {
              election_id: id,
              user_id: requestingUserId, // null for system transitions
              old_status: expectedCurrentStatus,
              new_status: status,
              changed_at: changedAt,
            },
          });
          return tx.election.findUnique({ where: { id } });
        }

        // Unguarded path (manual transitions): read → update → history.
        const current = await tx.election.findUnique({ where: { id } });
        if (!current) {
          return null;
        }

        const updated = await tx.election.update({
          where: { id },
          data: {
            current_status: status,
            ...statusTimestampData(status, changedAt),
          },
        });

        // Record the transition. old_status is read from the row captured before the
        // update so the history entry always reflects the actual previous state.
        await tx.electionStatusHistory.create({
          data: {
            election_id: id,
            user_id: requestingUserId,
            old_status: current.current_status,
            new_status: status,
            changed_at: changedAt,
          },
        });

        return updated;
      });

      return row ? PrismaElectionMapper.toDomain(row) : null;
    } catch (error) {
      // The row can disappear between the read and the update (concurrent delete);
      // that P2025 must surface as null just like a plain missing election.
      if (isRecordNotFoundError(error)) return null;
      throw error;
    }
  }

  async findExpiredActive(now: Date = new Date()): Promise<ElectionEntity[]> {
    // Mirrors the SQL shape of buildActiveFilter's `notEnded` half (inverted) —
    // end instant <= now. Only ACTIVE elections are eligible for automatic closure.
    const today = currentElectionDate(now);
    const nowTime = currentElectionTime(now);
    const rows = await this.prisma.election.findMany({
      where: {
        current_status: 'ACTIVE',
        OR: [
          { end_date: { lt: today } },
          { AND: [{ end_date: today }, { end_time: { lte: nowTime } }] },
        ],
      },
      orderBy: { created_at: 'asc' },
    });
    return rows.map((row) => PrismaElectionMapper.toDomain(row));
  }

  async hasCandidates(electionId: string): Promise<boolean> {
    const count = await this.prisma.candiday.count({
      where: { election_id: electionId },
    });
    return count > 0;
  }

  async hasElectoralRoll(electionId: string): Promise<boolean> {
    const count = await this.prisma.electoralRoll.count({
      where: { election_id: electionId },
    });
    return count > 0;
  }

  async delete(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        // Remove any child rows that may exist, in FK-safe order, before removing the
        // election. Candidates/votes are guaranteed absent by the use-case guards, but
        // the remaining related rows (status history, electoral rolls, notifications,
        // reports, etc.) are removed here so no orphaned records remain.
        await tx.electionStatusHistory.deleteMany({ where: { election_id: id } });
        await tx.notification.deleteMany({ where: { election_id: id } });
        await tx.report.deleteMany({ where: { election_id: id } });
        await tx.certificate.deleteMany({ where: { election: { id } } });
        await tx.electoralRoll.deleteMany({ where: { election_id: id } });
        await tx.result.deleteMany({ where: { election_id: id } });
        await tx.candiday.deleteMany({ where: { election_id: id } });
        await tx.election.delete({ where: { id } });
      });
    } catch (error) {
      if (isRecordNotFoundError(error)) throw new ElectionNotFoundError(id);
      throw error;
    }
  }

  // Idempotent. Only touches this election's candidacy row, never the reserved candidate.
  private async syncBlankVoteCandidacy(
    tx: Prisma.TransactionClient,
    electionId: string,
    enabled: boolean,
  ): Promise<void> {
    if (!enabled) {
      await tx.candiday.deleteMany({
        where: { election_id: electionId, candidate_id: BLANK_VOTE_CANDIDATE_ID },
      });
      return;
    }

    const candidate = await tx.candidate.findFirst({
      where: { id: BLANK_VOTE_CANDIDATE_ID, esVotoEnBlanco: true, deleted_at: null },
      select: { id: true },
    });
    if (!candidate) throw new BlankVoteCandidateNotFoundError();

    await tx.candiday.upsert({
      where: {
        candidate_id_election_id: { candidate_id: candidate.id, election_id: electionId },
      },
      update: {},
      create: {
        candidate_id: candidate.id,
        election_id: electionId,
        position_number: BLANK_VOTE_CANDIDACY_POSITION,
      },
    });
  }
}

// Persists the lifecycle instant that corresponds to the new status. Statuses without
// a dedicated timestamp (PENDING, CREATED, FINALIZING, SYNC_ERROR) leave all of them
// untouched.
function statusTimestampData(
  status: ElectionStatus,
  at: Date,
): Pick<
  Prisma.ElectionUpdateManyMutationInput,
  'started_at' | 'closed_at' | 'published_at' | 'canceled_at'
> {
  switch (status) {
    case 'ACTIVE':
      return { started_at: at };
    case 'CLOSED':
      return { closed_at: at };
    case 'PUBLISHED':
      return { published_at: at };
    case 'CANCELLED':
      return { canceled_at: at };
    default:
      return {};
  }
}

function isRecordNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2025'
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

// Distinguish the two unique constraints on elections. Prisma reports the target
// differently depending on the driver: the classic client exposes `meta.target`, while
// the pg driver adapter nests the violated fields under
// `meta.driverAdapterError.cause.constraint.fields`. Accept both forms.
function uniqueConstraintTargets(error: unknown): string[] {
  const meta = (error as { meta?: Record<string, unknown> }).meta;
  if (!meta) return [];

  const targets: string[] = [];
  const direct = meta.target;
  if (Array.isArray(direct)) {
    targets.push(...direct.map(String));
  } else if (typeof direct === 'string') {
    targets.push(direct);
  }

  const adapterError = meta.driverAdapterError as
    | { cause?: { constraint?: { fields?: unknown } } }
    | undefined;
  const fields = adapterError?.cause?.constraint?.fields;
  if (Array.isArray(fields)) {
    targets.push(...fields.filter((field): field is string => typeof field === 'string'));
  }

  return targets;
}

function throwUniqueConstraint(error: unknown): void {
  if (!isUniqueConstraintError(error)) return;

  const targets = uniqueConstraintTargets(error);

  if (targets.some((name) => name.includes('election_code'))) {
    throw new ElectionCodeConflictError();
  }
  if (targets.some((name) => name === 'name' || name.includes('elections_name_key'))) {
    throw new ElectionNameConflictError();
  }
}

// Schedule-based "active" window (UTC): start_instant <= now <= end_instant.
// start_instant = start_date + start_time, end_instant = end_date + end_time.
// Because DATE and TIME are separate columns, the window is expressed as:
//   started   = start_date < today OR (start_date = today AND start_time <= nowTime)
//   notEnded  = end_date > today   OR (end_date = today   AND end_time >= nowTime)
//   active    = started AND notEnded
// `now` is the reference instant; defaults to the current time (UTC).
//
// THIS is the same inclusive-boundary rule as ElectionEntity.isWithinSchedule
// (the domain decision point used by the manual-start use case). The two must
// stay consistent: if one changes (e.g. an exclusive end boundary), change the
// other accordingly.
function buildActiveFilter(active: boolean, now: Date = new Date()): Prisma.ElectionWhereInput {
  const today = currentElectionDate(now);
  const nowTime = currentElectionTime(now);

  const started: Prisma.ElectionWhereInput = {
    OR: [
      { start_date: { lt: today } },
      { AND: [{ start_date: today }, { start_time: { lte: nowTime } }] },
    ],
  };
  const notEnded: Prisma.ElectionWhereInput = {
    OR: [
      { end_date: { gt: today } },
      { AND: [{ end_date: today }, { end_time: { gte: nowTime } }] },
    ],
  };
  const activeWhere: Prisma.ElectionWhereInput = { AND: [started, notEnded] };

  return active ? activeWhere : { NOT: activeWhere };
}

function currentElectionDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function currentElectionTime(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(1970, 0, 1, now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()),
  );
}
