import type { ElectionStatus } from 'src/modules/elections/domain/entities/election.entity';

// Participation reports are only shown once voting has ended.
const FINISHED_STATUSES: readonly ElectionStatus[] = ['CLOSED', 'PUBLISHED'];

export function isElectionFinished(status: ElectionStatus): boolean {
  return FINISHED_STATUSES.includes(status);
}
