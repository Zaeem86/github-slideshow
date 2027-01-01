ALTER TABLE "businesses" ADD COLUMN "handoff_alerts" text DEFAULT 'managers' NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "handoff_notice_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "handoffs" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "handoffs_unnotified_idx" ON "handoffs" USING btree ("business_id") WHERE "handoffs"."notified_at" is null;
--> statement-breakpoint
-- handoffs from before this update get no email
UPDATE "handoffs" SET "notified_at" = now();
