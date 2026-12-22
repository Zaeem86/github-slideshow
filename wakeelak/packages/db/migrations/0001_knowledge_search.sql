CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "visitor_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "search_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_business_visitor_uq" ON "customers" USING btree ("business_id","visitor_id");--> statement-breakpoint
CREATE INDEX "knowledge_search_trgm_idx" ON "knowledge_chunks" USING gin ("search_text" gin_trgm_ops);