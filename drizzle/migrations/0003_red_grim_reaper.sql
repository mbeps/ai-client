CREATE TABLE "ui_template" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"spec" text NOT NULL,
	"default_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "default_ocr_model_id" text;--> statement-breakpoint
ALTER TABLE "ui_template" ADD CONSTRAINT "ui_template_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ui_template_user_id_name_idx" ON "ui_template" USING btree ("user_id","name");--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_default_ocr_model_id_ai_model_id_fk" FOREIGN KEY ("default_ocr_model_id") REFERENCES "public"."ai_model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_settings_default_ocr_model_id_idx" ON "user_settings" USING btree ("default_ocr_model_id");