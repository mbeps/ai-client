import { AppException } from "@/lib/error/app-exception";
import { parseSkillMarkdown } from "@/lib/skills/parse-skill-markdown";
import { parseZipBuffer } from "@/lib/skills/parse-zip-buffer";
import type { ParsedSkill } from "@/types/lib/skills/parse-skill-markdown";
import type { ZipEntry } from "@/types/lib/utils/zip-bounds";
import type { SkillBundledFile } from "@/types/skill/skill";

/** ZIP archive entry paired with its normalized forward-slash relative path. */
interface NormalizedZipEntry {
  entry: ZipEntry;
  normalizedPath: string;
}

/**
 * Normalizes a ZIP entry path to forward slashes without leading `./` or `/`.
 *
 * @param raw - Raw entry path from the archive
 * @returns Cleaned relative path
 */
function normalizeZipPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "");
}

/**
 * Determines whether os artifact.
 *
 * @param cleanPath - Target clean path
 * @returns The resolved result
 * @author Maruf Bepary
 */
function isOsArtifact(cleanPath: string): boolean {
  return cleanPath.split("/").some((segment) => {
    const lower = segment.toLowerCase();
    return lower === "__macosx" || lower === ".ds_store";
  });
}

/**
 * Determines whether all non-OS files share the common root folder prefix of SKILL.md.
 *
 * @param entries - Target entries
 * @param skillEntry - Target skill entry
 * @returns The resolved result
 * @author Maruf Bepary
 */
function determineRootPrefix(
  entries: NormalizedZipEntry[],
  skillEntry?: NormalizedZipEntry,
): string {
  if (!skillEntry) return "";
  const slashIdx = skillEntry.normalizedPath.lastIndexOf("/");
  if (slashIdx === -1) return "";
  const prefix = skillEntry.normalizedPath.substring(0, slashIdx + 1);

  const nonOsEntries = entries.filter(
    (e) => !isOsArtifact(e.normalizedPath) && !e.normalizedPath.endsWith("/"),
  );

  return nonOsEntries.every((e) => e.normalizedPath.startsWith(prefix))
    ? prefix
    : "";
}

/**
 * Resolves entry relative path.
 *
 * @param cleanPath - Target clean path
 * @param rootPrefix - Target root prefix
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveEntryRelativePath(
  cleanPath: string,
  rootPrefix: string,
): string | null {
  if (isOsArtifact(cleanPath)) {
    return null;
  }
  const rel =
    rootPrefix && cleanPath.startsWith(rootPrefix)
      ? cleanPath.substring(rootPrefix.length)
      : cleanPath;
  return !rel || rel.endsWith("/") ? null : rel;
}

/**
 * Filters out OS noise and extracts bundled reference files relative to the skill root.
 *
 * @param entries - Target entries
 * @param skillEntry - Target skill entry
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveBundledFiles(
  entries: NormalizedZipEntry[],
  skillEntry?: NormalizedZipEntry,
): SkillBundledFile[] {
  const rootPrefix = determineRootPrefix(entries, skillEntry);
  const files: SkillBundledFile[] = [];

  for (const item of entries) {
    if (
      item.entry.isDirectory ||
      (skillEntry && item.entry.path === skillEntry.entry.path)
    ) {
      continue;
    }

    const relativePath = resolveEntryRelativePath(
      item.normalizedPath,
      rootPrefix,
    );
    if (relativePath) {
      files.push({
        path: relativePath,
        content: item.entry.data.toString("utf8"),
      });
    }
  }

  return files;
}

/**
 * Selects the entry with the fewest path segments from a list of normalized ZIP entries.
 *
 * @param entries - Candidate normalized ZIP entries
 * @returns Shallowest entry, or `undefined` if the list is empty
 */
function selectShallowestEntry(
  entries: NormalizedZipEntry[],
): NormalizedZipEntry | undefined {
  if (entries.length <= 1) return entries[0];
  return [...entries].sort(
    (a, b) =>
      a.normalizedPath.split("/").length - b.normalizedPath.split("/").length,
  )[0];
}

/**
 * Extracts a skill from an uploaded ZIP archive containing SKILL.md and optional reference files.
 *
 * @param buffer - Raw ZIP archive buffer or Uint8Array.
 * @param fallbackName - Default name to use if frontmatter name is absent.
 * @returns Parsed skill object with markdown content and bundled files.
 */
export function extractSkillFromZip(
  buffer: Buffer | Uint8Array,
  fallbackName = "uploaded-skill",
): ParsedSkill {
  const entriesRes = parseZipBuffer(buffer);
  if (!entriesRes.ok) {
    throw new AppException(entriesRes.error);
  }
  const normalizedEntries: NormalizedZipEntry[] = entriesRes.value.map(
    (entry) => ({
      entry,
      normalizedPath: normalizeZipPath(entry.path),
    }),
  );
  const candidateEntries = normalizedEntries.filter(
    (e) => !e.entry.isDirectory && !isOsArtifact(e.normalizedPath),
  );

  // Locate shallowest SKILL.md (case-insensitive) or any shallowest .md file
  const skillEntries = candidateEntries.filter((e) => {
    const lower = e.normalizedPath.toLowerCase();
    return lower === "skill.md" || lower.endsWith("/skill.md");
  });

  const skillEntry =
    selectShallowestEntry(skillEntries) ??
    selectShallowestEntry(
      candidateEntries.filter((e) =>
        e.normalizedPath.toLowerCase().endsWith(".md"),
      ),
    );

  const rawMarkdown = skillEntry ? skillEntry.entry.data.toString("utf8") : "";
  const parsed = parseSkillMarkdown(rawMarkdown, fallbackName);
  const files = resolveBundledFiles(normalizedEntries, skillEntry);

  return {
    ...parsed,
    files,
  };
}
