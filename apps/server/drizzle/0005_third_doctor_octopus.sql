CREATE TABLE "node_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"node_id" text NOT NULL,
	"document_id" text NOT NULL,
	"page" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "node_sources" ADD CONSTRAINT "node_sources_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "node_sources" ADD CONSTRAINT "node_sources_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "node_sources" ADD CONSTRAINT "node_sources_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "node_sources_user_id_idx" ON "node_sources" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "node_sources_node_id_idx" ON "node_sources" USING btree ("node_id");--> statement-breakpoint
CREATE INDEX "node_sources_document_id_idx" ON "node_sources" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "node_sources_node_doc_uidx" ON "node_sources" USING btree ("node_id","document_id");
--> statement-breakpoint
INSERT INTO "node_sources" ("id", "user_id", "session_id", "node_id", "document_id", "page")
SELECT "id" || '-src', "user_id", "session_id", "id", "source_doc_id", GREATEST(1, "source_page")
FROM "nodes"
WHERE "source_doc_id" IS NOT NULL
ON CONFLICT ("node_id", "document_id") DO NOTHING;
