import { render, screen } from "@testing-library/react";
import { House } from "lucide-react";
import { expect, it } from "vitest";
import { NotFoundPage } from "@/components/shared/not-found-page";
import { ROUTES } from "@/config/routes";

it("explains that the resource is missing and provides a way back", () => {
  const props = {
    title: "Chat not found",
    description: "The chat could not be opened.",
    linkHref: ROUTES.CHATS.path,
    linkLabel: "Back to chats",
  };
  const { rerender } = render(<NotFoundPage {...props} />);
  expect(screen.getByRole("heading", { name: "404" })).toBeInTheDocument();
  expect(screen.getByText(props.title)).toBeInTheDocument();
  expect(screen.getByText(props.description)).toBeInTheDocument();
  const back = screen.getByRole("link", { name: props.linkLabel });
  expect(back).toHaveAttribute("href", props.linkHref);
  expect(back.querySelector("svg")).toHaveClass("lucide-arrow-left");
  rerender(<NotFoundPage {...props} linkIcon={House} />);
  expect(back.querySelector("svg")).toHaveClass("lucide-house");
});
