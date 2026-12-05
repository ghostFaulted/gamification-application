CREATE TYPE "public"."course_semester" AS ENUM('winter', 'summer');--> statement-breakpoint
CREATE TYPE "public"."degree_level" AS ENUM('bachelor', 'engineer', 'master', 'master_post_eng');--> statement-breakpoint
CREATE TYPE "public"."study_form" AS ENUM('full_time', 'part_time');--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "academic_year" varchar(7) DEFAULT '2026/27' NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "semester" "course_semester" DEFAULT 'winter' NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "degree_level" "degree_level" DEFAULT 'engineer' NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "study_form" "study_form" DEFAULT 'full_time' NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ALTER COLUMN "academic_year" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "courses" ALTER COLUMN "semester" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "courses" ALTER COLUMN "degree_level" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "courses" ALTER COLUMN "study_form" DROP DEFAULT;