import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HttpRequestConfig } from "@/components/workflows/canvas/config-sections/http-request-config";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

const Data: HttpRequestNodeData = {
  kind: "http_request",
  variableName: "response",
  method: "POST",
  url: "https://example.com/previous",
  headers: [{ key: "X-Test", value: "dummy" }, { key: "X-Other", value: "other" }],
  body: "old",
  timeoutMs: 5000,
  requiresReview: true,
};

function OpenImport() {
  fireEvent.click(screen.getByRole("button", { name: "Import cURL" }));
  return screen.getByRole("textbox", { name: "cURL command" });
}

describe("HttpRequestConfig", () => {
  it.each([
    ["curl https://example.com/new", "GET", [], ""],
    [
      "curl https://example.com/new -XPATCH -H 'X-Test: new' --json '{}'",
      "PATCH",
      [
        { key: "X-Test", value: "new" },
        { key: "Content-Type", value: "application/json" },
        { key: "Accept", value: "application/json" },
      ],
      "{}",
    ],
  ])("applies one patch, closes, and discards the original command (%s)", (command, method, headers, body) => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    render(<form onSubmit={onSubmit}><HttpRequestConfig canImportCurl data={Data} onChange={onChange} /></form>);
    fireEvent.change(OpenImport(), { target: { value: command } });
    fireEvent.click(screen.getByRole("button", { name: "Apply import" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ method, url: "https://example.com/new", headers, body });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "cURL command" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import cURL" })).toHaveFocus();
    expect(OpenImport()).toHaveValue("");
  });

  it("retains invalid input for correction and cancels without changing fields", () => {
    const onChange = vi.fn();
    render(<HttpRequestConfig canImportCurl data={Data} onChange={onChange} />);
    const Command = OpenImport();
    const InvalidCommand = "curl https://example.com/new -d {first,second}";
    fireEvent.change(Command, { target: { value: InvalidCommand } });
    fireEvent.click(screen.getByRole("button", { name: "Apply import" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Quote literal values");
    expect(screen.getByRole("alert")).not.toHaveTextContent("{first,second}");
    expect(Command).toHaveValue(InvalidCommand);
    expect(Command).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Request URL")).toHaveValue(Data.url);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Import cURL" })).toHaveFocus();
    expect(OpenImport()).toHaveValue("");
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Import cURL" }));
    expect(Command).not.toBeInTheDocument();
  });

  it("keeps the manual request controls editable", async () => {
    const onChange = vi.fn();
    const User = userEvent.setup();
    const { rerender } = render(<HttpRequestConfig canImportCurl data={Data} onChange={onChange} />);
    await User.tab();
    await User.tab();
    await User.keyboard("{ArrowDown}");
    await User.keyboard("{End}{Enter}");
    expect(onChange).toHaveBeenLastCalledWith({ method: "DELETE" });

    fireEvent.change(screen.getByLabelText("Request URL"), { target: { value: "https://example.com/edited" } });
    expect(onChange).toHaveBeenLastCalledWith({ url: "https://example.com/edited" });
    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    expect(onChange).toHaveBeenLastCalledWith({ headers: [...Data.headers, { key: "", value: "" }] });
    fireEvent.change(screen.getAllByPlaceholderText("Header-Name")[0], { target: { value: "X-Edited" } });
    expect(onChange).toHaveBeenLastCalledWith({ headers: [{ key: "X-Edited", value: "dummy" }, Data.headers[1]] });
    fireEvent.change(screen.getAllByPlaceholderText("Value or {{var}}")[0], { target: { value: "new" } });
    expect(onChange).toHaveBeenLastCalledWith({ headers: [{ key: "X-Test", value: "new" }, Data.headers[1]] });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove header" })[0]);
    expect(onChange).toHaveBeenLastCalledWith({ headers: [Data.headers[1]] });

    fireEvent.change(screen.getByLabelText("JSON / Request Body"), { target: { value: "new" } });
    expect(onChange).toHaveBeenLastCalledWith({ body: "new" });
    fireEvent.change(screen.getByLabelText("Timeout (ms)"), { target: { value: "4000" } });
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMs: 4000 });
    fireEvent.change(screen.getByLabelText("Timeout (ms)"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ timeoutMs: 15000 });
    fireEvent.click(screen.getByRole("switch", { name: "Require Review Gate" }));
    expect(onChange).toHaveBeenLastCalledWith({ requiresReview: false });

    rerender(<HttpRequestConfig canImportCurl data={{ ...Data, body: undefined, timeoutMs: undefined }} onChange={onChange} />);
    expect(screen.getByLabelText("JSON / Request Body")).toHaveValue("");
    expect(screen.getByLabelText("Timeout (ms)")).toHaveValue(15000);
    rerender(<HttpRequestConfig canImportCurl data={{ ...Data, method: "GET" }} onChange={onChange} />);
    expect(screen.queryByLabelText("JSON / Request Body")).not.toBeInTheDocument();
  });
});
