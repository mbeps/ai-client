CREATE TABLE "agent_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "agent_share_role_check" CHECK ("agent_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "chat_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chat_share_role_check" CHECK ("chat_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "knowledgebase_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "knowledgebase_share_role_check" CHECK ("knowledgebase_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "project_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "project_share_role_check" CHECK ("project_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "prompt_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "prompt_share_role_check" CHECK ("prompt_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "skill_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "skill_share_role_check" CHECK ("skill_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "workflow_share" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_id" text NOT NULL,
	"grantee_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_share_role_check" CHECK ("workflow_share"."role" in ('viewer', 'user', 'editor'))
);
--> statement-breakpoint
CREATE TABLE "workflow_schedule" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"node_id" text NOT NULL,
	"cron_expression" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workflow_run" DROP CONSTRAINT "workflow_run_trigger_type_check";--> statement-breakpoint
DROP INDEX "user_memory_user_id_lower_content_idx";--> statement-breakpoint
ALTER TABLE "workflow" ALTER COLUMN "canvas_config" SET DEFAULT '{"enabled":true,"allowedTypes":["markdown","spreadsheet","html","mermaid","ui"],"defaultType":"any","sharedCanvas":true}'::jsonb;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "author_user_id" text;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "memory_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "auto_save_memory" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_memory" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "agent_share" ADD CONSTRAINT "agent_share_resource_id_agent_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_share" ADD CONSTRAINT "agent_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_share" ADD CONSTRAINT "chat_share_resource_id_chat_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_share" ADD CONSTRAINT "chat_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledgebase_share" ADD CONSTRAINT "knowledgebase_share_resource_id_knowledgebase_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."knowledgebase"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledgebase_share" ADD CONSTRAINT "knowledgebase_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_share" ADD CONSTRAINT "project_share_resource_id_project_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_share" ADD CONSTRAINT "project_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_share" ADD CONSTRAINT "prompt_share_resource_id_prompt_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."prompt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_share" ADD CONSTRAINT "prompt_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_share" ADD CONSTRAINT "skill_share_resource_id_skill_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."skill"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_share" ADD CONSTRAINT "skill_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_share" ADD CONSTRAINT "workflow_share_resource_id_workflow_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_share" ADD CONSTRAINT "workflow_share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_schedule" ADD CONSTRAINT "workflow_schedule_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_share_resource_grantee_idx" ON "agent_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "agent_share_grantee_idx" ON "agent_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_share_resource_grantee_idx" ON "chat_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "chat_share_grantee_idx" ON "chat_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledgebase_share_resource_grantee_idx" ON "knowledgebase_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "knowledgebase_share_grantee_idx" ON "knowledgebase_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_share_resource_grantee_idx" ON "project_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "project_share_grantee_idx" ON "project_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_share_resource_grantee_idx" ON "prompt_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "prompt_share_grantee_idx" ON "prompt_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_share_resource_grantee_idx" ON "skill_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "skill_share_grantee_idx" ON "skill_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_share_resource_grantee_idx" ON "workflow_share" USING btree ("resource_id","grantee_id");--> statement-breakpoint
CREATE INDEX "workflow_share_grantee_idx" ON "workflow_share" USING btree ("grantee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_schedule_workflow_id_node_id_idx" ON "workflow_schedule" USING btree ("workflow_id","node_id");--> statement-breakpoint
CREATE INDEX "workflow_schedule_enabled_next_run_at_idx" ON "workflow_schedule" USING btree ("enabled","next_run_at");--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory" ADD CONSTRAINT "user_memory_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_memory_project_id_updated_at_idx" ON "user_memory" USING btree ("project_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_user_global_lower_content_idx" ON "user_memory" USING btree ("user_id",lower("content")) WHERE "user_memory"."project_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_user_project_lower_content_idx" ON "user_memory" USING btree ("user_id","project_id",lower("content")) WHERE "user_memory"."project_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_trigger_type_check" CHECK ("workflow_run"."trigger_type" in ('manual', 'webhook', 'schedule'));