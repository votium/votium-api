// Reserved blank-vote candidate. The add_blank_vote_candidacy migration inserts the row
// with exactly this id and position: keep both in sync.
export const BLANK_VOTE_CANDIDATE_ID = '00000000-0000-0000-0000-000000000000';

// Real candidacies start at 1 (see lowestAvailablePosition), so 0 never collides.
export const BLANK_VOTE_CANDIDACY_POSITION = 0;
