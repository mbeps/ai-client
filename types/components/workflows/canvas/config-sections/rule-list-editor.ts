import type { ReactNode } from "react";
import type { IfConditionRule } from "@/types/workflows/workflow";

/** Props for {@link RuleListEditor}. */
export interface RuleListEditorProps {
  label: string;
  rules: IfConditionRule[];
  defaultLeftTemplate?: string;
  leftPlaceholder: string;
  emptyHint: ReactNode;
  onChange: (rules: IfConditionRule[]) => void;
}
