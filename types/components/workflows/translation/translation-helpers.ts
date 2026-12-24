import type { WorkflowTranslation } from "@/types/db/workflow-schema";

/**
 * Represents translation language swap setters.
 *
 * @author Maruf Bepary
 */
export interface TranslationLanguageSwapSetters {
  setSourceLangValue: (val: string) => void;
  setTargetLangValue: (val: string) => void;
  setSourceText: (text: string) => void;
  setTranslatedText: (text: string) => void;
}

/**
 * Represents realtime translation event.
 *
 * @author Maruf Bepary
 */
export interface RealtimeTranslationEvent {
  type: string;
  text?: string;
  translatedText?: string;
  message?: string;
}

/**
 * Represents latest translation.
 *
 * @author Maruf Bepary
 */
export type LatestTranslation = WorkflowTranslation;

/**
 * Represents translation hydration setters.
 *
 * @author Maruf Bepary
 */
export interface TranslationHydrationSetters {
  setActiveTranslationId: (id: string | null) => void;
  setSourceText: React.Dispatch<React.SetStateAction<string>>;
  setTranslatedText: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: (loading: boolean) => void;
  setSourceLangValue: (val: string) => void;
  setTargetLangValue: (val: string) => void;
  setModelId: (val: string) => void;
}
