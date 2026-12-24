import type { FieldValues, UseFormReturn } from "react-hook-form";

/**
 * Props for McpHeadersAuthSection component.
 *
 * @template T - React Hook Form field values type
 * @author Maruf Bepary
 */
export interface McpHeadersAuthSectionProps<T extends FieldValues> {
  form: UseFormReturn<T>;
  inputClass?: string;
  headerPlaceholder?: string;
  styled?: boolean;
  isInstalled?: boolean;
  clearHeaders?: boolean;
  onClearHeadersChange?: (clear: boolean) => void;
}
