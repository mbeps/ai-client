import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SkillBundleUploader } from "@/components/skill/skill-bundle-uploader";

describe("SkillBundleUploader", () => {
  it("triggers file input via click, Enter, and Space on the dropzone", () => {
    const { container } = render(
      <SkillBundleUploader onUpload={vi.fn()} onCancel={vi.fn()} />,
    );

    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(fileInput, "click");

    const dropzone = screen.getByRole("button", {
      name: /upload skill bundle/i,
    });

    fireEvent.click(dropzone);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dropzone, { key: "Enter" });
    expect(clickSpy).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(dropzone, { key: " " });
    expect(clickSpy).toHaveBeenCalledTimes(3);
  });

  it("handles uppercase .ZIP extension and allows re-selecting the same file after reset", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn();
    const { container } = render(<SkillBundleUploader onUpload={onUpload} />);

    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const zipFile = new File(["zip-bytes"], "SKILL.ZIP", {
      type: "application/zip",
    });

    fireEvent.change(fileInput, { target: { files: [zipFile] } });

    expect(screen.getByText("SKILL.ZIP")).toBeInTheDocument();
    expect(fileInput.value).toBe("");

    // "Choose another file" button must be a sibling, not nested inside dropzone
    const dropzone = screen.getByRole("button", {
      name: /upload skill bundle/i,
    });
    const chooseAnotherBtn = screen.getByRole("button", {
      name: /choose another file/i,
    });
    expect(dropzone.contains(chooseAnotherBtn)).toBe(false);

    await user.click(chooseAnotherBtn);
    expect(screen.queryByText("SKILL.ZIP")).not.toBeInTheDocument();

    // Re-selecting the same file works because input value was reset
    fireEvent.change(fileInput, { target: { files: [zipFile] } });
    expect(screen.getByText("SKILL.ZIP")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /import skill/i }));
    expect(onUpload).toHaveBeenCalledWith(zipFile);
  });
});
