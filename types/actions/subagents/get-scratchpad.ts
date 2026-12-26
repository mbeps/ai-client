/** Virtual file entry stored in a subagent scratchpad. */
export type ScratchpadFile = {
  id: string;
  filePath: string;
  content: string;
  writtenByRole: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};
