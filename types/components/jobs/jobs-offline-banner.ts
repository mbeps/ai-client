/**
 * Represents jobs offline banner props.
 *
 * @author Maruf Bepary
 */
export interface JobsOfflineBannerProps {
  offline: boolean;
  loading: boolean;
  onRetry: () => void;
}
