import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { cleanPath } from "@/lib/skills/skill-tree-utils";
import {
  hasSkillPathCollision,
  isSkillBodyPath,
  SKILL_FILE_PATH_ERROR,
  skillBundledFilePathSchema,
} from "@/schemas/skill/skill-file";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Moves a file from sourcePath to targetFolderPath (empty string or '/' for root).
 *
 * @param files - Target files
 * @param sourcePath - Target source path
 * @param targetFolderPath - Target target folder path
 * @returns Result wrapping the updated files and newPath
 * @author Maruf Bepary
 */
export function moveFile(
  files: SkillBundledFile[],
  sourcePath: string,
  targetFolderPath: string,
): Result<{ files: SkillBundledFile[]; newPath: string }, CommonError> {
  if (sourcePath.includes("\\") || targetFolderPath.includes("\\")) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: SKILL_FILE_PATH_ERROR,
    });
  }

  const cleanedSource = cleanPath(sourcePath);
  const cleanedFolder = cleanPath(targetFolderPath);

  if (!cleanedSource || isSkillBodyPath(cleanedSource)) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: SKILL_FILE_PATH_ERROR,
    });
  }

  const segments = cleanedSource.split("/");
  const fileName = segments[segments.length - 1];
  const candidatePath = cleanedFolder
    ? `${cleanedFolder}/${fileName}`
    : fileName;

  const parsed = skillBundledFilePathSchema.safeParse(candidatePath);
  if (!parsed.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: parsed.error.issues[0].message,
    });
  }

  const newPath = parsed.data;
  if (newPath === cleanedSource) {
    return ok({ files, newPath });
  }

  const otherPaths = files
    .filter(
      (f) => cleanPath(f.path).toLowerCase() !== cleanedSource.toLowerCase(),
    )
    .map((f) => f.path);

  if (hasSkillPathCollision([...otherPaths, newPath])) {
    return fail({
      code: ERROR_CODE.CONFLICT,
      message: `A file or folder "${newPath}" already exists or conflicts with the target destination.`,
    });
  }

  const updatedFiles = files.map((file) =>
    cleanPath(file.path) === cleanedSource ? { ...file, path: newPath } : file,
  );

  return ok({ files: updatedFiles, newPath });
}
