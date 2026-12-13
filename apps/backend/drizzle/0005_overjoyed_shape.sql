CREATE TYPE "public"."activity_reward_type" AS ENUM('points', 'badge');--> statement-breakpoint
CREATE TABLE "group_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"reward_type" "activity_reward_type" NOT NULL,
	"points" numeric(10, 2),
	"badge_name" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_activities_name_not_blank" CHECK (length(btrim("group_activities"."name")) > 0),
	CONSTRAINT "group_activities_reward_check" CHECK ((("group_activities"."reward_type" = 'points' AND "group_activities"."points" IS NOT NULL AND "group_activities"."points" > 0 AND "group_activities"."badge_name" IS NULL) OR ("group_activities"."reward_type" = 'badge' AND "group_activities"."badge_name" IS NOT NULL AND length(btrim("group_activities"."badge_name")) > 0 AND "group_activities"."points" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "activity_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"awarded_by" uuid,
	"override_points" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_awards_activity_student_unique" UNIQUE("activity_id","student_id"),
	CONSTRAINT "activity_awards_override_points_non_negative" CHECK ("activity_awards"."override_points" IS NULL OR "activity_awards"."override_points" >= 0)
);
--> statement-breakpoint
CREATE TABLE "activity_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"reward_type" "activity_reward_type" NOT NULL,
	"points" numeric(10, 2),
	"badge_name" varchar(120),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_templates_name_not_blank" CHECK (length(btrim("activity_templates"."name")) > 0),
	CONSTRAINT "activity_templates_reward_check" CHECK ((("activity_templates"."reward_type" = 'points' AND "activity_templates"."points" IS NOT NULL AND "activity_templates"."points" > 0 AND "activity_templates"."badge_name" IS NULL) OR ("activity_templates"."reward_type" = 'badge' AND "activity_templates"."badge_name" IS NOT NULL AND length(btrim("activity_templates"."badge_name")) > 0 AND "activity_templates"."points" IS NULL)))
);
--> statement-breakpoint
ALTER TABLE "group_activities" ADD CONSTRAINT "group_activities_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_awards" ADD CONSTRAINT "activity_awards_activity_id_group_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."group_activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_awards" ADD CONSTRAINT "activity_awards_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_awards" ADD CONSTRAINT "activity_awards_awarded_by_users_id_fk" FOREIGN KEY ("awarded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_templates" ADD CONSTRAINT "activity_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_activities_group_id_idx" ON "group_activities" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "activity_awards_student_id_idx" ON "activity_awards" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "activity_templates_created_by_idx" ON "activity_templates" USING btree ("created_by");