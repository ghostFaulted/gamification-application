CREATE TABLE "student_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"nickname" varchar(32),
	"avatar_id" varchar(32),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profiles_nickname_check" CHECK ("student_profiles"."nickname" IS NULL OR (char_length("student_profiles"."nickname") >= 3 AND "student_profiles"."nickname" = btrim("student_profiles"."nickname")))
);
--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_profiles_nickname_unique" ON "student_profiles" USING btree (lower("nickname"));