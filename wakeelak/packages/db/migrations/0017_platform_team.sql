CREATE TABLE "platform_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"locale" text NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_staff" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"owner" boolean DEFAULT false NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "internal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_staff" ADD CONSTRAINT "platform_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_invites_token_uq" ON "platform_invites" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_invites_email_uq" ON "platform_invites" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_staff_one_owner_uq" ON "platform_staff" USING btree ("owner") WHERE "platform_staff"."owner";--> statement-breakpoint
INSERT INTO "platform_staff" ("user_id", "owner")
SELECT "id", true FROM "users" WHERE "role" = 'owner' AND "email" NOT LIKE '%@wakeelak.test' ORDER BY "created_at", "id" LIMIT 1;
