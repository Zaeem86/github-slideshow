ALTER TABLE "businesses" ALTER COLUMN "timezone" SET DEFAULT 'Europe/Helsinki';--> statement-breakpoint
ALTER TABLE "businesses" ALTER COLUMN "currency" SET DEFAULT 'EUR';--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "locale" text DEFAULT 'fi' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locale" text;--> statement-breakpoint
-- Businesses created before languages existed were set up in Arabic: keep serving their customers in Arabic.
UPDATE "businesses" SET "locale" = 'ar';
