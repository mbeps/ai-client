import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
} from "@/components/ui/avatar";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu";
import { PasswordInput } from "@/components/ui/password-input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableRow,
} from "@/components/ui/table";

describe("Composable content primitives", () => {
  it("exposes the current breadcrumb and hides the omitted path from assistive technology", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <a href="#projects">Projects</a>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbEllipsis />
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href="#archived">Archive</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Current project</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );
    const Nav = screen.getByRole("navigation", { name: "breadcrumb" });
    expect(within(Nav).getByRole("link", { name: "Projects" })).toHaveAttribute(
      "href",
      "#projects",
    );
    expect(
      within(Nav).getByText("More").closest('[aria-hidden="true"]'),
    ).not.toBeNull();
    expect(
      within(Nav).getByRole("link", { name: "Current project" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("composes a labeled table with an accessible row in its footer", () => {
    render(
      <Table>
        <TableCaption>Invoice summary</TableCaption>
        <TableBody>
          <TableRow>
            <TableCell>Consulting</TableCell>
            <TableCell>35</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell>35</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );
    const Invoice = screen.getByRole("table", { name: "Invoice summary" });
    expect(
      within(Invoice).getByRole("row", { name: "Total 35" }).parentElement
        ?.tagName,
    ).toBe("TFOOT");
  });

  it("groups avatar fallbacks, status and overflow count inside a card", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Project members</CardTitle>
          <CardAction>
            <button type="button">Invite member</button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <AvatarGroup aria-label="Project members">
            <Avatar>
              <AvatarFallback>TC</AvatarFallback>
              <AvatarBadge aria-label="Online" />
            </Avatar>
            <AvatarGroupCount>+4</AvatarGroupCount>
          </AvatarGroup>
        </CardContent>
        <CardFooter>5 members</CardFooter>
      </Card>,
    );
    const Group = screen.getByLabelText("Project members");
    expect(within(Group).getByText("TC")).toBeVisible();
    expect(within(Group).getByLabelText("Online")).toBeVisible();
    expect(within(Group).getByText("+4")).toBeVisible();
    expect(screen.getByRole("button", { name: "Invite member" })).toBeVisible();
    expect(screen.getByText("5 members")).toBeVisible();
  });
});

describe("Overlay primitives", () => {
  it("can close a dialog from a composed action", async () => {
    const User = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Open preferences</DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Preferences</DialogTitle>
          <DialogDescription>Set your preferences.</DialogDescription>
          <DialogClose>Done</DialogClose>
        </DialogContent>
      </Dialog>,
    );
    await User.click(screen.getByRole("button", { name: "Open preferences" }));
    expect(screen.getByRole("dialog", { name: "Preferences" })).toBeVisible();
    await User.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens a portaled popover with an accessible label and description", async () => {
    render(
      <Popover>
        <PopoverAnchor>
          <span>Messages</span>
        </PopoverAnchor>
        <PopoverTrigger>Message options</PopoverTrigger>
        <PopoverContent
          aria-labelledby="message-options-title"
          aria-describedby="message-options-description"
        >
          <PopoverHeader>
            <PopoverTitle id="message-options-title">
              Message options
            </PopoverTitle>
            <PopoverDescription id="message-options-description">
              Choose how to show messages.
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Message options" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Message options" }),
    ).toHaveAccessibleDescription("Choose how to show messages.");
  });

  it("exposes a drawer description to assistive technology", () => {
    render(
      <Drawer open>
        <DrawerContent>
          <DrawerTitle>Filters</DrawerTitle>
          <DrawerDescription>Filter the jobs list.</DrawerDescription>
        </DrawerContent>
      </Drawer>,
    );
    expect(
      screen.getByRole("dialog", { name: "Filters" }),
    ).toHaveAccessibleDescription("Filter the jobs list.");
  });

  it.each(["right", "top", "bottom"] as const)(
    "opens a sheet from the %s side and closes from its footer",
    async (Side) => {
      const User = userEvent.setup();
      render(
        <Sheet>
          <SheetTrigger>Open details</SheetTrigger>
          <SheetContent side={Side} showCloseButton={false}>
            <SheetTitle>Details</SheetTitle>
            <SheetDescription>Current job details.</SheetDescription>
            <SheetFooter>
              <SheetClose>Done</SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>,
      );
      await User.click(screen.getByRole("button", { name: "Open details" }));
      expect(
        screen.getByRole("dialog", { name: "Details" }),
      ).toHaveAccessibleDescription("Current job details.");
      await User.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );
});

describe("Menu primitives", () => {
  it("exposes decorative select dividers without making them selectable", () => {
    render(
      <Select open value="compact">
        <SelectTrigger aria-label="Density">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="compact">Compact</SelectItem>
          <SelectSeparator data-testid="density-divider" />
          <SelectItem value="relaxed">Relaxed</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.getByTestId("density-divider")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("reports checked menu items and forwards selection changes from a portaled menu", async () => {
    const Change = vi.fn();
    render(
      <DropdownMenu open>
        <DropdownMenuPortal>
          <DropdownMenuContent>
            <DropdownMenuCheckboxItem checked onCheckedChange={Change}>
              Show timestamps
            </DropdownMenuCheckboxItem>
            <DropdownMenuItem>
              Search <DropdownMenuShortcut>Ctrl+K</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>,
    );
    const Item = screen.getByRole("menuitemcheckbox", {
      name: "Show timestamps",
    });
    expect(Item).toHaveAttribute("aria-checked", "true");
    expect(
      within(screen.getByRole("menuitem", { name: /search/i })).getByText(
        "Ctrl+K",
      ),
    ).toBeVisible();
    await userEvent.click(Item);
    expect(Change).toHaveBeenCalledWith(false);
  });
});

it("reveals a password on request and hides it again without clearing the value", async () => {
  const User = userEvent.setup();
  render(<PasswordInput aria-label="Token" defaultValue="test-value" />);
  const Password = screen.getByLabelText("Token");
  expect(Password).toHaveAttribute("type", "password");
  await User.click(screen.getByRole("button", { name: "Show password" }));
  expect(Password).toHaveAttribute("type", "text");
  expect(Password).toHaveValue("test-value");
  await User.click(screen.getByRole("button", { name: "Hide password" }));
  expect(Password).toHaveAttribute("type", "password");
});
