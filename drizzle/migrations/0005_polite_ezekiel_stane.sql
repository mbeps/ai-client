DROP INDEX "account_user_id_idx";--> statement-breakpoint
DROP INDEX "workflow_edge_workflow_id_idx";--> statement-breakpoint
CREATE INDEX "message_author_user_id_idx" ON "message" USING btree ("author_user_id") WHERE "message"."author_user_id" is not null;--> statement-breakpoint
CREATE INDEX "workflow_edge_target_node_id_idx" ON "workflow_edge" USING btree ("target_node_id");--> statement-breakpoint
UPDATE "mcp_server" SET "headers" = NULL WHERE "headers" = '{}' AND "auth_type" = 'none';--> statement-breakpoint
UPDATE "user_mcp_server_install" SET "headers" = NULL WHERE "headers" = '{}';