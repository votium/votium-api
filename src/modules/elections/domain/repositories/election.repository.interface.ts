import { ElectionEntity, type ElectionStatus } from '../entities/election.entity';

export const ELECTION_REPOSITORY = 'ElectionRepository';

export type ElectionListParams = {
  page: number;
  limit: number;
  // Partial, case-insensitive match on the election name.
  name?: string;
  // Lifecycle status filter.
  status?: ElectionStatus;
  // Election start_date >= startDate (UTC midnight).
  startDate?: Date;
  // Election end_date <= endDate (UTC midnight).
  endDate?: Date;
  // true  → election start instant <= now <= end instant (schedule-active)
  // false → election NOT in that window
  // undefined → no schedule filter
  active?: boolean;
  // Reference instant for the schedule-active window. Defaults to the current time
  // (UTC). Primarily used by tests to exercise boundary conditions deterministically.
  now?: Date;
};

export type ElectionListResult = {
  elections: ElectionEntity[];
  total: number;
};

// Voter-facing eligibility listing. Eligibility is defined exclusively by the
// presence of an electoral_rolls row for (election_id, elector_id).
export type VoterElectionListParams = {
  electorId: string;
  page: number;
  limit: number;
  // Partial, case-insensitive match on electionCode.
  electionCode?: string;
  // Lifecycle status filter.
  status?: ElectionStatus;
  // Election start_date >= startDateFrom (UTC midnight).
  startDateFrom?: Date;
  // Election start_date <= startDateTo (UTC midnight).
  startDateTo?: Date;
  // Participation filter over the elector's own electoral_rolls row:
  // true = has_voted, false = not has_voted. When omitted, both are returned.
  hasVoted?: boolean;
};

// One voter-eligible election plus the authenticated elector's participation.
// participationDate is the last_vote_registered_at of that elector's roll.
export type VoterElectionRow = {
  election: ElectionEntity;
  hasVoted: boolean;
  participationDate: Date | null;
};

// Params for the voter-facing list. Only ACTIVE elections in course
// (start <= now <= end) are returned. Default: now = current time (UTC).
// `windowDays` is kept for compatibility but has no effect after TS-248.
export type VoterUpcomingElectionParams = {
  electorId: string;
  now?: Date;
  windowDays?: number;
};

export type VoterElectionListResult = {
  rows: VoterElectionRow[];
  total: number;
};

// Read-model for one persisted election status transition. Only persisted rows
// are returned; the initial CREATED state (recorded at creation, not in the
// history table) is never fabricated.
export interface ElectionStatusHistoryEntry {
  // Resulting status of the transition (new_status).
  status: ElectionStatus;
  // Timestamp the transition was recorded (changed_at).
  timestamp: Date;
}

export interface ElectionRepository {
  // Atomically reserves the next sequence for the election's UTC MMYYYY period and
  // returns the formatted ELECTION-MMYYYY-XXXX code. Throws ElectionCodeExhaustedError
  // when the period has already reached 9999. Gaps caused by later persistence failures
  // are acceptable.
  nextElectionCode(now?: Date): Promise<string>;

  // Returns a paginated list of elections matching the optional filters, with a
  // count of the total matches (used for pagination metadata). Filters combine with
  // AND. `active` is schedule-based: the election has started (start date+time <=
  // now, UTC) and has not ended yet (end date+time >= now, UTC). When `active` is
  // undefined no schedule filter is applied. `now` is the reference instant for the
  // schedule window (defaults to the current time). Ordered by start_date asc, then
  // id asc (deterministic tie-breaker).
  findAll(params: ElectionListParams): Promise<ElectionListResult>;

  // Persists a NEW election. Prisma generates id and created_at, and the
  // database enforces name uniqueness (@@unique([name])) by rejecting duplicates
  // with P2002, which the implementation maps to ElectionNameConflictError.
  // When blankVoteEnabled is true, the reserved blank-vote candidacy is created in the
  // same transaction (BlankVoteCandidateNotFoundError rolls everything back).
  create(entity: ElectionEntity): Promise<ElectionEntity>;

  // Returns the election with the given id, or null when it does not exist.
  findById(id: string): Promise<ElectionEntity | null>;

