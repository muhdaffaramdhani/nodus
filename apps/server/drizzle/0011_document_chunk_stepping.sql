ALTER TABLE "documents" ADD COLUMN "completed_chunks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "total_chunks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_lock_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "partial_state_json" jsonb;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_chunks_non_negative_check" CHECK ("documents"."completed_chunks" >= 0 AND "documents"."total_chunks" >= 0);--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_chunks_order_check" CHECK ("documents"."completed_chunks" <= "documents"."total_chunks");