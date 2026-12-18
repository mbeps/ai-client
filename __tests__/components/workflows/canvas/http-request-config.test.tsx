import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HttpRequestConfig } from "@/components/workflows/canvas/config-sections/http-request-config";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

const request: HttpRequestNodeData = {
  kind: "http_request",
  variableName: "request",
  method: "GET",
  url: "https://api.example.com/items",
  headers: [],
};

describe("HttpRequestConfig", () => {
  it("reports method and URL changes and shows a body only for supported methods", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <HttpRequestConfig data={request} onChange={onChange} />,
    );

    expect(
      screen.queryByLabelText("JSON / Request Body"),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "POST" }));
    expect(onChange).toHaveBeenCalledWith({ method: "POST" });

    const url = "https://api.example.com/summary";
    fireEvent.change(screen.getByLabelText("Request URL"), {
      target: { value: url },
    });
    expect(onChange).toHaveBeenCalledWith({ url });
    rerender(
      <HttpRequestConfig
        data={{ ...request, method: "POST" }}
        onChange={onChange}
      />,
    );

    const body = screen.getByLabelText("JSON / Request Body");
    expect(body).toHaveValue("");
    const payload = '{"summary":"ready"}';
    fireEvent.change(body, { target: { value: payload } });
    expect(onChange).toHaveBeenCalledWith({ body: payload });
    rerender(
      <HttpRequestConfig
        data={{ ...request, method: "POST", body: payload }}
        onChange={onChange}
      />,
    );
    expect(screen.getByLabelText("JSON / Request Body")).toHaveValue(payload);
  });

  it("adds, edits, and removes headers without modifying adjacent rows", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const first = { key: "X-Region", value: "eu" };
    const second = { key: "Accept", value: "application/json" };
    render(
      <HttpRequestConfig
        data={{ ...request, headers: [first, second] }}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add Header" }));
    expect(onChange).toHaveBeenLastCalledWith({
      headers: [first, second, { key: "", value: "" }],
    });

    const key = screen.getAllByPlaceholderText("Header-Name")[0];
    fireEvent.change(key, { target: { value: "X-Location" } });
    expect(onChange).toHaveBeenLastCalledWith({
      headers: [{ ...first, key: "X-Location" }, second],
    });
    fireEvent.change(screen.getAllByPlaceholderText("Value or {{var}}")[0], {
      target: { value: "us" },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      headers: [{ ...first, value: "us" }, second],
    });

    await user.click(within(key.parentElement!).getByRole("button"));
    expect(onChange).toHaveBeenLastCalledWith({ headers: [second] });
  });

  it("defaults empty timeouts and emits review-gate changes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <HttpRequestConfig data={request} onChange={onChange} />,
    );
    const timeout = screen.getByRole("spinbutton", { name: "Timeout (ms)" });
    expect(timeout).toHaveValue(15000);
    fireEvent.change(timeout, { target: { value: "2500" } });
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMs: 2500 });
    rerender(
      <HttpRequestConfig
        data={{ ...request, timeoutMs: 2500 }}
        onChange={onChange}
      />,
    );
    expect(timeout).toHaveValue(2500);
    fireEvent.change(timeout, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMs: 15000 });
    await user.click(
      screen.getByRole("switch", { name: "Require Review Gate" }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ requiresReview: true });
  });
});
