import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockWriteFile = vi.hoisted(() => vi.fn());
const mockAoaToSheet = vi.hoisted(() => vi.fn(() => ({ mocked: true })));
const mockRead = vi.hoisted(() => vi.fn());

vi.mock("xlsx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("xlsx")>();
  return {
    ...actual,
    read: mockRead.mockImplementation(actual.read),
    writeFile: mockWriteFile,
    utils: {
      ...actual.utils,
      aoa_to_sheet: mockAoaToSheet,
    },
  };
});

import { SpreadsheetView } from "@/components/chat/artifacts/spreadsheet-view";

describe("SpreadsheetView", () => {
  it("renders empty spreadsheet banner when content is empty object string", () => {
    render(<SpreadsheetView title="Empty Test" content="{}" />);

    expect(screen.getByText("Empty Spreadsheet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No rows or valid sheet data found in this spreadsheet artifact.",
      ),
    ).toBeInTheDocument();
  });

  it("renders empty spreadsheet banner when content has empty sheets array", () => {
    render(
      <SpreadsheetView
        title="Empty Sheets"
        content={JSON.stringify({ sheets: [] })}
      />,
    );

    expect(screen.getByText("Empty Spreadsheet")).toBeInTheDocument();
  });

  it("renders spreadsheet grid when valid multi-sheet data is provided", () => {
    const data = {
      sheets: [
        {
          name: "Sheet1",
          data: [
            ["Header1", "Header2"],
            ["Val1", "Val2"],
          ],
        },
      ],
    };

    render(
      <SpreadsheetView
        title="Valid Sheet"
        content={JSON.stringify(data)}
      />,
    );

    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    expect(screen.getByText("Header1")).toBeInTheDocument();
    expect(screen.getByText("Val1")).toBeInTheDocument();
  });

  it("renders spreadsheet grid for legacy array of arrays", () => {
    const legacyArray = [
      ["ColA", "ColB"],
      [10, 20],
    ];

    render(
      <SpreadsheetView
        title="Legacy Sheet"
        content={JSON.stringify(legacyArray)}
      />,
    );

    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    expect(screen.getByText("ColA")).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
  });

  it("renders empty sheet message when active sheet has empty data", () => {
    const data = {
      sheets: [
        {
          name: "EmptySheet",
          data: [],
        },
        {
          name: "ValidSheet",
          data: [["A", "B"], ["1", "2"]],
        },
      ],
    };

    render(
      <SpreadsheetView
        title="Partial Sheet"
        content={JSON.stringify(data)}
      />,
    );

    // Because at least one sheet has data, the main empty spreadsheet state is not shown
    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    // But since the first sheet (activeSheet) has 0 rows:
    expect(screen.getByText("This sheet contains no data.")).toBeInTheDocument();
  });

  it("renders spreadsheet grid when a header cell is empty or duplicate", () => {
    const dataWithEmptyHeader = [
      ["", "Age", "", "Age"],
      ["Alice", 25, "Bob", 30],
    ];

    render(
      <SpreadsheetView
        title="Empty and Duplicate Headers"
        content={JSON.stringify(dataWithEmptyHeader)}
      />,
    );

    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    expect(screen.getAllByText("Age").length).toBeGreaterThan(0);
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders spreadsheet grid for CSV with leading or trailing empty commas", async () => {
    const csvContent = ",Age,Score,\nAlice,25,95,foo";

    render(
      <SpreadsheetView
        title="CSV with empty headers"
        content={csvContent}
      />,
    );

    expect(await screen.findByText("Age")).toBeInTheDocument();
    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders spreadsheet grid for array of objects with dotted keys", () => {
    const aooWithDots = [
      { "user.name": "Alice", "version 1.0": "v1" },
      { "user.name": "Bob", "version 1.0": "v2" },
    ];

    render(
      <SpreadsheetView
        title="Dotted Keys Sheet"
        content={JSON.stringify(aooWithDots)}
      />,
    );

    expect(screen.queryByText("Empty Spreadsheet")).not.toBeInTheDocument();
    expect(screen.getByText("user.name")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders data rows that have more columns than header row", () => {
    const wideData = [
      ["Col1"],
      ["Val1", "Val2", "Val3"],
    ];

    render(
      <SpreadsheetView
        title="Wide Data Rows"
        content={JSON.stringify(wideData)}
      />,
    );

    expect(screen.getByText("Col1")).toBeInTheDocument();
    expect(screen.getByText("Column 2")).toBeInTheDocument();
    expect(screen.getByText("Column 3")).toBeInTheDocument();
    expect(screen.getByText("Val2")).toBeInTheDocument();
  });

  it("unwraps accidentally 3D-nested sheet data arrays", () => {
    const nested3d = {
      sheets: [
        {
          name: "Car Specs",
          data: [
            [
              ["Brand", "Model", "Speed"],
              ["Lexus", "IS 300h", 210],
              ["BMW", "320d", 235],
            ],
          ],
        },
      ],
    };

    render(
      <SpreadsheetView
        title="Car Specs"
        content={JSON.stringify(nested3d)}
      />,
    );

    expect(screen.getByText("Brand")).toBeInTheDocument();
    expect(screen.getByText("Lexus")).toBeInTheDocument();
    expect(screen.getByText("BMW")).toBeInTheDocument();
    expect(screen.queryByText("No matching results.")).not.toBeInTheDocument();
  });

  it("exports normalized rows when Export XLSX is clicked on 3D-nested sheet data", async () => {
    mockAoaToSheet.mockClear();
    mockWriteFile.mockClear();

    const nested3d = {
      sheets: [
        {
          name: "Car Specs",
          data: [
            [
              ["Brand", "Model", "Speed"],
              ["Lexus", "IS 300h", 210],
            ],
          ],
        },
      ],
    };

    render(
      <SpreadsheetView
        title="Car Specs"
        content={JSON.stringify(nested3d)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Export XLSX/i }));
    await waitFor(() => {
      expect(mockAoaToSheet).toHaveBeenCalledWith([
        ["Brand", "Model", "Speed"],
        ["Lexus", "IS 300h", 210],
      ]);
      expect(mockWriteFile).toHaveBeenCalledWith(
        expect.anything(),
        "car_specs.xlsx",
      );
    });
  });

  it("filters styled cell objects by display text without matching 'object'", () => {
    const styledData = {
      sheets: [
        {
          name: "Financials",
          data: [
            ["Metric", "Value"],
            [
              { v: "Revenue", s: { bold: true, color: "#112233" } },
              { v: 1000, s: { textAlign: "right" } },
            ],
            [
              { v: null, s: { italic: true } },
              { v: "Expenses", s: { backgroundColor: "#ffeeee" } },
            ],
          ],
        },
        {
          name: "Summary",
          data: [
            ["Note"],
            ["All good"],
          ],
        },
      ],
    };

    render(
      <SpreadsheetView
        title="Financials"
        content={JSON.stringify(styledData)}
      />,
    );

    const searchInput = screen.getByPlaceholderText("Search sheet...");

    // Searching "object" must NOT match styled cell objects
    fireEvent.change(searchInput, { target: { value: "object" } });
    expect(screen.getByText("No matching results.")).toBeInTheDocument();
    expect(screen.queryByText("Revenue")).not.toBeInTheDocument();

    // Searching "revenue" matches styled cell text case-insensitively
    fireEvent.change(searchInput, { target: { value: "revenue" } });
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.queryByText("Expenses")).not.toBeInTheDocument();

    // Searching "expenses" matches row 2 while preserving original 1-based row number (# = 2)
    fireEvent.change(searchInput, { target: { value: "expenses" } });
    expect(screen.getByText("Expenses")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();

    // Clearing search restores all rows
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.getByText("Expenses")).toBeInTheDocument();

    // Switching sheets clears search filter
    fireEvent.change(searchInput, { target: { value: "revenue" } });
    fireEvent.click(screen.getByRole("button", { name: "Summary" }));
    expect(searchInput).toHaveValue("");
    expect(screen.getByText("All good")).toBeInTheDocument();
  });
});

