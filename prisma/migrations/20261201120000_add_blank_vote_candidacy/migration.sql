-- Blank-vote flag on candidates
ALTER TABLE "candidates" ADD COLUMN "es_voto_en_blanco" BOOLEAN NOT NULL DEFAULT false;

-- At most one blank-vote candidate (partial index, not expressible in the Prisma schema)
CREATE UNIQUE INDEX "candidates_es_voto_en_blanco_unique"
  ON "candidates" ("es_voto_en_blanco")
  WHERE "es_voto_en_blanco" = true;

-- Reserved candidate. Keep in sync with src/shared/constants/blank-vote.constants.ts
INSERT INTO "candidates" (
  "id", "first_name", "last_name", "student_code", "program_code",
  "identification_number", "status", "deleted_at", "es_voto_en_blanco"
) VALUES (
  '00000000-0000-0000-0000-000000000000', 'Voto', 'En Blanco', '__BLANK_VOTE__', '0000',
  '__BLANK_VOTE__', 'ACTIVE', NULL, true
)
ON CONFLICT ("id") DO NOTHING;

-- Backfill PENDING elections only: any other status is frozen and may be on the ledger.
INSERT INTO "candidacies" ("id", "candidate_id", "election_id", "position_number")
SELECT gen_random_uuid()::text, '00000000-0000-0000-0000-000000000000', "id", 0
FROM "elections"
WHERE "current_status" = 'PENDING' AND "blank_vote_enabled" = true
ON CONFLICT ("candidate_id", "election_id") DO NOTHING;
