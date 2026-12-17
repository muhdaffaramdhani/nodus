CREATE TABLE "pending_uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"storage_path" text NOT NULL,
	"usage_log_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"finalized_document_id" text,
	"object_deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_uploads_storage_path_unique" UNIQUE("storage_path"),
	CONSTRAINT "pending_uploads_status_check" CHECK ("pending_uploads"."status" IN ('pending', 'finalized', 'expired', 'cancelled')),
	CONSTRAINT "pending_uploads_finalized_doc_check" CHECK ("pending_uploads"."finalized_document_id" IS NULL OR "pending_uploads"."status" = 'finalized')
);
--> statement-breakpoint
ALTER TABLE "usage_log" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pending_uploads" ADD CONSTRAINT "pending_uploads_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_uploads_status_expires_idx" ON "pending_uploads" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "pending_uploads_user_session_idx" ON "pending_uploads" USING btree ("user_id","session_id");--> statement-breakpoint
ALTER TABLE "pending_uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "pending_uploads" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "pending_uploads" FROM authenticated;
  END IF;
END
$$;