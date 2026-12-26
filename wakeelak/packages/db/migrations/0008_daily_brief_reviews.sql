ALTER TABLE "businesses" ADD COLUMN "daily_brief_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "daily_brief_hour" smallint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "last_brief_on" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "review_requests_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "review_url" text;