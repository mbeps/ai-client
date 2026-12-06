import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
  SidebarTabsTrigger,
} from "@/components/shared/sidebar-tabs";

describe("SidebarTabs", () => {
  it("applies min-w-0 and w-full to SidebarTabs and SidebarTabsContent to prevent flex-row-reverse overflow", () => {
    render(
      <SidebarTabs defaultValue="models">
        <SidebarTabsList>
          <SidebarTabsTrigger value="models">Models</SidebarTabsTrigger>
        </SidebarTabsList>
        <SidebarTabsContent value="models" className="space-y-4">
          <div>Wide Table Content</div>
        </SidebarTabsContent>
      </SidebarTabs>,
    );

    const content = screen
      .getByText("Wide Table Content")
      .closest("[data-slot='tabs-content']");
    const root = content?.closest("[data-slot='tabs']");

    expect(root).toHaveClass("w-full", "min-w-0", "md:flex-row-reverse");
    expect(content).toHaveClass("flex-1", "w-full", "min-w-0", "space-y-4");
  });
});
