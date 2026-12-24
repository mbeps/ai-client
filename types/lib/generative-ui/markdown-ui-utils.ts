export interface FenceSpan {
  lang: string;
  startLine: number;
  endLine: number | null;
}

export interface TrailingUnclosedGenerativeUIFence {
  /** 1-based line number of the opening fence, matching mdast/hast `node.position.start.line`. */
  startLine: number;
  body: string;
}
