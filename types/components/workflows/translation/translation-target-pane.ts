/**
 * Represents translation target pane props.
 *
 * @author Maruf Bepary
 */
export interface TranslationTargetPaneProps {
  translatedText: string;
  isLoading: boolean;
  isCopied: boolean;
  onCopy: () => void;
}
