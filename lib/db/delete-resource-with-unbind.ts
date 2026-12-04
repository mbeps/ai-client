import { and, eq, getTableColumns, inArray } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/drizzle/db";
import { whereOwner } from "@/lib/db/where-owner";

/**
 * Searches an object's properties for a property matching the given field.
 *
 * @param source - Target source
 * @param field - Target field
 * @returns The resolved result
 * @author Maruf Bepary
 */
function findMatchingColumnKey(
  source: Record<string, unknown>,
  field: unknown,
): string | null {
  const fieldName = (field as { name?: unknown } | null | undefined)?.name;
  for (const [key, val] of Object.entries(source)) {
    if (val === field) {
      return key;
    }
    const valName = (val as { name?: unknown } | null | undefined)?.name;
    if (valName && valName === fieldName) {
      return key;
    }
  }
  return null;
}

/**
 * Searches a table object or its Drizzle columns for a property matching the field.
 *
 * @param tableObj - Target table obj
 * @param field - Target field
 * @returns The resolved result
 * @author Maruf Bepary
 */
function searchTableForField(tableObj: unknown, field: unknown): string | null {
  if (!tableObj || typeof tableObj !== "object") {
    return null;
  }

  const directMatch = findMatchingColumnKey(
    tableObj as Record<string, unknown>,
    field,
  );
  if (directMatch) {
    return directMatch;
  }

  try {
    const cols = getTableColumns(
      tableObj as unknown as Parameters<typeof getTableColumns>[0],
    );
    if (cols && typeof cols === "object") {
      return findMatchingColumnKey(cols as Record<string, unknown>, field);
    }
  } catch {
    // Table may not be a Drizzle table instance (e.g. in unit tests)
  }

  return null;
}

/**
 * Resolves the schema property key name for a given table and column/field.
 * Handles both string property names and Drizzle Column instances (e.g., PgColumn).
 *
 * @param table - The table containing the column
 * @param field - The field property name or Drizzle column object
 * @returns The property key name to pass to Drizzle `.set()`
 */
export function resolveFieldKey(table: unknown, field: unknown): string {
  if (typeof field === "string") {
    return field;
  }

  const tableMatch = searchTableForField(table, field);
  if (tableMatch) {
    return tableMatch;
  }

  if (field && typeof field === "object" && "table" in field && field.table) {
    const fieldTableMatch = searchTableForField(field.table, field);
    if (fieldTableMatch) {
      return fieldTableMatch;
    }
  }

  if (
    field &&
    typeof field === "object" &&
    "name" in field &&
    typeof field.name === "string"
  ) {
    return field.name;
  }

  return String(field);
}

/**
 * Deletes one or more resources after first unbinding them from another record (e.g., clearing a project_id from chats).
 *
 * @param resourceTable - The table containing the resource to delete
 * @param idOrIds - The ID or IDs of the resources
 * @param userId - The ID of the user
 * @param unbindOptions - Configuration for the unbind step (table and field to clear)
 */
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type OwnedPgTable = PgTable & { id: PgColumn; userId: PgColumn };

export async function deleteResourceWithUnbind(
  resourceTable: OwnedPgTable,
  idOrIds: string | string[],
  userId: string,
  unbindOptions: {
    table: PgTable & { userId?: PgColumn };
    field: string | PgColumn;
  },
  onBeforeDelete?: (tx: DbTransaction, ownedIds: string[]) => Promise<void>,
) {
  const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
  const fieldKey = resolveFieldKey(unbindOptions.table, unbindOptions.field);
  const unbindColumn = (
    typeof unbindOptions.field === "string"
      ? ((unbindOptions.table as unknown as Record<string, unknown>)?.[
          unbindOptions.field
        ] ?? unbindOptions.field)
      : unbindOptions.field
  ) as PgColumn;

  return await db.transaction(async (tx) => {
    const ownedRows = (await tx
      .select({ id: resourceTable.id })
      .from(resourceTable)
      .where(whereOwner(resourceTable, ids, userId))) as Array<{ id: string }>;

    const ownedIds = ownedRows.map((r) => r.id);
    if (ownedIds.length === 0) {
      return [];
    }

    // If the unbind table has a userId field, we should filter by it too.
    const unbindWhere = unbindOptions.table.userId
      ? and(
          inArray(unbindColumn, ownedIds),
          eq(unbindOptions.table.userId, userId),
        )
      : inArray(unbindColumn, ownedIds);

    await tx
      .update(unbindOptions.table)
      .set({ [fieldKey]: null })
      .where(unbindWhere);

    if (onBeforeDelete) {
      await onBeforeDelete(tx, ownedIds);
    }

    return (await tx
      .delete(resourceTable)
      .where(whereOwner(resourceTable, ownedIds, userId))
      .returning({ id: resourceTable.id })) as Array<{ id: string }>;
  });
}
