import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { redactUrlCredentials } from "@/lib/workflows/redact-url-credentials";
import type { WorkflowNode } from "@/types/workflows/workflow";

/**
 * Redacts owner-only secrets from a workflow record and optional DAG nodes
 * before returning them to non-owner callers.
 *
 * When `isOwner` is false:
 * - `webhookSecret` is nulled out
 * - `http_request` node header values are replaced with `REDACTED_HEADER_VALUE`
 *   while preserving header keys so unrelated graph edits can round-trip safely
 */
export function redactWorkflowForRole<
  TWorkflow extends { webhookSecret?: string | null },
>(
  workflowRow: TWorkflow,
  isOwner: boolean,
  nodes: WorkflowNode[],
): { workflow: TWorkflow; nodes: WorkflowNode[] };
export function redactWorkflowForRole<
  TWorkflow extends { webhookSecret?: string | null },
>(
  workflowRow: TWorkflow,
  isOwner: boolean,
): { workflow: TWorkflow; nodes: undefined };
export function redactWorkflowForRole<
  TWorkflow extends { webhookSecret?: string | null },
>(
  workflowRow: TWorkflow,
  isOwner: boolean,
  nodes?: WorkflowNode[],
): { workflow: TWorkflow; nodes: WorkflowNode[] | undefined } {
  if (isOwner) {
    return { workflow: workflowRow, nodes };
  }

  const redactedWorkflow: TWorkflow = {
    ...workflowRow,
    webhookSecret: null,
  };

  if (!nodes) {
    return { workflow: redactedWorkflow, nodes: undefined };
  }

  const redactedNodes = nodes.map((node) => {
    if (node.data.kind !== "http_request") {
      return node;
    }
    const redactedUrl = redactUrlCredentials(node.data.url);
    if (node.data.headers.length === 0 && redactedUrl === node.data.url) {
      return node;
    }
    return {
      ...node,
      data: {
        ...node.data,
        url: redactedUrl,
        headers: node.data.headers.map((header) => ({
          key: header.key,
          value: REDACTED_HEADER_VALUE,
        })),
      },
    };
  });

  return { workflow: redactedWorkflow, nodes: redactedNodes };
}
