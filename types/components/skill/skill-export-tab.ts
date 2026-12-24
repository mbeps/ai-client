/**
 * Props for the SkillExportTab component.
 *
 * @author Maruf Bepary
 */
export interface SkillExportTabProps {
  onExport: () => Promise<void> | void;
  isExporting: boolean;
  onExportJson?: () => Promise<void> | void;
  isExportingJson?: boolean;
  skillName: string;
}
