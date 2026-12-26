import { notFound } from "next/navigation";
import { getUiTemplateById } from "@/actions/ui-templates/ui-template-actions";
import { UiTemplateDetailView } from "@/components/settings/ui-template-detail-view";
import { PageContainer } from "@/components/shared/page-container";

/** Route props for the interactive UI template detail page. */
interface UiTemplateDetailPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Dedicated detail page for editing, previewing, and deleting a saved UI template.
 * Route: /settings/interactive-ui/[id].
 */
export default async function UiTemplateDetailPage({
  params,
}: UiTemplateDetailPageProps) {
  const { id } = await params;
  const result = await getUiTemplateById(id);

  if (!result.ok || !result.value) {
    notFound();
  }

  return (
    <PageContainer>
      <UiTemplateDetailView template={result.value} />
    </PageContainer>
  );
}
