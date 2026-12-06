ALTER TABLE "paper" ADD COLUMN "openalex_id" text;--> statement-breakpoint
CREATE INDEX "paper_user_id_openalex_id_index" ON "paper" USING btree ("user_id","openalex_id");