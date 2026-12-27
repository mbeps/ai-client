import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// KaTeX's CSS import breaks the Vitest PostCSS pipeline in jsdom; not needed for assertions
vi.mock("katex/dist/katex.min.css", () => ({}));

const mockDownloadFile = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockUseTheme = vi.hoisted(() =>
  vi.fn(() => ({
    resolvedTheme: "light",
    setTheme: vi.fn(),
    themes: ["light", "dark", "system"],
  })),
);
vi.mock("next-themes", () => ({
  useTheme: () => mockUseTheme(),
}));
vi.mock("@/lib/utils/download-file", () => ({
  downloadFile: mockDownloadFile,
  extractFilenameFromUrl: (url: string) => url.split("/").pop() || "download",
}));

import { MarkdownRenderer } from "@/components/chat/markdown-renderer";

describe("MarkdownRenderer XSS sanitisation", () => {
  it("strips script tags", () => {
    const { container } = render(
      <MarkdownRenderer content="<script>alert(1)</script>hello" />,
    );
    expect(container.querySelector("script")).toBeNull();
  });

  it("strips onerror handlers from images", () => {
    const { container } = render(
      <MarkdownRenderer content='<img src=x onerror="alert(1)">' />,
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("onerror")).toBeNull();
  });

  it("strips javascript: hrefs", () => {
    const { container } = render(
      <MarkdownRenderer content='<a href="javascript:alert(1)">x</a>' />,
    );
    const anchor = container.querySelector("a");
    const href = anchor?.getAttribute("href");
    expect(href === null || !href.includes("javascript:")).toBe(true);
  });
});

describe("MarkdownRenderer rich content survives sanitisation", () => {
  it("recovers as streamed math goes from incomplete to invalid to valid", () => {
    const { container, rerender } = render(
      <MarkdownRenderer content={"Before $\\frac{"} />,
    );
    expect(container.querySelector(".katex")).toBeNull();
    expect(container).toHaveTextContent("Before");

    rerender(<MarkdownRenderer content={"Before $\\frac{1}$ after."} />);
    expect(container).toHaveTextContent("after.");

    rerender(<MarkdownRenderer content={"Before $\\frac{1}{2}$ after.\n\n$$\nx^2\n$$"} />);
    expect(container.querySelectorAll(".katex")).toHaveLength(2);
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("renders GFM tables", () => {
    const { container } = render(
      <MarkdownRenderer content={"| a | b |\n| - | - |\n| 1 | 2 |"} />,
    );
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelector("th")).not.toBeNull();
    expect(container.querySelector("td")).not.toBeNull();
  });

  it("renders GFM task lists", () => {
    const { container } = render(
      <MarkdownRenderer content={"- [x] done\n- [ ] todo"} />,
    );
    const checkboxes = container.querySelectorAll('[role="checkbox"]');
    expect(checkboxes.length).toBe(2);
    expect(checkboxes[0].getAttribute("aria-checked")).toBe("true");
    expect(checkboxes[1].getAttribute("aria-checked")).toBe("false");
  });
});

describe("MarkdownRenderer typography elements", () => {
  it("renders headings with appropriate hierarchy classes", () => {
    const { container } = render(
      <MarkdownRenderer content={"# Title\n## Section\n### Subsection"} />,
    );
    const h1 = container.querySelector("h1");
    const h2 = container.querySelector("h2");
    const h3 = container.querySelector("h3");

    expect(h1).not.toBeNull();
    expect(h1?.textContent).toBe("Title");
    expect(h1?.className).toContain("text-2xl");

    expect(h2).not.toBeNull();
    expect(h2?.textContent).toBe("Section");
    expect(h2?.className).toContain("text-xl");

    expect(h3).not.toBeNull();
    expect(h3?.textContent).toBe("Subsection");
    expect(h3?.className).toContain("text-lg");
  });

  it("renders bullet and numbered lists with proper list styles", () => {
    const { container } = render(
      <MarkdownRenderer
        content={"- Item 1\n- Item 2\n\n1. Step 1\n2. Step 2"}
      />,
    );
    const ul = container.querySelector("ul");
    const ol = container.querySelector("ol");

    expect(ul).not.toBeNull();
    expect(ul?.className).toContain("list-disc");
    expect(ul?.querySelectorAll("li").length).toBe(2);

    expect(ol).not.toBeNull();
    expect(ol?.className).toContain("list-decimal");
    expect(ol?.querySelectorAll("li").length).toBe(2);
  });

  it("renders blockquotes and horizontal rules", () => {
    const { container } = render(
      <MarkdownRenderer content={"> Important note\n\n---"} />,
    );
    const blockquote = container.querySelector("blockquote");
    const hr = container.querySelector("hr");

    expect(blockquote).not.toBeNull();
    expect(blockquote?.textContent).toContain("Important note");
    expect(blockquote?.className).toContain("border-l-4");

    expect(hr).not.toBeNull();
    expect(hr?.className).toContain("border-border");
  });
});

describe("MarkdownRenderer inline vs block code (react-markdown v10)", () => {
  it("renders inline code WITHOUT the block wrapper", () => {
    const { container } = render(
      <MarkdownRenderer content="Use `npm install` here." />,
    );
    const code = container.querySelector("code");
    expect(code?.textContent).toBe("npm install");
    // No block wrapper ancestor
    expect(code!.closest("pre")).toBeNull();
    expect(code!.closest("div.relative")).toBeNull();
  });

  it("renders fenced blocks WITH the block wrapper and keeps text visible", () => {
    const { container } = render(
      <MarkdownRenderer content={"```js\nconsole.log(1);\n```"} />,
    );
    const wrapper = container.querySelector("div.relative");
    expect(wrapper).not.toBeNull();
    expect(wrapper!.querySelector("pre")).not.toBeNull();
    expect(wrapper!.textContent).toContain("console.log(1);");
    expect(wrapper!.textContent).toContain("js");
  });

  it("supports copying code from fenced code block", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    render(<MarkdownRenderer content={"```python\nprint('hello')\n```"} />);
    const copyButton = screen.getByRole("button", { name: /copy code/i });
    expect(copyButton).not.toBeNull();

    await act(async () => {
      fireEvent.click(copyButton);
    });
    expect(writeTextMock).toHaveBeenCalledWith("print('hello')");
  });

  it("keeps inline code text visible inside a paragraph flow", () => {
    const { container } = render(
      <MarkdownRenderer content="Run `ls -la` to list files." />,
    );
    const p = container.querySelector("p");
    expect(p?.textContent).toContain("Run ls -la to list files.");
  });

  it("preserves non-word language identifiers like c++ and shell-session", () => {
    const { container: cppContainer } = render(
      <MarkdownRenderer content={"```c++\nint main() {}\n```"} />,
    );
    expect(cppContainer.textContent).toContain("c++");

    const { container: shellContainer } = render(
      <MarkdownRenderer content={"```shell-session\n$ ls\n```"} />,
    );
    expect(shellContainer.textContent).toContain("shell-session");
  });
});

