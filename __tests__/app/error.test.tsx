import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RootError from "@/app/error";
import MainError from "@/app/(main)/error";
import ChatError from "@/app/(main)/chats/[id]/error";
import ProjectError from "@/app/(main)/projects/[id]/error";
import ConnectorError from "@/app/settings/connectors/[id]/error";
import { ROUTES } from "@/config/routes";

describe("root error boundary", () => {
  it("shows the error and lets the user retry or navigate home", async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("Unable to load"), { digest: "ref-123" });
    render(<RootError error={error} reset={reset} />);

    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.getByText("Unable to load")).toBeInTheDocument();
    expect(screen.getByText("Error ID: ref-123")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it("shows the fallback description for an empty error message", () => {
    render(<RootError error={new Error("")} reset={vi.fn()} />);
    expect(screen.getByText("An unexpected error occurred. Please try again.")).toBeInTheDocument();
  });
});

describe("route error boundaries", () => {
  it.each([
    [MainError, "Something went wrong", "Go home", ROUTES.HOME.path],
    [ChatError, "Failed to load chat", "Back to chats", ROUTES.CHATS.path],
    [ProjectError, "Failed to load project", "Back to projects", ROUTES.PROJECTS.path],
    [ConnectorError, "Failed to load connector", "Back to connectors", ROUTES.SETTINGS.CONNECTORS.path],
  ])("renders recovery controls for %s", async (Boundary, heading, label, href) => {
    const reset = vi.fn();
    render(<Boundary error={new Error("Load failed")} reset={reset} />);
    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
  });
});
