CREATE TABLE "deleted_subtrees" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"root_node_id" text NOT NULL,
	"snapshot_json" jsonb NOT NULL,
	"restored_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "editor_op_receipts" (
	"user_id" text NOT NULL,
	"op_id" text NOT NULL,
	"session_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"result_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "editor_op_receipts_user_id_op_id_pk" PRIMARY KEY("user_id","op_id")
);
--> statement-breakpoint
ALTER TABLE "deleted_subtrees" ADD CONSTRAINT "deleted_subtrees_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editor_op_receipts" ADD CONSTRAINT "editor_op_receipts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deleted_subtrees_user_session_idx" ON "deleted_subtrees" USING btree ("user_id","session_id");--> statement-breakpoint
CREATE INDEX "deleted_subtrees_expires_at_idx" ON "deleted_subtrees" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "editor_op_receipts_user_session_idx" ON "editor_op_receipts" USING btree ("user_id","session_id");--> statement-breakpoint
CREATE INDEX "editor_op_receipts_expires_at_idx" ON "editor_op_receipts" USING btree ("expires_at");