describe("MarkdownRenderer downloadable links", () => {
  it("triggers downloadFile when clicking link ending in downloadable extension", () => {
    render(
      <MarkdownRenderer content="Download [financial report](https://example.com/report.xlsx)" />,
    );
    const link = screen.getByRole("link", { name: "financial report" });
    fireEvent.click(link);
    expect(mockDownloadFile).toHaveBeenCalledWith(
      "https://example.com/report.xlsx",
      "report.xlsx",
    );
  });

  it("does not intercept clicks for regular web links", () => {
    mockDownloadFile.mockClear();
    render(
      <MarkdownRenderer content="Visit [Google](https://google.com)" />,
    );
    const link = screen.getByRole("link", { name: "Google" });
    fireEvent.click(link);
    expect(mockDownloadFile).not.toHaveBeenCalled();
  });
});

describe("MarkdownRenderer Mermaid diagrams", () => {
  it("does not crash or show syntax error on empty mermaid diagram and leaves no body artifacts", async () => {
    const { container } = render(
      <MarkdownRenderer content={"```mermaid\n\n```"} />,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(container.textContent).not.toContain("Syntax error in text");
    expect(container.textContent).not.toContain("No diagram type detected");
    expect(document.body.querySelectorAll('[id^="dmermaid-"]').length).toBe(0);
  });

  it("renders svg when mermaid.render succeeds", async () => {
    const mermaidModule = await import("mermaid");
    const spy = vi
      .spyOn(mermaidModule.default, "render")
      .mockResolvedValueOnce({
        svg: '<svg data-testid="mermaid-svg"></svg>',
      } as any);

    const { container } = render(
      <MarkdownRenderer content={"$E=mc^2$\n\n```mermaid\ngraph TD\nA-->B\n```\n\n```text\n$literal$\n```"} />,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(
      container.querySelector('[data-testid="mermaid-svg"]'),
    ).not.toBeNull();
    expect(container.querySelectorAll(".katex")).toHaveLength(1);
    expect(screen.getByText("$literal$")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("shows fallback code block and cleaned error banner when render fails without polluting body", async () => {
    const mermaidModule = await import("mermaid");
    const spy = vi
      .spyOn(mermaidModule.default, "render")
      .mockRejectedValueOnce(
        new Error(
          "Syntax error in text\nmermaid version 12.1.0\nInvalid syntax error details",
        ),
      );

    const { container } = render(
      <MarkdownRenderer content={"```mermaid\nbad syntax here\n```"} />,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(container.textContent).toContain(
      "Failed to render diagram: Invalid syntax error details",
    );
    expect(container.textContent).not.toContain("mermaid version 12.1.0");
    expect(container.textContent).toContain("bad syntax here");
    expect(document.body.querySelectorAll('[id^="dmermaid-"]').length).toBe(0);
    spy.mockRestore();
  });

  it("strips accidental nested code fences from mermaid blocks", async () => {
    const mermaidModule = await import("mermaid");
    const spy = vi
      .spyOn(mermaidModule.default, "render")
      .mockResolvedValueOnce({
        svg: '<svg data-testid="mermaid-nested-svg"></svg>',
      } as any);

    render(
      <MarkdownRenderer
        content={"```mermaid\n```mermaid\ngraph TD\nA-->B\n```\n```"}
      />,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(spy).toHaveBeenCalledWith(
      expect.stringMatching(/^mermaid-/),
      "graph TD\nA-->B",
    );
    spy.mockRestore();
  });

  it("initializes mermaid with dark theme when resolvedTheme is dark", async () => {
    mockUseTheme.mockReturnValueOnce({
      resolvedTheme: "dark",
      setTheme: vi.fn(),
      themes: ["light", "dark", "system"],
    });
    const mermaidModule = await import("mermaid");
    const initSpy = vi.spyOn(mermaidModule.default, "initialize");
    const renderSpy = vi
      .spyOn(mermaidModule.default, "render")
      .mockResolvedValueOnce({
        svg: '<svg data-testid="mermaid-dark-svg"></svg>',
      } as any);

    render(<MarkdownRenderer content={"```mermaid\ngraph TD\nA-->B\n```"} />);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(initSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: "dark",
      }),
    );
    renderSpy.mockRestore();
    initSpy.mockRestore();
  });
});
