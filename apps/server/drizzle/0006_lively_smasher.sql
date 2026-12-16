ALTER TABLE "nodes" ALTER COLUMN "source_doc_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nodes" ALTER COLUMN "source_page" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_source_pair_chk" CHECK (("nodes"."source_doc_id" IS NULL) = ("nodes"."source_page" IS NULL));--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_source_page_chk" CHECK ("nodes"."source_page" IS NULL OR "nodes"."source_page" >= 1);