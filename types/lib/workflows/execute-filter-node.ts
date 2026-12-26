/** Result of evaluating a workflow filter node against its input items. */
export interface FilterExecutionResult {
  items: unknown[];
  excluded: unknown[];
  count: number;
  totalCount: number;
  reasoning: string;
  activeHandles: string[];
}
