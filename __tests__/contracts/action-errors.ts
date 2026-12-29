// fallow-ignore-file unused-file -- Loaded by tsconfig.contracts.json, not the runtime graph.
import type { compactChat } from "@/actions/chats/compact-chat";
import type { getAttachmentArtifact } from "@/actions/attachments/get-attachment-artifact";
import type { createKnowledgebase } from "@/actions/knowledgebases/create-knowledgebase";
import type { listModels } from "@/actions/models/list-models";
import type { compactChatThread } from "@/lib/chat/compact-chat-thread";
import type { listModelsForUser } from "@/lib/providers/list-models-for-user";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";

type Codes<T> = Extract<T, { ok: false }> extends { error: { code: infer C } }
  ? C
  : never;
type GuardCodes =
  | "UNAUTHORIZED"
  | "STORAGE_LIMIT_EXCEEDED"
  | "INVALID_INPUT"
  | "CONFLICT"
  | "INTERNAL";
type Equal<A, B> = [A, B] extends [B, A] ? true : false;

const wrapped = defineAction(async () => ok(null));
const raw = defineAction(async () => ({ ok: true as const, value: undefined }));
const mixed = defineAction(async (allowed: boolean) =>
  allowed ? ok(false as const) : fail({ code: "FORBIDDEN", message: "Forbidden" }),
);
true satisfies Equal<Codes<Awaited<ReturnType<typeof wrapped>>>, GuardCodes>;
true satisfies Equal<Codes<Awaited<ReturnType<typeof raw>>>, GuardCodes>;
true satisfies Equal<
  Codes<Awaited<ReturnType<typeof mixed>>>,
  GuardCodes | "FORBIDDEN"
>;

// @ts-expect-error Unknown codes cannot enter application Results.
fail({ code: "UNKNOWN_CODE", message: "Unknown" });
// @ts-expect-error Masked errors need a correlation reference.
fail({ code: "INTERNAL", message: "Internal" });
// @ts-expect-error Malformed model errors need a count.
fail({ code: "MODEL_MALFORMED_ID", message: "Malformed models" });

async function verifyNarrowing() {
  const result = await wrapped();
  // @ts-expect-error A Result must be narrowed before reading its value.
  result.value;
  if (result.ok) result.value satisfies null;
  const empty = await raw();
  if (empty.ok) empty.value satisfies undefined;
  const denied = await mixed(true);
  if (denied.ok) denied.value satisfies false;
}

void verifyNarrowing;


true satisfies Equal<
  Codes<Awaited<ReturnType<typeof getAttachmentArtifact>>>,
  GuardCodes | "NOT_FOUND" | "INVALID_ARTIFACT_FORMAT" | "FILE_TOO_LARGE"
>;
true satisfies Equal<
  Codes<Awaited<ReturnType<typeof createKnowledgebase>>>,
  GuardCodes | "PROVIDER_KEY_CORRUPTED" | "PROVIDER_NOT_CONFIGURED"
>;
true satisfies Equal<
  Codes<Awaited<ReturnType<typeof compactChatThread>>>,
  "INVALID_INPUT" | "UPSTREAM_HTTP" | "CONFLICT" | "INTERNAL"
>;
true satisfies Equal<
  Codes<Awaited<ReturnType<typeof listModelsForUser>>>,
  "INVALID_INPUT" | "INTERNAL"
>;
true satisfies Equal<Codes<Awaited<ReturnType<typeof listModels>>>, GuardCodes>;


true satisfies Equal<
  Codes<Awaited<ReturnType<typeof compactChat>>>,
  GuardCodes | "RATE_LIMIT" | "NOT_FOUND" | "FORBIDDEN" | "PROVIDER_KEY_CORRUPTED" | "PROVIDER_NOT_CONFIGURED" | "UPSTREAM_HTTP"
>;

declare function emitChatEvent(event: import("@/types/chat/chat-stream-event").ChatStreamEvent): void;

// @ts-expect-error New producers must use a code from the shared error catalogue.
emitChatEvent({ type: "error", code: "ERROR", message: "Unknown failure" });
emitChatEvent({ type: "error", message: "Legacy message" });
