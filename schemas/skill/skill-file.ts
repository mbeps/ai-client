import { z } from "zod";
import {
  SKILL_BODY_MAX_BYTES,
  SKILL_BUNDLE_MAX_BYTES,
  SKILL_FILE_MAX_BYTES,
  SKILL_FILE_MAX_COUNT,
  SKILL_FILE_MAX_DEPTH,
  SKILL_FILE_PATH_MAX_LENGTH,
  SKILL_RESERVED_PATHS,
} from "@/config/skills";
import { cleanPath } from "@/lib/skills/skill-tree-utils";
import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Single message for every path rule, so a tool that surfaces it can name the
 * constraint once instead of leaking seven competing Zod messages to the model.
 */
export const SKILL_FILE_PATH_ERROR =
  "Invalid skill file path. Use a relative path such as SKILL.md or references/guide.md. " +
  "No parent directory segments, no control characters, no reserved names, and a real file name at the end.";

const RESERVED_SEGMENTS = new Set(
  SKILL_RESERVED_PATHS.map((entry) => entry.toLowerCase()),
);

/**
 * True when any character is a C0 or C7 control character.
 *
 * Written as a code-point scan rather than a regex because the range literal is
 * flagged by lint, and a path is short enough that the scan costs nothing.
 *
 * @param raw - Candidate string to inspect for control characters
 * @returns True if raw string contains any ASCII control characters
 * @author Maruf Bepary
 */
function hasControlCharacter(raw: string): boolean {
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Thrown when a proposed skill write would push content past a configured limit.
 *
 * Carries a machine-readable code so a caller can distinguish a budget refusal
 * from a validation failure without matching on the message.
 */
export class SkillBundleBudgetError extends Error {
  readonly code = "SKILL_BUNDLE_BUDGET_EXCEEDED";

  constructor(message: string) {
    super(message);
    this.name = "SkillBundleBudgetError";
  }
}

/**
 * True when the path addresses the primary SKILL.md body.
 *
 * The body lives in the `content` column rather than in `files`, so callers must
 * route a write to the right place using this predicate.
 *
 * @param path - File path to inspect
 * @returns True if path points to root SKILL.md body file
 * @author Maruf Bepary
 */
export function isSkillBodyPath(path: string): boolean {
  return cleanPath(path).toLowerCase() === "skill.md";
}

/**
 * Returns `true` when any path in `paths` is a case-insensitive duplicate or
 * collides with a parent folder of another path (e.g. `"references"` and `"references/guide.md"`).
 *
 * @param paths - Candidate skill file paths
 * @returns True when a collision exists
 */
export function hasSkillPathCollision(paths: readonly string[]): boolean {
  const seen = new Set<string>();
  for (const p of paths) {
    const lower = cleanPath(p).toLowerCase();
    if (seen.has(lower)) return true;
    seen.add(lower);
  }
  for (const normalized of seen) {
    const segments = normalized.split("/");
    for (let i = 1; i < segments.length; i += 1) {
      if (seen.has(segments.slice(0, i).join("/"))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Validates a skill file path candidate against structure, depth, and character constraints.
 *
 * @param raw - Raw file path candidate to validate
 * @returns True if path conforms to depth, character, and naming rules
 * @author Maruf Bepary
 */
function isPathValid(raw: string): boolean {
  if (raw.length === 0) return false;

  // A trailing slash means the caller meant a folder. Empty folders have no
  // representation in the database, so this must fail loudly rather than
  // silently become a file with no extension.
  if (raw.endsWith("/")) return false;

  if (hasControlCharacter(raw)) return false;

  // cleanPath folds backslashes into forward slashes, so a backslash in the
  // input is a Windows-style traversal attempt rather than a valid separator.
  if (raw.includes("\\")) return false;

  const cleaned = cleanPath(raw);
  if (cleaned.length === 0) return false;
  if (cleaned.length > SKILL_FILE_PATH_MAX_LENGTH) return false;

  const segments = cleaned.split("/");
  if (segments.length > SKILL_FILE_MAX_DEPTH) return false;

  for (const segment of segments) {
    const trimmed = segment.trim();
    if (trimmed.length === 0 || trimmed === "." || trimmed === "..") {
      return false;
    }
    if (RESERVED_SEGMENTS.has(trimmed.toLowerCase())) {
      // SKILL.md is legal as the whole path because it is the body, but never as a
      // bundled file, and never as a folder name.
      if (cleaned.toLowerCase() === "skill.md") return true;
      return false;
    }
  }

  return true;
}

/**
 * Normalises the body path to a single canonical casing, so a model writing
 * `skill.md` and a human writing `SKILL.md` address the same stored column.
 *
 * @param raw - Path to normalize
 * @returns Normalized path with canonical SKILL.md casing if applicable
 * @author Maruf Bepary
 */
function normalisePath(raw: string): string {
  const cleaned = cleanPath(raw);
  return cleaned.toLowerCase() === "skill.md" ? "SKILL.md" : cleaned;
}

/**
 * Validates and normalises a skill file path.
 *
 * Normalisation happens on the way out, so a caller always stores the cleaned
 * form. Every rule shares one message, so a model receives one actionable string.
 */
export const skillFilePathSchema = z
  .string()
  .refine(isPathValid, { message: SKILL_FILE_PATH_ERROR })
  .transform(normalisePath);

/**
 * Validates and normalises a bundled reference file path inside `skill.files`.
 * Rejects `SKILL.md` (in any letter case) because the primary instructions body
 * lives in `skill.content`, never inside `skill.files`.
 */
export const skillBundledFilePathSchema = skillFilePathSchema.refine(
  (path) => !isSkillBodyPath(path),
  {
    message: "SKILL.md cannot be stored as a bundled reference file.",
  },
);

/**
 * Refuses a bundled file set that would blow the prompt budget.
 *
 * Runs against the proposed set, before any write, so a refusal leaves the
 * stored skill untouched.
 *
 * @param files - Array of bundled skill files to validate against limits
 * @throws {SkillBundleBudgetError} When file count, file size, or total bundle bytes exceed limits
 * @author Maruf Bepary
 */
export function assertSkillBundleWithinBudget(files: SkillBundledFile[]): void {
  if (files.length > SKILL_FILE_MAX_COUNT) {
    throw new SkillBundleBudgetError(
      `A skill may bundle at most ${SKILL_FILE_MAX_COUNT} reference files.`,
    );
  }

  let total = 0;
  for (const file of files) {
    const byteLength = Buffer.byteLength(file.content, "utf8");
    if (byteLength > SKILL_FILE_MAX_BYTES) {
      throw new SkillBundleBudgetError(
        `Reference file "${file.path}" exceeds the ${SKILL_FILE_MAX_BYTES} byte per-file limit.`,
      );
    }
    total += byteLength;
  }

  if (total > SKILL_BUNDLE_MAX_BYTES) {
    throw new SkillBundleBudgetError(
      `A skill may bundle at most ${SKILL_BUNDLE_MAX_BYTES} bytes of reference content.`,
    );
  }
}

/**
 * Refuses a SKILL.md body that would blow the prompt budget.
 *
 * @param content - Content string of primary SKILL.md file
 * @throws {SkillBundleBudgetError} When content length exceeds SKILL_BODY_MAX_BYTES
 * @author Maruf Bepary
 */
export function assertSkillBodyWithinBudget(content: string): void {
  if (Buffer.byteLength(content, "utf8") > SKILL_BODY_MAX_BYTES) {
    throw new SkillBundleBudgetError(
      `SKILL.md may be at most ${SKILL_BODY_MAX_BYTES} bytes.`,
    );
  }
}
