import type { KB_RELATION_TYPES } from "@/config/knowledgebase";

/** Supported relationship type between knowledge base documents. */
export type KbRelationType = (typeof KB_RELATION_TYPES)[number];
