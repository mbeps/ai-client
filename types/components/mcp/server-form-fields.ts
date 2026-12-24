import type { FieldValues, UseFormReturn } from "react-hook-form";

/**
 * Props for ServerFormFields component.
 *
 * @interface ServerFormFieldsProps
 * @template T - React Hook Form field values type
 */
export interface ServerFormFieldsProps<T extends FieldValues> {
  /** React Hook Form instance managing form state. */
  form: UseFormReturn<T>;
  /** Apply bg-background and font-mono to inputs (edit form style). Default false. */
  styled?: boolean;
  /** Custom placeholder for the headers textarea. */
  headerPlaceholder?: string;
  /** Whether the server is an installed community tool (read-only name/url/isPublic). */
  isInstalled?: boolean;
  /** Whether to show the public server sharing toggle. Default true. */
  showPublicToggle?: boolean;
  /** ID of the server being edited, if already saved. */
  serverId?: string;
  /** Whether OAuth 2.1 is currently connected for the authenticated user. */
  oauthConnected?: boolean;
  /** Callback to initiate OAuth authorization flow. */
  onOAuthConnect?: () => Promise<void> | void;
  /** Callback to disconnect OAuth credentials. */
  onOAuthDisconnect?: () => Promise<void> | void;
  /** Whether OAuth connect action is pending. */
  isOAuthConnecting?: boolean;
  /** Whether OAuth disconnect action is pending. */
  isOAuthDisconnecting?: boolean;
  /** Whether to clear saved custom headers on installed servers. */
  clearHeaders?: boolean;
  /** Callback when clearHeaders toggle changes. */
  onClearHeadersChange?: (clear: boolean) => void;
}
