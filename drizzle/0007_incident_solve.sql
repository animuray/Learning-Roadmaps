CREATE TABLE "incident_solve" (
	"user_id" text NOT NULL,
	"case_slug" text NOT NULL,
	"points" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "incident_solve_user_id_case_slug_pk" PRIMARY KEY("user_id","case_slug")
);
--> statement-breakpoint
ALTER TABLE "incident_solve" ADD CONSTRAINT "incident_solve_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;