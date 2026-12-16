import { describe, expect, it } from "vitest";
import {
  createKnowledgebaseSchema,
  deleteDocumentSchema,
  knowledgebaseSchema,
  updateKnowledgebaseSchema,
} from "@/schemas/knowledgebase/knowledgebase";

const id = "11111111-1111-4111-8111-111111111111";

describe("knowledge base schemas", () => {
  it("validates creation and partial updates", () => {
    expect(createKnowledgebaseSchema.safeParse({ name: "Notes" }).success).toBe(true);
    expect(createKnowledgebaseSchema.safeParse({ name: "" }).success).toBe(false);
    expect(updateKnowledgebaseSchema.parse({ metadataModelId: null })).toEqual({ metadataModelId: null });
    expect(updateKnowledgebaseSchema.safeParse({ metadataModelId: "invalid" }).success).toBe(false);
  });

  it("requires a valid document ID for deletion", () => {
    expect(deleteDocumentSchema.safeParse({ documentId: id }).success).toBe(true);
    expect(deleteDocumentSchema.safeParse({ documentId: "invalid" }).success).toBe(false);
  });

  it("validates persisted knowledge base status and counts", () => {
    const row = { id, userId: "user", name: "Notes", documentCount: 0, indexStatus: "ready", createdAt: new Date(), updatedAt: new Date() };
    expect(knowledgebaseSchema.safeParse(row).success).toBe(true);
    expect(knowledgebaseSchema.safeParse({ ...row, documentCount: -1 }).success).toBe(false);
    expect(knowledgebaseSchema.safeParse({ ...row, indexStatus: "unknown" }).success).toBe(false);
  });
});
