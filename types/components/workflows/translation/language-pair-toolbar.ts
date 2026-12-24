import type { LANGUAGES } from "@/config/languages";

/**
 * Represents language pair toolbar props.
 *
 * @author Maruf Bepary
 */
export interface LanguagePairToolbarProps {
  sourceLang: (typeof LANGUAGES)[0];
  targetLang: (typeof LANGUAGES)[0];
  sourceLangValue: string;
  onSourceLangChange: (val: string) => void;
  onTargetLangChange: (val: string) => void;
  onSwapLanguages: () => void;
}
