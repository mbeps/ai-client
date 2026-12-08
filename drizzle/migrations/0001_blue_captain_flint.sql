UPDATE "workflow"
SET "tools" = ARRAY(
  SELECT DISTINCT CASE
    WHEN t LIKE 'internal:%' AND t NOT LIKE 'internal:tool:%'
      THEN 'internal:tool:' || substring(t FROM length('internal:') + 1)
    ELSE t
  END
  FROM unnest("tools") AS t
)
WHERE EXISTS (
  SELECT 1 FROM unnest("tools") AS t
  WHERE t LIKE 'internal:%' AND t NOT LIKE 'internal:tool:%'
);
--> statement-breakpoint
ALTER TABLE "attachment" DROP CONSTRAINT "attachment_workflow_run_id_workflow_run_id_fk";
--> statement-breakpoint
DROP INDEX "ai_model_provider_id_idx";--> statement-breakpoint
DROP INDEX "ai_model_user_id_idx";--> statement-breakpoint
DROP INDEX "ai_provider_user_id_idx";--> statement-breakpoint
DROP INDEX "chat_user_id_idx";--> statement-breakpoint
DROP INDEX "kb_document_kb_id_idx";--> statement-breakpoint
DROP INDEX "user_mcp_server_install_user_id_idx";--> statement-breakpoint
DROP INDEX "skill_user_id_idx";--> statement-breakpoint
DROP INDEX "user_memory_user_id_idx";--> statement-breakpoint
DROP INDEX "workflow_run_workflow_id_idx";--> statement-breakpoint
DROP INDEX "workflow_translation_user_id_idx";--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_workflow_run_id_workflow_run_id_fk" FOREIGN KEY ("workflow_run_id") REFERENCES "public"."workflow_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_project_id_idx" ON "chat" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "chat_knowledgebase_id_idx" ON "chat" USING btree ("knowledgebase_id");--> statement-breakpoint
CREATE INDEX "chat_agent_id_idx" ON "chat" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "kb_document_user_id_idx" ON "kb_document" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "knowledgebase_metadata_model_id_idx" ON "knowledgebase" USING btree ("metadata_model_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_credential_server_id_idx" ON "mcp_oauth_credential" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "project_knowledgebase_id_idx" ON "project" USING btree ("knowledgebase_id");--> statement-breakpoint
CREATE INDEX "user_settings_default_chat_model_id_idx" ON "user_settings" USING btree ("default_chat_model_id");--> statement-breakpoint
CREATE INDEX "user_settings_default_embedding_model_id_idx" ON "user_settings" USING btree ("default_embedding_model_id");--> statement-breakpoint
CREATE INDEX "user_settings_default_kb_model_id_idx" ON "user_settings" USING btree ("default_kb_model_id");--> statement-breakpoint
CREATE INDEX "workflow_edge_source_target_idx" ON "workflow_edge" USING btree ("source_node_id","target_node_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_edge_unique_tuple_idx" ON "workflow_edge" USING btree ("workflow_id","source_node_id","target_node_id","source_handle","target_handle");--> statement-breakpoint
ALTER TABLE "agent" DROP COLUMN "avatar";--> statement-breakpoint
ALTER TABLE "workflow_translation" DROP COLUMN "attachment_name";--> statement-breakpoint
ALTER TABLE "workflow_translation" DROP COLUMN "attachment_type";--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_skill_mode_check" CHECK ("agent"."skill_mode" in ('dynamic', 'none', 'specific'));--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_prompt_mode_check" CHECK ("agent"."prompt_mode" in ('all', 'none', 'specific'));--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_context_window_check" CHECK ("ai_model"."context_window" > 0);--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_embedding_dimensions_check" CHECK ("ai_model"."embedding_dimensions" is null or "ai_model"."embedding_dimensions" > 0);--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_size_check" CHECK ("attachment"."size" >= 0);--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_role_check" CHECK ("message"."role" in ('user', 'assistant', 'system'));--> statement-breakpoint
ALTER TABLE "kb_document" ADD CONSTRAINT "kb_document_size_check" CHECK ("kb_document"."size" >= 0);--> statement-breakpoint
ALTER TABLE "kb_document" ADD CONSTRAINT "kb_document_chunk_count_check" CHECK ("kb_document"."chunk_count" >= 0);--> statement-breakpoint
ALTER TABLE "kb_document" ADD CONSTRAINT "kb_document_token_count_check" CHECK ("kb_document"."token_count" >= 0);--> statement-breakpoint
ALTER TABLE "mcp_server" ADD CONSTRAINT "mcp_server_auth_type_check" CHECK ("mcp_server"."auth_type" in ('none', 'headers', 'oauth'));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_skill_mode_check" CHECK ("project"."skill_mode" in ('dynamic', 'none', 'specific'));--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_prompt_mode_check" CHECK ("project"."prompt_mode" in ('all', 'none', 'specific'));--> statement-breakpoint
ALTER TABLE "subagent_scratchpad" ADD CONSTRAINT "subagent_scratchpad_version_check" CHECK ("subagent_scratchpad"."version" >= 1);--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_skill_mode_check" CHECK ("workflow"."skill_mode" in ('dynamic', 'none', 'specific'));--> statement-breakpoint
ALTER TABLE "workflow_edge" ADD CONSTRAINT "workflow_edge_no_self_loop_check" CHECK ("workflow_edge"."source_node_id" <> "workflow_edge"."target_node_id");--> statement-breakpoint
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_trigger_type_check" CHECK ("workflow_run"."trigger_type" in ('manual', 'webhook'));--> statement-breakpoint
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_status_check" CHECK ("workflow_run"."status" in ('pending', 'running', 'awaiting_review', 'awaiting_tool_approval', 'completed', 'failed'));--> statement-breakpoint
ALTER TABLE "workflow_translation" ADD CONSTRAINT "workflow_translation_status_check" CHECK ("workflow_translation"."status" in ('pending', 'translating', 'completed', 'failed'));