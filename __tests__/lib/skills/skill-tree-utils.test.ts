import { describe, expect, it } from "vitest";
import { cleanPath } from "@/lib/skills/skill-tree-utils";
import { buildSkillTree } from "@/lib/skills/build-skill-tree";
import { addOrUpdateFile } from "@/lib/skills/add-or-update-file";
import { deleteFile } from "@/lib/skills/delete-file";
import { deleteFolderPath } from "@/lib/skills/delete-folder-path";
import { getAllFolders } from "@/lib/skills/get-all-folders";
import { moveFile } from "@/lib/skills/move-file";
import { renameFilePath } from "@/lib/skills/rename-file-path";
import { renameFolderPath } from "@/lib/skills/rename-folder-path";
import type { SkillBundledFile } from "@/types/skill/skill";

describe("skill-tree-utils", () => {
  describe("cleanPath", () => {
    it("strips leading/trailing slashes and normalises backslashes", () => {
      expect(cleanPath("/references/guide.md/")).toBe("references/guide.md");
      expect(cleanPath("\\scripts\\run.sh")).toBe("scripts/run.sh");
      expect(cleanPath("  //a///b//c.txt  ")).toBe("a/b/c.txt");
    });
  });

  describe("buildSkillTree", () => {
    it("always pins root SKILL.md as the first node", () => {
      const tree = buildSkillTree([]);
      expect(tree).toHaveLength(1);
      expect(tree[0]).toEqual({
        id: "SKILL.md",
        name: "SKILL.md",
        path: "SKILL.md",
        type: "file",
        isRootSkillMd: true,
      });
    });

    it("organises nested directories and sorts folders before files", () => {
      const files: SkillBundledFile[] = [
        { path: "zebra.txt", content: "zebra" },
        { path: "references/guide.md", content: "guide" },
        { path: "references/sub/deep.md", content: "deep" },
        { path: "assets/logo.svg", content: "svg" },
        { path: "alpha.txt", content: "alpha" },
      ];

      const tree = buildSkillTree(files);

      // Root should have: SKILL.md, assets/, references/, alpha.txt, zebra.txt
      expect(tree.map((n) => n.name)).toEqual([
        "SKILL.md",
        "assets",
        "references",
        "alpha.txt",
        "zebra.txt",
      ]);

      const assetsFolder = tree.find((n) => n.name === "assets")!;
      expect(assetsFolder.type).toBe("folder");
      expect(assetsFolder.children?.map((c) => c.name)).toEqual(["logo.svg"]);

      const refFolder = tree.find((n) => n.name === "references")!;
      expect(refFolder.type).toBe("folder");
      expect(refFolder.children?.map((c) => c.name)).toEqual(["sub", "guide.md"]);

      const subFolder = refFolder.children?.find((c) => c.name === "sub")!;
      expect(subFolder.type).toBe("folder");
      expect(subFolder.children?.map((c) => c.name)).toEqual(["deep.md"]);
    });

    it("supports registering empty folders", () => {
      const tree = buildSkillTree([], ["empty-dir", "references/empty-sub"]);
      const emptyDir = tree.find((n) => n.name === "empty-dir");
      expect(emptyDir).toBeDefined();
      expect(emptyDir?.type).toBe("folder");
      expect(emptyDir?.children).toEqual([]);

      const refFolder = tree.find((n) => n.name === "references");
      expect(refFolder).toBeDefined();
      expect(refFolder?.children?.find((c) => c.name === "empty-sub")).toBeDefined();
    });

    it("correctly sorts large lists of files with SKILL.md remaining first", () => {
      const files: SkillBundledFile[] = Array.from({ length: 60 }, (_, i) => ({
        path: `z-file-${String(60 - i).padStart(2, "0")}.txt`,
        content: `content-${i}`,
      }));
      const tree = buildSkillTree(files);
      expect(tree[0].name).toBe("SKILL.md");
      expect(tree[0].isRootSkillMd).toBe(true);
      expect(tree).toHaveLength(61);
    });

    // Exercises the comparator against a root-level tree containing many
    // folders and files, so the sort performs a large number of comparisons
    // rather than the single comparison an empty file list produces.
    it("pins root SKILL.md first when sorting a mixed folder and file tree", () => {
      const files: SkillBundledFile[] = [
        { path: "zeta.txt", content: "z" },
        { path: "references/guide.md", content: "g" },
        { path: "assets/logo.svg", content: "l" },
        { path: "alpha.txt", content: "a" },
        { path: "scripts/run.sh", content: "s" },
        { path: "docs/api/endpoints.md", content: "e" },
        { path: "beta.md", content: "b" },
      ];

      const tree = buildSkillTree(files);

      expect(tree[0]).toEqual({
        id: "SKILL.md",
        name: "SKILL.md",
        path: "SKILL.md",
        type: "file",
        isRootSkillMd: true,
      });

      // Folders sort before files; files sort alphabetically after SKILL.md.
      expect(tree.map((n) => n.name)).toEqual([
        "SKILL.md",
        "assets",
        "docs",
        "references",
        "scripts",
        "alpha.txt",
        "beta.md",
        "zeta.txt",
      ]);

      // Exactly one root SKILL.md, and it is not duplicated into any folder.
      expect(tree.filter((n) => n.isRootSkillMd)).toHaveLength(1);
      expect(tree.slice(1).every((n) => n.isRootSkillMd === undefined)).toBe(true);
    });

    it("ignores duplicate or SKILL.md inside files array", () => {
      const files: SkillBundledFile[] = [
        { path: "SKILL.md", content: "duplicate" },
        { path: "", content: "empty path" },
        { path: "notes.md", content: "notes" },
      ];
      const tree = buildSkillTree(files);
      const skillNodes = tree.filter((n) => n.name === "SKILL.md");
      expect(skillNodes).toHaveLength(1);
      expect(tree.some((n) => n.path === "")).toBe(false);
    });

    it("maintains comparator anti-symmetry keeping SKILL.md first regardless of folder/file order", () => {
      const files: SkillBundledFile[] = Array.from({ length: 20 }, (_, i) => ({
        path: i % 2 === 0 ? `dir-${i}/a.md` : `file-${i}.md`,
        content: "x",
      }));
      const tree = buildSkillTree(files);
      expect(tree[0].name).toBe("SKILL.md");
      expect(tree[0].isRootSkillMd).toBe(true);
    });
  });

  describe("renameFilePath", () => {
    it("renames specific file path and retains other files", () => {
      const files: SkillBundledFile[] = [
        { path: "references/guide.md", content: "guide" },
        { path: "scripts/run.sh", content: "sh" },
      ];

      const updated = renameFilePath(
        files,
        "references/guide.md",
        "references/overview.md",
      );
      expect(updated[0].path).toBe("references/overview.md");
      expect(updated[1].path).toBe("scripts/run.sh");
    });

    it("returns unchanged files when new path is empty or same as old path", () => {
      const files: SkillBundledFile[] = [{ path: "a.txt", content: "a" }];
      expect(renameFilePath(files, "a.txt", "")).toEqual(files);
      expect(renameFilePath(files, "a.txt", "a.txt")).toEqual(files);
    });
  });

  describe("renameFolderPath", () => {
    it("renames folder prefix for all contained subfiles", () => {
      const files: SkillBundledFile[] = [
        { path: "docs/getting-started.md", content: "c1" },
        { path: "docs/api/endpoints.md", content: "c2" },
        { path: "scripts/run.sh", content: "c3" },
      ];

      const updated = renameFolderPath(files, "docs", "references");
      expect(updated.map((f) => f.path)).toEqual([
        "references/getting-started.md",
        "references/api/endpoints.md",
        "scripts/run.sh",
      ]);
    });

    it("returns unchanged files when new folder path is empty or same as old folder path", () => {
      const files: SkillBundledFile[] = [{ path: "docs/a.txt", content: "a" }];
      expect(renameFolderPath(files, "docs", "")).toEqual(files);
      expect(renameFolderPath(files, "docs", "docs")).toEqual(files);
    });
  });

  describe("deleteFolderPath", () => {
    it("removes all files within target folder", () => {
      const files: SkillBundledFile[] = [
        { path: "references/guide.md", content: "c1" },
        { path: "references/sub/deep.md", content: "c2" },
        { path: "scripts/run.sh", content: "c3" },
      ];

      const updated = deleteFolderPath(files, "references");
      expect(updated).toEqual([{ path: "scripts/run.sh", content: "c3" }]);
    });
  });

  describe("addOrUpdateFile", () => {
    it("adds a new file when not present", () => {
      const files: SkillBundledFile[] = [{ path: "a.txt", content: "a" }];
      const updated = addOrUpdateFile(files, { path: "b.txt", content: "b" });
      expect(updated).toHaveLength(2);
      expect(updated[1].path).toBe("b.txt");
    });

    it("updates existing file when path matches", () => {
      const files: SkillBundledFile[] = [{ path: "a.txt", content: "a" }];
      const updated = addOrUpdateFile(files, {
        path: "/a.txt/",
        content: "new content",
      });
      expect(updated).toHaveLength(1);
      expect(updated[0].content).toBe("new content");
    });
  });

  describe("deleteFile", () => {
    it("deletes specified file by path", () => {
      const files: SkillBundledFile[] = [
        { path: "a.txt", content: "a" },
        { path: "b.txt", content: "b" },
      ];
      const updated = deleteFile(files, "a.txt");
      expect(updated).toEqual([{ path: "b.txt", content: "b" }]);
    });
  });

  describe("moveFile", () => {
    it("moves a file from root to a subfolder", () => {
      const files: SkillBundledFile[] = [
        { path: "guide.md", content: "guide" },
        { path: "scripts/run.sh", content: "sh" },
      ];
      const res = moveFile(files, "guide.md", "references");
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.newPath).toBe("references/guide.md");
        expect(res.value.files[0].path).toBe("references/guide.md");
        expect(res.value.files[1].path).toBe("scripts/run.sh");
      }
    });

    it("moves a file from a subfolder to root", () => {
      const files: SkillBundledFile[] = [
        { path: "references/guide.md", content: "guide" },
      ];
      const res = moveFile(files, "references/guide.md", "");
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.newPath).toBe("guide.md");
        expect(res.value.files[0].path).toBe("guide.md");
      }
    });

    it("returns error if target path already exists", () => {
      const files: SkillBundledFile[] = [
        { path: "guide.md", content: "guide 1" },
        { path: "references/guide.md", content: "guide 2" },
      ];
      const res = moveFile(files, "guide.md", "references");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "CONFLICT",
          message: expect.stringMatching(/already exists/),
        }),
      });
    });

    it("returns original files when destination is the same as current location", () => {
      const files: SkillBundledFile[] = [
        { path: "docs/guide.md", content: "guide" },
      ];
      const res = moveFile(files, "docs/guide.md", "docs");
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.newPath).toBe("docs/guide.md");
        expect(res.value.files).toBe(files);
      }
    });

    it("rejects traversal, backslashes, control chars, depth > 5, reserved segments, and root SKILL.md", () => {
      const files: SkillBundledFile[] = [
        { path: "guide.md", content: "guide" },
        { path: "SKILL.md", content: "root" },
      ];

      const invalidCases: Array<[string, string]> = [
        ["guide.md", "../evil"],
        ["guide.md", "a/../b"],
        ["guide.md", "a\\b"],
        ["guide.md", "a/b/c/d/e"],
        ["guide.md", "__MACOSX"],
        ["guide.md", "bad\u0000dir"],
        ["SKILL.md", ""],
        ["", "references"],
        ["a\\b.md", "references"],
      ];

      for (const [src, dest] of invalidCases) {
        const res = moveFile(files, src, dest);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.code).toBe("INVALID_INPUT");
        }
      }
    });

    it("rejects case-insensitive duplicates and ancestor/descendant collisions", () => {
      const caseDupFiles: SkillBundledFile[] = [
        { path: "guide.md", content: "1" },
        { path: "references/GUIDE.md", content: "2" },
      ];
      const caseRes = moveFile(caseDupFiles, "guide.md", "references");
      expect(caseRes.ok).toBe(false);
      if (!caseRes.ok) {
        expect(caseRes.error.code).toBe("CONFLICT");
      }

      const fileAsFolderFiles: SkillBundledFile[] = [
        { path: "guide.md", content: "1" },
        { path: "references", content: "file named references" },
      ];
      const ancRes = moveFile(fileAsFolderFiles, "guide.md", "references");
      expect(ancRes.ok).toBe(false);
      if (!ancRes.ok) {
        expect(ancRes.error.code).toBe("CONFLICT");
      }

      const folderAsFileFiles: SkillBundledFile[] = [
        { path: "sub/references", content: "1" },
        { path: "references/guide.md", content: "2" },
      ];
      const descRes = moveFile(folderAsFileFiles, "sub/references", "");
      expect(descRes.ok).toBe(false);
      if (!descRes.ok) {
        expect(descRes.error.code).toBe("CONFLICT");
      }
    });
  });

  describe("getAllFolders", () => {
    it("returns sorted unique folder paths from files and emptyFolders", () => {
      const files: SkillBundledFile[] = [
        { path: "references/sub/deep.md", content: "deep" },
        { path: "scripts/test.py", content: "py" },
        { path: "root.md", content: "root" },
      ];
      const folders = getAllFolders(files, ["assets", "references", "", "   /// "]);
      expect(folders).toEqual(["assets", "references", "references/sub", "scripts"]);
    });

    it("handles default empty array when emptyFolders is omitted", () => {
      const files: SkillBundledFile[] = [{ path: "a/b.txt", content: "b" }];
      expect(getAllFolders(files)).toEqual(["a"]);
    });
  });

  describe("addOrUpdateFile", () => {
    it("updates existing file while keeping other files intact", () => {
      const files: SkillBundledFile[] = [
        { path: "other.txt", content: "original other" },
        { path: "target.txt", content: "original target" },
      ];
      const updated = addOrUpdateFile(files, {
        path: "target.txt",
        content: "updated target",
      });
      expect(updated).toEqual([
        { path: "other.txt", content: "original other" },
        { path: "target.txt", content: "updated target" },
      ]);
    });
  });

  describe("buildSkillTree edge cases", () => {
    it("handles empty folder paths that clean to empty string", () => {
      const tree = buildSkillTree([], ["", "   ///  "]);
      expect(tree).toHaveLength(1);
      expect(tree[0].name).toBe("SKILL.md");
    });

    it("sorts multiple root files keeping SKILL.md first", () => {
      const files: SkillBundledFile[] = [
        { path: "z.txt", content: "" },
        { path: "y.txt", content: "" },
        { path: "x.txt", content: "" },
        { path: "w.txt", content: "" },
        { path: "v.txt", content: "" },
        { path: "u.txt", content: "" },
        { path: "t.txt", content: "" },
        { path: "s.txt", content: "" },
        { path: "r.txt", content: "" },
        { path: "q.txt", content: "" },
        { path: "p.txt", content: "" },
        { path: "a.txt", content: "" },
      ];
      const tree = buildSkillTree(files);
      expect(tree[0].name).toBe("SKILL.md");
      expect(tree[1].name).toBe("a.txt");
    });

    it("keeps the root SKILL.md node first even when a root file sorts before it", () => {
      // The comparator short-circuits on isRootSkillMd, so SKILL.md wins the
      // sort regardless of name or type ordering. "!SKILL.md".localeCompare("a.txt")
      // is positive, so without the early return SKILL.md would sort second.
      const files: SkillBundledFile[] = [
        { path: "!bang.txt", content: "bang" },
        { path: "a.txt", content: "a" },
      ];
      const tree = buildSkillTree(files);

      expect(tree.map((n) => n.name)).toEqual([
        "SKILL.md",
        "!bang.txt",
        "a.txt",
      ]);
      expect(tree[0].isRootSkillMd).toBe(true);
    });

    it("sorts folders ahead of files while still pinning SKILL.md at the root", () => {
      // Exercises the b.isRootSkillMd arm: SKILL.md is reached as the *second*
      // comparator argument when a sibling sorts ahead of it.
      const files: SkillBundledFile[] = [
        { path: "zzz/deep.txt", content: "deep" },
        { path: "zzz.txt", content: "z" },
      ];
      const tree = buildSkillTree(files);

      expect(tree.map((n) => n.name)).toEqual(["SKILL.md", "zzz", "zzz.txt"]);
      expect(tree[1].type).toBe("folder");
      expect(tree[2].type).toBe("file");
    });
  });
});