describe("Spreadsheet navigation and legacy data", () => {
  it("navigates with arrows and sheet buttons and clamps the active index when sheets disappear", () => {
    const first = { name: "First", data: [["Header"], ["Alpha"]] };
    const second = { name: "Second", data: [["Header"], ["Beta"]] };
    const { rerender } = render(<SpreadsheetView title="Workbook" content={JSON.stringify({ sheets: [first, second] })} />);
    const prev = screen.getByRole("button", { name: "Previous sheet" });
    const next = screen.getByRole("button", { name: "Next sheet" });
    expect(prev).toBeDisabled();
    fireEvent.click(next);
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(next).toBeDisabled();
    fireEvent.click(prev);
    const search = screen.getByPlaceholderText("Search sheet...");
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.getByText("No matching results.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    expect(search).toHaveValue("");
    rerender(<SpreadsheetView title="Workbook" content={JSON.stringify({ sheets: [first] })} />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("renders styled headers and cells, including absent values in mixed historic rows", () => {
    render(<SpreadsheetView title="Styled" content={JSON.stringify([
      [{ v: " Name " }, null, "Score"],
      [{ v: "Beta", s: { bold: true, italic: true, color: "#ff0000", backgroundColor: "#00ff00", textAlign: "right" } }, { v: null }, 2],
      [{ v: "Gamma", s: { textAlign: "center" } }, { v: "Value", s: { textAlign: "left" } }],
      null,
    ])} />);
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Column 2" })).toBeInTheDocument();
    expect(screen.getByText("Beta")).toHaveClass("font-bold", "italic", "text-right");
    expect(screen.getByText("Beta")).toHaveStyle({ color: "rgb(255, 0, 0)", backgroundColor: "rgb(0, 255, 0)" });
    expect(screen.getByText("Gamma")).toHaveClass("text-center");
    expect(screen.getByText("Value")).toHaveClass("text-left");
    fireEvent.change(screen.getByPlaceholderText("Search sheet..."), { target: { value: "beta" } });
    expect(screen.queryByText("Gamma")).not.toBeInTheDocument();
  });

  it("handles sheets with no usable columns", () => {
    const { rerender } = render(<SpreadsheetView title="Empty cols" content="[[]]" />);
    expect(screen.getByText("This sheet contains no data.")).toBeInTheDocument();
    rerender(<SpreadsheetView title="Empty cols" content="[{},null]" />);
    expect(screen.getByText("This sheet contains no data.")).toBeInTheDocument();
    rerender(<SpreadsheetView title="Empty cols" content={'[null,{" ":"Blank header"}]'} />);
    expect(screen.getByRole("columnheader", { name: "Column 1" })).toBeInTheDocument();
    expect(screen.getByText("Blank header")).toBeInTheDocument();
  });

  it("exports with a fallback filename when the title is blank", async () => {
    mockWriteFile.mockClear();
    render(<SpreadsheetView title="" content='[["Name"],["Alpha"]]' />);
    fireEvent.click(screen.getByRole("button", { name: "Export XLSX" }));
    await waitFor(() => expect(mockWriteFile).toHaveBeenCalledWith(expect.anything(), "spreadsheet.xlsx"));
  });

  it("shows the empty-state fallback if the CSV parser throws", async () => {
    mockRead.mockImplementationOnce(() => { throw new Error("Unreadable spreadsheet"); });
    render(<SpreadsheetView title="Preview" content={"Name,Score\nItem,42"} />);
    expect(await screen.findByText("Empty Spreadsheet")).toBeInTheDocument();
  });

  it("keeps the preview visible if exporting fails", async () => {
    mockWriteFile.mockClear().mockImplementationOnce(() => { throw new Error("Cannot write file"); });
    render(<SpreadsheetView title="Preview" content='[["Name"],["Alpha"]]' />);
    fireEvent.click(screen.getByRole("button", { name: "Export XLSX" }));
    await waitFor(() => expect(mockWriteFile).toHaveBeenCalledOnce());
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it.each([false, true])("ignores a stale CSV parse after replacing the content (error=%s)", async (reject) => {
    if (reject) mockRead.mockImplementationOnce(() => { throw new Error("Unreadable spreadsheet"); });
    const { rerender } = render(<SpreadsheetView title="Preview" content={"Name\nOld CSV"} />);
    rerender(<SpreadsheetView title="Preview" content='[["Name"],["New content"]]' />);
    await waitFor(() => expect(mockRead).toHaveBeenCalledWith("Name\nOld CSV", expect.objectContaining({ type: "string" })));
    expect(screen.getByText("New content")).toBeInTheDocument();
    expect(screen.queryByText("Old CSV")).not.toBeInTheDocument();
  });
});
