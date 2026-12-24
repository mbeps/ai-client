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
