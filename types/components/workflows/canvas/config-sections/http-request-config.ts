import type { HttpRequestNodeData } from "@/types/workflows/workflow";

/** Props for {@link HttpRequestConfig}. */
export interface HttpRequestConfigProps {
  data: HttpRequestNodeData;
  onChange: (updates: Partial<HttpRequestNodeData>) => void;
}
