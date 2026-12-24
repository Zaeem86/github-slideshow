ALTER TABLE "appointments" ADD COLUMN "source" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "reminders_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "calendar_token" text DEFAULT replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "config" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "delivery_status" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "delivery_error" text;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "businesses_calendar_token_uq" ON "businesses" USING btree ("calendar_token");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_external_uq" ON "messages" USING btree ("external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reminders_target_template_uq" ON "reminders" USING btree ("target_type","target_id","template");--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
-- لا يمكن حجز نفس الموظف في وقتين متداخلين، حتى لو وصل طلبان في نفس اللحظة
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap_staff" EXCLUDE USING gist ("staff_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&) WHERE ("status" IN ('pending', 'confirmed') AND "staff_id" IS NOT NULL);--> statement-breakpoint
-- في محل بلا موظفين محددين: موعد واحد في كل وقت
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap_business" EXCLUDE USING gist ("business_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&) WHERE ("status" IN ('pending', 'confirmed') AND "staff_id" IS NULL);--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_valid_range" CHECK ("ends_at" > "starts_at");
