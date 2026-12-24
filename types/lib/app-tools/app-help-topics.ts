/** Output payload returned by `resolveAppHelp`. */
export interface AppHelpResponse {
  topic: string;
  title: string;
  route: string;
  guide: string;
  availableTopics: string[];
}
