import type { Control, FieldValues, Path } from "react-hook-form";

/**
 * Props for McpOAuthAuthSection component.
 *
 * @template T - React Hook Form field values type
 * @author Maruf Bepary
 */
export interface McpOAuthAuthSectionProps<T extends FieldValues> {
  control: Control<FieldValues>;
  inputClass?: string;
  isInstalled?: boolean;
  serverId?: string;
  oauthConnected?: boolean;
  onOAuthConnect?: () => Promise<void> | void;
  onOAuthDisconnect?: () => Promise<void> | void;
  isOAuthConnecting?: boolean;
  isOAuthDisconnecting?: boolean;
  _fieldTypeWitness?: Path<T>;
}
