import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

const modules = import.meta.glob("../../drizzle/schemas/*-schema.ts", { eager: true });
const tables = Object.values(modules).flatMap((module) =>
  Object.values(module as Record<string, unknown>).filter((value) => is(value, PgTable)),
);

describe("Drizzle schema metadata", () => {
  it("resolves every table's indexes and foreign-key references", () => {
    expect(tables.length).toBeGreaterThan(20);
    for (const table of tables) {
      const config = getTableConfig(table as PgTable);
      expect(config.name).toBeTruthy();
      for (const fk of config.foreignKeys) {
        const reference = fk.reference();
        expect(reference.columns.length).toBeGreaterThan(0);
        expect(reference.columns).toHaveLength(reference.foreignColumns.length);
      }
    }
  });

  it("generates UUIDs and timestamps for columns with runtime defaults", () => {
    let defaultCount = 0;
    let updateCount = 0;
    for (const table of tables) {
      for (const column of getTableConfig(table as PgTable).columns) {
        if (column.defaultFn) {
          expect(column.defaultFn()).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i);
          defaultCount++;
        }
        if (column.onUpdateFn) {
          expect(column.onUpdateFn()).toBeInstanceOf(Date);
          updateCount++;
        }
      }
    }
    expect(defaultCount).toBeGreaterThan(0);
    expect(updateCount).toBeGreaterThan(0);
  });
});
