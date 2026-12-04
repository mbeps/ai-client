CREATE TABLE "agent" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"prompt" text,
	"subagent_prompt" text,
	"model_id" text,
	"reasoning_effort" text,
	"knowledgebase_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"tools" text[],
	"skill_mode" text DEFAULT 'dynamic' NOT NULL,
	"skill_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"prompt_mode" text DEFAULT 'all' NOT NULL,
	"prompt_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"subagent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"guardrails" jsonb DEFAULT '{"maxSteps":10,"scratchpadAccess":"read_write","isolateTools":true}'::jsonb NOT NULL,
	"avatar" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_model" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"model_id" text NOT NULL,
	"label" text NOT NULL,
	"model_type" text DEFAULT 'chat' NOT NULL,
	"context_window" integer DEFAULT 128000 NOT NULL,
	"embedding_dimensions" integer,
	"cap_tools" boolean DEFAULT false NOT NULL,
	"cap_vision" boolean DEFAULT false NOT NULL,
	"cap_reasoning" boolean DEFAULT false NOT NULL,
	"cap_structured_output" boolean DEFAULT false NOT NULL,
	"reasoning_effort_format" text DEFAULT 'none' NOT NULL,
	"model_options" text,
	"is_manually_added" boolean DEFAULT false NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ai_model_model_type_check" CHECK ("ai_model"."model_type" in ('chat', 'embedding', 'both')),
	CONSTRAINT "ai_model_reasoning_effort_format_check" CHECK ("ai_model"."reasoning_effort_format" in ('none', 'openai', 'openrouter', 'anthropic'))
);
--> statement-breakpoint
CREATE TABLE "ai_provider" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"base_url" text NOT NULL,
	"api_key" text,
	"headers" text,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"requires_key" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"issuer" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passkey" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"user_id" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"created_at" timestamp,
	"aaguid" text
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"two_factor_enabled" boolean DEFAULT false,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attachment" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text,
	"workflow_run_id" text,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"key" text NOT NULL,
	"extracted_text" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"user_id" text NOT NULL,
	"project_id" text,
	"agent_id" text,
	"knowledgebase_id" text,
	"workflow_id" text,
	"current_leaf_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" text PRIMARY KEY NOT NULL,
	"chat_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"parent_id" text,
	"metadata" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_document_relation" (
	"id" text PRIMARY KEY NOT NULL,
	"kb_id" text NOT NULL,
	"source_doc_id" text NOT NULL,
	"target_doc_id" text NOT NULL,
	"relation_type" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "kb_doc_rel_type_check" CHECK ("kb_document_relation"."relation_type" in ('references', 'supersedes', 'supplements', 'contradicts', 'depicts')),
	CONSTRAINT "kb_doc_rel_no_self_loop_check" CHECK ("kb_document_relation"."source_doc_id" <> "kb_document_relation"."target_doc_id")
);
--> statement-breakpoint
CREATE TABLE "kb_document" (
	"id" text PRIMARY KEY NOT NULL,
	"kb_id" text NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"s3_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"status_message" text,
	"chunk_count" integer DEFAULT 0 NOT NULL,
	"token_count" integer DEFAULT 0 NOT NULL,
	"truncated" boolean DEFAULT false NOT NULL,
	"document_type" text DEFAULT 'general' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"key_entities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"table_of_contents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ingest_steps" jsonb DEFAULT 'null'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "kb_document_status_check" CHECK ("kb_document"."status" in ('pending', 'processing', 'ready', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "knowledgebase" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"metadata_model_id" text,
	"index_status" text DEFAULT 'ready' NOT NULL,
	"last_indexed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "kb_knowledgebase_index_status_check" CHECK ("knowledgebase"."index_status" in ('ready', 'stale', 'indexing'))
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_credential" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"server_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"token_type" text,
	"scope" text,
	"access_token_expires_at" timestamp,
	"client_information" text,
	"authorization_server_info" text,
	"code_verifier" text,
	"oauth_state" text,
	"state_expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_server" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"auth_type" text DEFAULT 'none' NOT NULL,
	"headers" text,
	"oauth_client_id" text,
	"oauth_client_secret" text,
	"oauth_scope" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"auto_approved_tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"blocked_tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_mcp_server_install" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"server_id" text NOT NULL,
	"headers" text,
	"oauth_client_id" text,
	"oauth_client_secret" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"auto_approved_tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"blocked_tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"global_prompt" text,
	"tools" text[],
	"skill_mode" text DEFAULT 'dynamic' NOT NULL,
	"skill_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"prompt_mode" text DEFAULT 'all' NOT NULL,
	"prompt_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"subagent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"knowledgebase_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompt" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"shortcut" text NOT NULL,
	"content" text NOT NULL,
	"project_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"agent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"display_name" text NOT NULL,
	"description" text NOT NULL,
	"content" text NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"project_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"agent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subagent_scratchpad" (
	"id" text PRIMARY KEY NOT NULL,
	"chat_id" text NOT NULL,
	"message_id" text NOT NULL,
	"file_path" text NOT NULL,
	"content" text NOT NULL,
	"written_by_role" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"global_system_prompt" text,
	"default_chat_model_id" text,
	"default_embedding_model_id" text,
	"default_kb_model_id" text,
	"memory_enabled" boolean DEFAULT true NOT NULL,
	"default_auto_approve" boolean DEFAULT false NOT NULL,
	"internal_tool_approvals" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "workflow" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"global_context" text,
	"model_id" text,
	"reasoning_effort" text,
	"tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"skill_mode" text DEFAULT 'dynamic' NOT NULL,
	"skill_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"knowledge_base_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"subagent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"requires_file_upload" boolean DEFAULT false NOT NULL,
	"canvas_config" jsonb DEFAULT '{"enabled":true,"allowedTypes":["markdown","spreadsheet","html","mermaid"],"defaultType":"any","sharedCanvas":true}'::jsonb NOT NULL,
	"approval_config" jsonb DEFAULT '{"defaultReviewGate":"none","toolApprovalMode":"auto","autoApprovedTools":[]}'::jsonb NOT NULL,
	"webhook_secret" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_edge" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"source_node_id" text NOT NULL,
	"target_node_id" text NOT NULL,
	"source_handle" text DEFAULT 'main' NOT NULL,
	"target_handle" text DEFAULT 'main' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_node" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"position" jsonb NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_run" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"user_id" text NOT NULL,
	"trigger_type" text DEFAULT 'manual' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"current_node_id" text,
	"dry_run" boolean DEFAULT false NOT NULL,
	"initial_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"node_states" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"context_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"input_attachment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"output_attachment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_translation" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"source_language" text NOT NULL,
	"target_language" text NOT NULL,
	"source_text" text DEFAULT '' NOT NULL,
	"translated_text" text DEFAULT '' NOT NULL,
	"model_id" text,
	"attachment_name" text,
	"attachment_type" text,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_provider_id_ai_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."ai_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_provider" ADD CONSTRAINT "ai_provider_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_workflow_run_id_workflow_run_id_fk" FOREIGN KEY ("workflow_run_id") REFERENCES "public"."workflow_run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_knowledgebase_id_knowledgebase_id_fk" FOREIGN KEY ("knowledgebase_id") REFERENCES "public"."knowledgebase"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document_relation" ADD CONSTRAINT "kb_document_relation_kb_id_knowledgebase_id_fk" FOREIGN KEY ("kb_id") REFERENCES "public"."knowledgebase"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document_relation" ADD CONSTRAINT "kb_document_relation_source_doc_id_kb_document_id_fk" FOREIGN KEY ("source_doc_id") REFERENCES "public"."kb_document"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document_relation" ADD CONSTRAINT "kb_document_relation_target_doc_id_kb_document_id_fk" FOREIGN KEY ("target_doc_id") REFERENCES "public"."kb_document"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document" ADD CONSTRAINT "kb_document_kb_id_knowledgebase_id_fk" FOREIGN KEY ("kb_id") REFERENCES "public"."knowledgebase"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document" ADD CONSTRAINT "kb_document_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledgebase" ADD CONSTRAINT "knowledgebase_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledgebase" ADD CONSTRAINT "knowledgebase_metadata_model_id_ai_model_id_fk" FOREIGN KEY ("metadata_model_id") REFERENCES "public"."ai_model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_credential" ADD CONSTRAINT "mcp_oauth_credential_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_credential" ADD CONSTRAINT "mcp_oauth_credential_server_id_mcp_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD CONSTRAINT "mcp_server_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_mcp_server_install" ADD CONSTRAINT "user_mcp_server_install_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_mcp_server_install" ADD CONSTRAINT "user_mcp_server_install_server_id_mcp_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_knowledgebase_id_knowledgebase_id_fk" FOREIGN KEY ("knowledgebase_id") REFERENCES "public"."knowledgebase"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt" ADD CONSTRAINT "prompt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill" ADD CONSTRAINT "skill_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subagent_scratchpad" ADD CONSTRAINT "subagent_scratchpad_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory" ADD CONSTRAINT "user_memory_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_default_chat_model_id_ai_model_id_fk" FOREIGN KEY ("default_chat_model_id") REFERENCES "public"."ai_model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_default_embedding_model_id_ai_model_id_fk" FOREIGN KEY ("default_embedding_model_id") REFERENCES "public"."ai_model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_default_kb_model_id_ai_model_id_fk" FOREIGN KEY ("default_kb_model_id") REFERENCES "public"."ai_model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_edge" ADD CONSTRAINT "workflow_edge_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_edge" ADD CONSTRAINT "workflow_edge_source_node_id_workflow_node_id_fk" FOREIGN KEY ("source_node_id") REFERENCES "public"."workflow_node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_edge" ADD CONSTRAINT "workflow_edge_target_node_id_workflow_node_id_fk" FOREIGN KEY ("target_node_id") REFERENCES "public"."workflow_node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_node" ADD CONSTRAINT "workflow_node_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_translation" ADD CONSTRAINT "workflow_translation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_user_id_idx" ON "agent" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ai_model_provider_id_idx" ON "ai_model" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "ai_model_user_id_idx" ON "ai_model" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ai_model_user_id_model_type_idx" ON "ai_model" USING btree ("user_id","model_type");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_model_provider_id_model_id_idx" ON "ai_model" USING btree ("provider_id","model_id");--> statement-breakpoint
CREATE INDEX "ai_provider_user_id_idx" ON "ai_provider" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_provider_user_id_name_idx" ON "ai_provider" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "account_user_provider_idx" ON "account" USING btree ("user_id","provider_id");--> statement-breakpoint
CREATE UNIQUE INDEX "account_issuer_account_id_idx" ON "account" USING btree ("issuer","account_id");--> statement-breakpoint
CREATE INDEX "passkey_user_id_idx" ON "passkey" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "two_factor_user_id_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "attachment_message_id_idx" ON "attachment" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "attachment_workflow_run_id_idx" ON "attachment" USING btree ("workflow_run_id");--> statement-breakpoint
CREATE INDEX "attachment_user_id_idx" ON "attachment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "attachment_key_idx" ON "attachment" USING btree ("key");--> statement-breakpoint
CREATE INDEX "chat_user_id_idx" ON "chat" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "chat_workflow_id_idx" ON "chat" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "chat_user_id_workflow_id_updated_at_idx" ON "chat" USING btree ("user_id","workflow_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "message_chat_id_created_at_idx" ON "message" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "kb_doc_rel_edge_idx" ON "kb_document_relation" USING btree ("source_doc_id","target_doc_id","relation_type");--> statement-breakpoint
CREATE INDEX "kb_doc_rel_kb_id_idx" ON "kb_document_relation" USING btree ("kb_id");--> statement-breakpoint
CREATE INDEX "kb_doc_rel_target_idx" ON "kb_document_relation" USING btree ("target_doc_id");--> statement-breakpoint
CREATE INDEX "kb_document_kb_id_idx" ON "kb_document" USING btree ("kb_id");--> statement-breakpoint
CREATE INDEX "kb_document_kb_id_status_idx" ON "kb_document" USING btree ("kb_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "kb_document_s3_key_idx" ON "kb_document" USING btree ("s3_key");--> statement-breakpoint
CREATE INDEX "knowledgebase_user_id_idx" ON "knowledgebase" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_credential_user_server_idx" ON "mcp_oauth_credential" USING btree ("user_id","server_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_credential_state_idx" ON "mcp_oauth_credential" USING btree ("oauth_state");--> statement-breakpoint
CREATE INDEX "mcp_server_user_id_idx" ON "mcp_server" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_mcp_server_install_user_id_idx" ON "user_mcp_server_install" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_mcp_server_install_server_id_idx" ON "user_mcp_server_install" USING btree ("server_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_mcp_server_install_user_server_idx" ON "user_mcp_server_install" USING btree ("user_id","server_id");--> statement-breakpoint
CREATE INDEX "project_user_id_idx" ON "project" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "prompt_user_id_idx" ON "prompt" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "skill_user_id_idx" ON "skill" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_user_id_name_idx" ON "skill" USING btree ("user_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "subagent_scratchpad_msg_filepath_idx" ON "subagent_scratchpad" USING btree ("message_id","file_path");--> statement-breakpoint
CREATE INDEX "subagent_scratchpad_chat_msg_idx" ON "subagent_scratchpad" USING btree ("chat_id","message_id");--> statement-breakpoint
CREATE INDEX "user_memory_user_id_idx" ON "user_memory" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_memory_user_id_updated_at_idx" ON "user_memory" USING btree ("user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "user_memory_user_id_lower_content_idx" ON "user_memory" USING btree ("user_id",lower("content"));--> statement-breakpoint
CREATE INDEX "workflow_user_id_idx" ON "workflow" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "workflow_edge_workflow_id_idx" ON "workflow_edge" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "workflow_node_workflow_id_idx" ON "workflow_node" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "workflow_run_workflow_id_idx" ON "workflow_run" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "workflow_run_user_id_idx" ON "workflow_run" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "workflow_run_workflow_id_user_id_created_at_idx" ON "workflow_run" USING btree ("workflow_id","user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "workflow_translation_user_id_idx" ON "workflow_translation" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "workflow_translation_user_id_created_at_idx" ON "workflow_translation" USING btree ("user_id","created_at" DESC NULLS LAST);