  // Returns the persisted status transitions for the election, ordered
  // chronologically from oldest to newest (changed_at asc). Empty when the
  // election has no recorded transitions. Never fabricates entries.
  findStatusHistory(electionId: string): Promise<ElectionStatusHistoryEntry[]>;

  // Returns a page of elections where the elector is eligible (exists an
  // electoral_rolls row for election_id + elector_id), ordered by start_date
  // asc then id asc, together with the elector's participation state. The
  // optional hasVoted filter applies to has_voted of that same roll row. Never
  // reads or exposes vote content (e.g. last_vote_candidacy_id).
  findEligibleByElector(params: VoterElectionListParams): Promise<VoterElectionListResult>;

  // Counts elections where the elector is eligible (an electoral_rolls row exists for
  // election_id + elector_id) and, when status is provided, whose current_status matches.
  // Read-only; never reads or exposes vote content.
  countEligibleByElector(params: { electorId: string; status?: ElectionStatus }): Promise<number>;

  // Elections where the elector is eligible (electoral_rolls row) and whose
  // current_status is ACTIVE and in course (start <= now <= end). Not paginated.
  // Ordered by start_date, start_time, id asc. Read-only; never reads vote content.
  findUpcomingAndActiveByElector(params: VoterUpcomingElectionParams): Promise<VoterElectionRow[]>;

  // Batch variant of findStatusHistory for the given elections, ordered by
  // election_id then changed_at asc. Used to avoid N+1 reads on list endpoints.
  findStatusHistoryByElectionIds(
    electionIds: string[],
  ): Promise<Array<ElectionStatusHistoryEntry & { electionId: string }>>;

  // Updates ONLY the editable fields present on the entity. Returns the updated
  // election. Throws ElectionNotFoundError when the row no longer exists (P2025)
  // and ElectionNameConflictError when a unique constraint (name) rejects it (P2002).
  // Also creates or removes the reserved blank-vote candidacy to match blankVoteEnabled,
  // atomically and idempotently.
  update(entity: ElectionEntity): Promise<ElectionEntity>;

  // Atomically updates the election status AND records the transition in
  // ElectionStatusHistory (election_id, user_id, old_status, new_status) within a
  // single transaction. Returns the updated election, or null when the id does not
  // exist (P2025). This is the dedicated lifecycle-transition path (e.g. CREATED→PENDING);
  // the regular update() never touches current_status.
  //
  // When `expectedCurrentStatus` is provided the transition is GUARDED: the election
  // is only updated if it is STILL in that status (conditional update), making the
  // call idempotent and safe under concurrent callers — losers get count 0 and return
  // null without writing a duplicate history row. Used by automatic closure
  // (ACTIVE → CLOSED). `requestingUserId` may be null for system (automatic)
  // transitions, which persist a history row with user_id NULL.
  updateStatus(
    id: string,
    status: ElectionStatus,
    requestingUserId: string | null,
    expectedCurrentStatus?: ElectionStatus,
  ): Promise<ElectionEntity | null>;

  // Elections currently ACTIVE whose configured end instant (end_date + end_time) is
  // <= `now` (UTC). Used by the automatic closure process. The SQL filter mirrors the
  // `notEnded` half of buildActiveFilter (inverted) in the Prisma repository — the two
  // must stay in sync.
  findExpiredActive(now?: Date): Promise<ElectionEntity[]>;

  // Whether any candidate/candidacy is associated with the election. Count-based
  // existence check; does not load the collection into memory.
  hasCandidates(electionId: string): Promise<boolean>;

  // Whether the election has an associated electoral roll (padron electoral).
  // Count-based existence check on the persisted electoral_rolls relationship;
  // does not load the collection into memory.
  //
  // NOTE: intentionally lives on ElectionRepository (not ElectoralRollRepository):
  // ElectoralRollsModule already imports ElectionsModule, so injecting the
  // electoral-roll repository here would create a circular module dependency.
  // It mirrors the cross-model hasCandidates/hasVotes count checks below.
  hasElectoralRoll(electionId: string): Promise<boolean>;

  // Physically deletes the election. Must be transactional and must guarantee no
  // partial deletion (either the whole election graph is removed or nothing).
  // Throws ElectionNotFoundError when the row no longer exists (P2025).
  delete(id: string): Promise<void>;
}
