/** Line span describing a fenced code block inside markdown content. */
export interface FenceSpan {
  lang: string;
  startLine: number;
  endLine: number | null;
}

/** Trailing unclosed generative UI fence extracted during streaming markdown rendering. */
export interface TrailingUnclosedGenerativeUIFence {
  /** 1-based line number of the opening fence, matching mdast/hast `node.position.start.line`. */
  startLine: number;
  body: string;
}
