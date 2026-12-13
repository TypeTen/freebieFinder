CREATE SCHEMA IF NOT EXISTS "freebies";
--> statement-breakpoint
CREATE TABLE "freebies"."hidden_stores" (
	"user_id" text NOT NULL,
	"store" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hidden_stores_user_id_store_pk" PRIMARY KEY("user_id","store")
);
--> statement-breakpoint
CREATE TABLE "freebies"."preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
