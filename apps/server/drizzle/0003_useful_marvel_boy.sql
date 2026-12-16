ALTER TABLE "quizzes" ADD COLUMN "source_attempt_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "quizzes_source_attempt_user_uidx" ON "quizzes" USING btree ("source_attempt_id","user_id");