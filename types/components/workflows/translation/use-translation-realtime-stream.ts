/**
 * Represents use translation realtime stream params.
 *
 * @author Maruf Bepary
 */
export interface UseTranslationRealtimeStreamParams {
  activeTranslationId: string | null;
  isLoading: boolean;
  setTranslatedText: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: (loading: boolean) => void;
}
