import { InternalServerErrorException } from 'src/shared/exceptions/base/internal-server-error.exception';

export class BlankVoteCandidateNotFoundError extends InternalServerErrorException {
  constructor() {
    super('The reserved blank-vote candidate is not configured.', 'BLANK_VOTE_CANDIDATE_NOT_FOUND');
  }
}
