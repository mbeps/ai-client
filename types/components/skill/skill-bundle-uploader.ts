/**
 * Represents skill bundle uploader props.
 *
 * @author Maruf Bepary
 */
export interface SkillBundleUploaderProps {
  /** Callback fired when the selected skill file is submitted for import */
  onUpload: (file: File) => Promise<void> | void;
  /** Callback fired when cancellation is clicked */
  onCancel?: () => void;
  /** Whether the upload action is in progress */
  isUploading?: boolean;
}
