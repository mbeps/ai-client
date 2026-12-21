"use client";

import type { Block } from "@blocknote/core";
import { useEffect, useRef, useState } from "react";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "shared", "markdown-tab-editor"]);

import "@blocknote/core/fonts/inter.css";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { useCreateBlockNote } from "@blocknote/react";
import { Code2, Eye, Loader2, Sparkles } from "lucide-react";
import { useTheme } from "next-themes";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Props for MarkdownTabEditor component.
 * Supports 3 integrated tabs: Rich Text (BlockNote), Raw Text, and Markdown Preview.
 *
 * @author Maruf Bepary
 */
export interface MarkdownTabEditorProps {
  /** Current markdown text value */
  value: string;
  /** Callback fired when content changes in Raw or Rich Text mode */
  onChange: (value: string) => void;
  /** Placeholder text for Raw and Rich Text modes */
  placeholder?: string;
  /** Additional container className */
  className?: string;
  /** Additional textarea className */
  textareaClassName?: string;
  /** Minimum height class (e.g. "min-h-[280px]") */
  minHeight?: string;
  /** Maximum height class (e.g. "max-h-[600px]") */
  maxHeight?: string;
  /** Disabled state */
  disabled?: boolean;
  /** Default active tab: "rich" (default), "raw", or "preview" (accepts "blocknote" as alias) */
  defaultTab?: "rich" | "raw" | "preview" | "blocknote";
  /** Optional ref forwarded to raw textarea */
  textareaRef?: React.Ref<HTMLTextAreaElement>;
}

/**
 * Inner editor component using BlockNote.
 * Converts blocks to markdown lossy on change and debounces calls to `onChange`.
 * Synchronizes external markdown content updates into the BlockNote editor.
 * Flushes pending markdown on unmount.
 *
 * @param blocks - Initial BlockNote blocks parsed from markdown
 * @param content - Current external markdown string
 * @param onChange - Callback to update parent markdown state
 * @param disabled - Whether editing is disabled
 */
function InnerBlockNoteEditor({
  blocks,
  parsedContent,
  content,
  onChange,
  disabled,
}: {
  blocks: Block[];
  parsedContent: string;
  content: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const editor = useCreateBlockNote({
    initialContent: blocks.length > 0 ? blocks : undefined,
  });

  const { resolvedTheme } = useTheme();
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const latestMarkdownRef = useRef<string | null>(parsedContent);
  const pendingBlocksRef = useRef<Block[] | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (pendingBlocksRef.current !== null) {
        const blocksToFlush = pendingBlocksRef.current;
        pendingBlocksRef.current = null;
        try {
          const result = editor.blocksToMarkdownLossy(blocksToFlush);
          if (typeof result === "string") {
            latestMarkdownRef.current = result;
            onChangeRef.current(result);
          } else {
            void Promise.resolve(result).then((md) => {
              if (typeof md === "string") {
                latestMarkdownRef.current = md;
                onChangeRef.current(md);
              }
            });
          }
        } catch (err) {
          log.error("Failed to flush BlockNote blocks on unmount", {
            error: err,
          });
        }
      }
    };
  }, [editor]);

  // Synchronize external markdown updates into the active BlockNote document
  useEffect(() => {
    if (latestMarkdownRef.current === content) {
      return;
    }
    latestMarkdownRef.current = content;

    let cancelled = false;

    async function syncExternalContent() {
      try {
        const parsed = await editor.tryParseMarkdownToBlocks(content);
        if (!cancelled) {
          const nextBlocks =
            parsed.length > 0
              ? parsed
              : ([{ type: "paragraph", content: [] }] as unknown as Block[]);
          editor.replaceBlocks(editor.document, nextBlocks);
        }
      } catch (err) {
        log.error("Failed to synchronize external markdown into BlockNote", {
          error: err,
        });
      }
    }

    syncExternalContent();
    return () => {
      cancelled = true;
    };
  }, [content, editor]);

  return (
    <div className="bg-card h-full w-full overflow-y-auto px-2 py-3">
      <BlockNoteView
        editor={editor}
        editable={!disabled}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        onChange={() => {
          pendingBlocksRef.current = editor.document;
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(async () => {
            timerRef.current = null;
            try {
              const markdown = await editor.blocksToMarkdownLossy(
                editor.document,
              );
              if (!mountedRef.current) return;
              latestMarkdownRef.current = markdown;
              pendingBlocksRef.current = null;
              onChangeRef.current(markdown);
            } catch (err) {
              log.error("Failed to serialize BlockNote blocks to markdown", {
                error: err,
              });
            }
          }, 300);
        }}
      />
    </div>
  );
}

/**
 * Client-only wrapper that asynchronously parses markdown content into BlockNote blocks on mount.
 *
 * @param content - Initial markdown string
 * @param onChange - Callback to update parent markdown state
 * @param disabled - Whether editing is disabled
 */
