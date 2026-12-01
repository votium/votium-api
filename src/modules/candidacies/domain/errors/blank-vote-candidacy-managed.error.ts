import { ConflictException } from 'src/shared/exceptions/base/conflict.exception';

export class BlankVoteCandidacyManagedError extends ConflictException {
  constructor() {
    super(
      'The blank-vote candidacy is managed automatically by the election configuration.',
      'BLANK_VOTE_CANDIDACY_MANAGED',
    );
  }
}
