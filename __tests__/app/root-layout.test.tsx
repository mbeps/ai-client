import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RootLayout, { metadata } from "@/app/layout";
import { SITE_CONFIG } from "@/config/site";

vi.mock("@/app/globals.css", () => ({}));
vi.mock("next/font/google", () => ({
  Geist: vi.fn(() => ({ variable: "geist-sans" })),
  Geist_Mono: vi.fn(() => ({ variable: "geist-mono" })),
}));
vi.mock("nuqs/adapters/next/app", () => ({
  NuqsAdapter: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe("Root layout", () => {
  it("provides site metadata, document language and fonts around the page", () => {
    expect(metadata).toMatchObject({
      title: SITE_CONFIG.NAME,
      description: SITE_CONFIG.DESCRIPTION,
    });
    const View = render(
      <RootLayout>
        <main>Route content</main>
      </RootLayout>,
      {
        container: document,
      },
    );
    try {
      expect(document.documentElement).toHaveAttribute("lang", "en");
      expect(document.body).toHaveClass("geist-sans", "geist-mono");
      expect(screen.getByRole("main")).toHaveTextContent("Route content");
    } finally {
      View.unmount();
    }
  });
});
