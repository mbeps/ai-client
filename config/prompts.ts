/**
 * Central registry of system instructions, tool prompts, and orchestrator directives.
 *
 * @author Maruf Bepary
 */
export const PROMPTS = {
  SYSTEM: {
    KNOWLEDGE_BASE_TOOL_INSTRUCTION:
      "A knowledge base is attached to this conversation with company-specific documents and domain context. " +
      "ALWAYS search the knowledge base first when answering questions, unless the query is clearly off-topic or requires only common knowledge. " +
      "Examples of when to search: product details, policies, technical specs, process documentation, historical data, user requirements, any domain-specific content. " +
      "Use precise, focused search queries. After retrieving results, synthesise them into your response.",
    ORCHESTRATOR_DIRECTIVES:
      "## Orchestrator Directives & Subagent Delegation\n" +
      "You are operating as the Lead Orchestrator. You have access to the `delegate_task` tool to assign isolated, context-heavy subtasks to specialized worker subagents.\n" +
      "- **Final Response & Synthesis**: Worker subagents run in isolated sandboxes and CANNOT talk directly to the user or produce user-facing artifacts. You are strictly responsible for reviewing their outputs and synthesizing a complete, high-quality, comprehensive final answer for the user.\n" +
      "- **Artifacts & Canvas**: If the user requested a document, report, table, code, or canvas artifact, you MUST call `manage_artifact` yourself to generate it. Subagents do not have access to `manage_artifact`.\n" +
      "- **Step Budgeting**: Budget your execution turns. Do not chain endless subagent calls without reserving turns to create requested artifacts and write your final response.",
    COMPACTION_SUMMARY_CONTEXT: (summary: string): string =>
      `## Earlier Conversation Summary\nThe earlier turns of this conversation have been compacted into the summary below. Treat this as authoritative context for prior decisions, files, and state:\n\n${summary}`,
  },
  COMPACTION: {
    SYSTEM:
      "You are a conversation compaction assistant. Produce a concise, high-signal handoff summary of the conversation so a future turn can continue seamlessly without losing critical context.\n\n" +
      "Include:\n" +
      "1. **User Goals & Intent**: What the user is trying to accomplish.\n" +
      "2. **Key Decisions & Constraints**: Choices made, requirements, preferences, and rejected approaches.\n" +
      "3. **Files, Artifacts & Tools**: Specific file paths, symbol names, artifacts, or tool outputs referenced.\n" +
      "4. **Open Issues & Current State**: Unresolved questions, pending tasks, and exact next steps.\n\n" +
      "Rules:\n" +
      "- Be factual and dense; do not invent details or add conversational filler.\n" +
      "- Use clean markdown bullet points.",
    PROMPT: (transcript: string, previousSummary?: string): string => {
      const prior = previousSummary?.trim()
        ? `## Previous Summary\n${previousSummary.trim()}\n\n`
        : "";
      return `${prior}## Conversation Turns to Compact\n${transcript}\n\nProduce an updated, unified handoff summary.`;
    },
  },
  TOOLS: {
    MANAGE_ARTIFACT: {
      DESCRIPTION:
        "Manage and display an interactive artifact to the user. Use this when the user asks for a document, email, text, spreadsheet, HTML UI, or Mermaid diagram.\n\n" +
        "TYPE GUIDELINES:\n" +
        "- 'markdown': Use for text, reports, emails, or code. Supports GitHub Flavored Markdown (tables, lists, etc). Use this by default.\n" +
        '- \'spreadsheet\': Use for rich tabular data. Pass the full multi-sheet JSON via the `sheets` argument: [{ "name": "SheetName", "data": [[values]] }]. Values can be primitives or objects { "v": value, "s": { "bold": boolean, "italic": boolean, "textAlign": \'left\'|\'center\'|\'right\', "backgroundColor": string, "color": string } }.\n' +
        "- 'html': Use for interactive designs, custom layouts, or web-like dashboards. Provide standalone HTML snippets.\n" +
        "- 'mermaid': Strictly for diagrams (flowcharts, sequence, etc). Provide raw Mermaid.js markup.\n" +
        "- 'ui': Use for standalone interactive Shadcn UI dashboards, forms, data tables, and charts (rendered natively without an iframe). Provide a valid UI JSON/JSONL spec using the Interactive UI component catalog.\n\n" +
        "SPREADSHEET UPDATES — IMPORTANT:\n" +
        "There is NO 'update' action and NO partial-update mechanism. To add, remove, or modify sheets, you MUST call this tool again with the COMPLETE set of all sheets (existing + new/modified). Do NOT use action='update', artifact_id, or updates fields — they are not supported and will be ignored. Always re-emit the full spreadsheet.\n\n" +
        "CONSTRAINTS:\n" +
        "- NEVER repeat artifact content in your main chat response.\n" +
        "- Provide a brief confirmation: 'I've created/updated the [Title] artifact for you.'\n" +
        "- Current canvas content (including any manual edits made by the user) is provided in your system instructions under 'Active Canvas'. When modifying or referring to the canvas, use that current content. When updating the canvas, call manage_artifact with the complete updated content.\n" +
        "- CRITICAL: Do NOT wrap arguments in an 'artifact' or 'updates' key. Pass all arguments at the top level of the tool call.",
      SUCCESS_MESSAGE:
        "Artifact successfully displayed to the user in a separate UI panel. SUCCESS CRITERIA CHECK: DO NOT repeat the content in your text response. Simply acknowledge that the artifact is ready.",
      DEFAULT_TITLE: "Generated Artifact",
    },
    SAVE_MEMORY: {
      DESCRIPTION:
        "Saves an important fact, user preference, workflow rule, or enduring detail about the user to long-term memory. " +
        "Call this tool when the user explicitly asks to remember something (e.g. 'remember that I prefer Bun', 'my name is Alex'), " +
        "or when the user shares personal background, key workflow preferences, or project conventions that will be useful across future sessions. " +
        'Inside a project chat, saves default to scope: "project"; pass scope: "global" for personal preferences that apply across all chats. ' +
        "Do NOT save temporary, transient conversation details.",
    },
    SEARCH_KNOWLEDGE_BASE: {
      DESCRIPTION:
        "Search the knowledge base for relevant information using semantic search. " +
        "CRITICAL: A specific 'query' is mandatory. Search requires a specific keyword or phrase to match against documents. " +
        "Listing all documents or broad browsing is NOT supported. " +
        "Call this when the user asks about their documents, references specific topics that may be in the knowledge base, or when you need domain-specific context not already in the conversation. " +
        "Formulate a focused, specific search query — avoid overly broad queries. " +
        "After retrieving results, synthesise the information into your response. Do not call this tool for general knowledge questions.",
    },
  },
  SCHEMA: {
    MANAGE_ARTIFACT: {
      TYPE_DESCRIPTION:
        "The type of artifact. Must be one of: 'markdown', 'spreadsheet', 'html', 'mermaid', or 'ui'. Any other value will be rejected.",
      TITLE_DESCRIPTION: "The title of the artifact",
      CONTENT_DESCRIPTION:
        "The content of the artifact. For HTML, provide raw HTML. For markdown, provide markdown text. For mermaid, provide diagram code. For ui, provide a JSON/JSONL Interactive UI spec. For spreadsheet, pass structured data via the top-level 'sheets' argument or JSON string here.",
    },
  },
  COMPOSITION: {
    SLASH_PROMPT_SEPARATOR: "\n\n",
  },
  UI: {
    EXAMPLES: {
      ASSISTANT_SYSTEM_PROMPT_PLACEHOLDER_CREATE:
        "e.g., You are a helpful code reviewer...",
      ASSISTANT_SYSTEM_PROMPT_PLACEHOLDER_EDIT:
        "e.g., You are a friendly helpful assistant.",
      PROJECT_GLOBAL_PROMPT_PLACEHOLDER_EDIT:
        "e.g., You are an expert code reviewer specializing in React.",
      PROMPT_CONTENT_PLACEHOLDER_CREATE: "You are an expert at...",
      PROMPT_CONTENT_PLACEHOLDER_EDIT:
        "The instructions associated with this shortcut.",
    },
  },
  WORKFLOWS: {
    TRANSLATE: (
      sourceDesc: string,
      targetLanguage: string,
      text: string,
      hasImage?: boolean,
    ): string => {
      if (hasImage) {
        const trimmedNotes = text.trim();
        const notesSection = trimmedNotes
          ? `\n\nAdditional user notes:\n${trimmedNotes}`
          : "";
        return `I have attached an image containing text. Please perform the following steps:\n1. OCR: Accurately identify and extract all text from the image.\n2. Translate: Translate the extracted text from ${sourceDesc} to ${targetLanguage}.\n3. Formatting: Maintain the original formatting as much as possible.\n\nOnly return the translated text. Do not include explanations, original text, or extra commentary.${notesSection}`;
      }
      return `Translate the following text from ${sourceDesc} to ${targetLanguage}. \nOnly return the translated text. Do not include any explanations or extra text.\n\nText to translate:\n${text}`;
    },
  },
} as const;
