import { isElectionFinished } from './report-availability';

describe('isElectionFinished', () => {
  it.each(['CLOSED', 'PUBLISHED'] as const)('is true for %s', (status) => {
    expect(isElectionFinished(status)).toBe(true);
  });

  it.each(['PENDING', 'CREATED', 'ACTIVE', 'CANCELLED', 'FINALIZING', 'SYNC_ERROR'] as const)(
    'is false for %s',
    (status) => {
      expect(isElectionFinished(status)).toBe(false);
    },
  );
});