function BlockNoteTabContent({
  content,
  onChange,
  disabled,
}: {
  content: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [parsedState, setParsedState] = useState<{
    blocks: Block[];
    parsedContent: string;
  } | null>(null);
  const initialContentRef = useRef(content);

  useEffect(() => {
    let cancelled = false;

    async function parse() {
      try {
        const { BlockNoteEditor: BNEditor } = await import("@blocknote/core");
        const tempEditor = BNEditor.create();
        const blocks = await tempEditor.tryParseMarkdownToBlocks(
          initialContentRef.current,
        );
        if (!cancelled) {
          setParsedState({
            blocks,
            parsedContent: initialContentRef.current,
          });
        }
      } catch (err) {
        log.error("Failed to parse markdown to BlockNote blocks", {
          error: err,
        });
        if (!cancelled) {
          setParsedState({
            blocks: [],
            parsedContent: initialContentRef.current,
          });
        }
      }
    }

    parse();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!parsedState) {
    return (
      <div className="text-muted-foreground flex h-full min-h-[200px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <InnerBlockNoteEditor
      blocks={parsedState.blocks}
      parsedContent={parsedState.parsedContent}
      content={content}
      onChange={onChange}
      disabled={disabled}
    />
  );
}

/**
 * Integrated 3-tab Markdown editor component.
 * Features a unified toolbar header with borderless integrated tab switches:
 * - Rich Text (interactive Notion-like visual block editor powered by BlockNote, default)
 * - Raw Text (direct monospace markdown textarea with comfortable edge spacing)
 * - Preview (rendered markdown with KaTeX and GFM typography)
 *
 * @author Maruf Bepary
 */
export function MarkdownTabEditor({
  value,
  onChange,
  placeholder,
  className,
  textareaClassName,
  minHeight = "min-h-[280px]",
  maxHeight = "max-h-[600px]",
  disabled = false,
  defaultTab = "rich",
  textareaRef,
}: MarkdownTabEditorProps) {
  // Normalize "blocknote" alias to "rich" for seamless backward compatibility
  const normalizedDefaultTab = defaultTab === "blocknote" ? "rich" : defaultTab;

  return (
    <div
      className={cn(
        "border-input bg-card focus-within:border-ring focus-within:ring-ring w-full overflow-hidden rounded-lg border shadow-2xs transition-colors focus-within:ring-1",
        className,
      )}
    >
      <Tabs defaultValue={normalizedDefaultTab} className="w-full">
        {/* Integrated Toolbar Header with Seamless Grey Background */}
        <div className="border-border/70 bg-muted/60 dark:bg-muted/30 flex items-center justify-between border-b px-3 py-2">
          <TabsList className="h-auto gap-1 border-0 bg-transparent p-0 shadow-none max-md:max-w-full max-md:justify-start max-md:overflow-x-auto">
            <TabsTrigger
              value="rich"
              className="text-muted-foreground hover:text-foreground data-[state=active]:bg-background data-[state=active]:text-foreground h-8 cursor-pointer gap-2 rounded-md border-0 border-transparent px-3.5 py-1.5 text-sm font-medium shadow-none transition-all data-[state=active]:border-0 data-[state=active]:border-transparent data-[state=active]:shadow-xs dark:data-[state=active]:border-transparent"
            >
              <Sparkles className="text-primary h-4 w-4" />
              <span>Rich Text</span>
            </TabsTrigger>
            <TabsTrigger
              value="raw"
              className="text-muted-foreground hover:text-foreground data-[state=active]:bg-background data-[state=active]:text-foreground h-8 cursor-pointer gap-2 rounded-md border-0 border-transparent px-3.5 py-1.5 text-sm font-medium shadow-none transition-all data-[state=active]:border-0 data-[state=active]:border-transparent data-[state=active]:shadow-xs dark:data-[state=active]:border-transparent"
            >
              <Code2 className="h-4 w-4" />
              <span>Raw Text</span>
            </TabsTrigger>
            <TabsTrigger
              value="preview"
              className="text-muted-foreground hover:text-foreground data-[state=active]:bg-background data-[state=active]:text-foreground h-8 cursor-pointer gap-2 rounded-md border-0 border-transparent px-3.5 py-1.5 text-sm font-medium shadow-none transition-all data-[state=active]:border-0 data-[state=active]:border-transparent data-[state=active]:shadow-xs dark:data-[state=active]:border-transparent"
            >
              <Eye className="h-4 w-4" />
              <span>Preview</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Tab Contents seamlessly integrated directly under the header */}
        <TabsContent value="rich" className="mt-0 focus-visible:outline-hidden">
          <div
            className={cn(
              "bg-card flex flex-col overflow-y-auto text-sm",
              minHeight,
              maxHeight,
            )}
          >
            <BlockNoteTabContent
              content={value}
              onChange={onChange}
              disabled={disabled}
            />
          </div>
        </TabsContent>

        <TabsContent value="raw" className="mt-0 focus-visible:outline-hidden">
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            disabled={disabled}
            className={cn(
              "w-full resize-y overflow-y-auto rounded-none border-0 bg-transparent px-6 py-4 font-mono text-sm leading-relaxed shadow-none focus:ring-0 focus-visible:ring-0 dark:bg-transparent",
              minHeight,
              maxHeight,
              textareaClassName,
            )}
          />
        </TabsContent>

        <TabsContent
          value="preview"
          className="mt-0 focus-visible:outline-hidden"
        >
          <div
            className={cn(
              "bg-card overflow-y-auto px-6 py-4 text-sm",
              minHeight,
              maxHeight,
            )}
          >
            {value.trim() ? (
              <MarkdownRenderer content={value} />
            ) : (
              <div className="text-muted-foreground flex h-full min-h-[160px] items-center justify-center text-sm italic">
                No markdown content to preview
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
