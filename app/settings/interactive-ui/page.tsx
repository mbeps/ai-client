import { Suspense } from "react";
import { InteractiveUiCatalog } from "@/components/settings/interactive-ui-catalog";
import { PageContainer } from "@/components/shared/page-container";
import {
  getInteractiveUiActions,
  groupInteractiveUiByCategory,
} from "@/config/interactive-ui-catalog-meta";

/**
 * Interactive UI reference page — Server Component listing every component and
 * action registered in `generativeUICatalog` with lazy live previews.
 * Route: /settings/interactive-ui.
 */
export default async function InteractiveUiSettingsPage() {
  const groups = groupInteractiveUiByCategory();
  const actions = getInteractiveUiActions();

  return (
    <PageContainer className="space-y-8">
      <Suspense fallback={null}>
        <InteractiveUiCatalog groups={groups} actions={actions} />
      </Suspense>
    </PageContainer>
  );
}
