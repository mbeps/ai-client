export interface FilterExecutionResult {
  items: unknown[];
  excluded: unknown[];
  count: number;
  totalCount: number;
  reasoning: string;
  activeHandles: string[];
}
