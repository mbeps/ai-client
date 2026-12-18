import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorPage } from "@/components/shared/error-page";
const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    error: mockLogError,
  }),
}));

describe("ErrorPage", () => {
  it("renders heading and error message, logging Page error", () => {
    const error = new Error("Test explosion");
    const reset = vi.fn();

    render(
      <ErrorPage
        error={error}
        reset={reset}
        heading="Something went wrong"
        fallbackDescription="An unexpected error occurred."
        linkHref="/"
        linkLabel="Go home"
      />,
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText("Test explosion")).toBeInTheDocument();
    expect(mockLogError).toHaveBeenCalledWith("Page error", { error });
    expect(mockLogError).not.toHaveBeenCalledWith(
      "Knowledgebase error",
      expect.anything(),
    );

    const tryAgainButton = screen.getByRole("button", { name: /try again/i });
    expect(tryAgainButton).toBeInTheDocument();
    fireEvent.click(tryAgainButton);
    expect(reset).toHaveBeenCalledOnce();
  });

  it("omits the error ID when a digest field is present but empty", () => {
    render(
      <ErrorPage
        error={Object.assign(new Error("Test failure"), { digest: undefined })}
        reset={vi.fn()}
        heading="Something went wrong"
        fallbackDescription="Fallback message"
        linkHref="/"
        linkLabel="Go home"
      />,
    );
    expect(screen.getByText("Test failure")).toBeVisible();
    expect(screen.queryByText(/error id:/i)).not.toBeInTheDocument();
  });

  it("handles ChunkLoadError by providing reload functionality", () => {
    const chunkError = new Error(
      "Failed to load chunk /_next/static/chunks/1gopbg2mqb8si.js from module 480609",
    );
    chunkError.name = "ChunkLoadError";
    const reset = vi.fn();

    const reloadMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { reload: reloadMock },
    });

    render(
      <ErrorPage
        error={chunkError}
        reset={reset}
        heading="Something went wrong"
        fallbackDescription="An unexpected error occurred."
        linkHref="/"
        linkLabel="Go home"
      />,
    );

    const reloadButton = screen.getByRole("button", { name: /reload page/i });
    expect(reloadButton).toBeInTheDocument();
    fireEvent.click(reloadButton);
    expect(reloadMock).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
  });

  it("handles non-Error values gracefully and renders native anchor when useNativeLink is true", () => {
    const reset = vi.fn();

    render(
      <ErrorPage
        error={"plain string error" as unknown as Error}
        reset={reset}
        heading="Something went wrong"
        fallbackDescription="Fallback message"
        linkHref="/home"
        linkLabel="Go home"
        useNativeLink
      />,
    );

    expect(screen.getByText("Fallback message")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /go home/i });
    expect(link).toHaveAttribute("href", "/home");
  });
});

