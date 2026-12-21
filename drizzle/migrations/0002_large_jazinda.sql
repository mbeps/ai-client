ALTER TABLE "chat" ADD COLUMN "forked_from_chat_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "forked_from_message_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "fork_point_message_id" text;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "fork_group_id" text;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "always_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_mcp_server_install" ADD COLUMN "always_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_forked_from_chat_id_chat_id_fk" FOREIGN KEY ("forked_from_chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_forked_from_chat_id_idx" ON "chat" USING btree ("forked_from_chat_id");--> statement-breakpoint
CREATE INDEX "chat_fork_group_id_idx" ON "chat" USING btree ("fork_group_id");