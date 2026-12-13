ALTER TYPE "public"."paper_source_type" ADD VALUE 'page';--> statement-breakpoint
ALTER TABLE "folder" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "paper" ADD COLUMN "position" integer;