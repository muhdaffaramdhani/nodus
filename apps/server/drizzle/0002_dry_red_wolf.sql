ALTER TABLE "attempts" ADD COLUMN "quiz_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "attempts_quiz_user_uidx" ON "attempts" USING btree ("quiz_id","user_id");