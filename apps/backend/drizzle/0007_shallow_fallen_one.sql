CREATE TABLE "group_ranks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"min_points" numeric(10, 2) NOT NULL,
	"didactic_description" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_ranks_group_min_points_unique" UNIQUE("group_id","min_points"),
	CONSTRAINT "group_ranks_min_points_non_negative" CHECK ("group_ranks"."min_points" >= 0)
);
--> statement-breakpoint
ALTER TABLE "group_ranks" ADD CONSTRAINT "group_ranks_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;