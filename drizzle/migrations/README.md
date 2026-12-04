# Drizzle Migrations

The migration history was squashed into a single baseline (`0000_*`) matching `drizzle/schemas/*.ts`.

- Generate new migrations with `pnpm db:generate`.
- Apply migrations with `pnpm db:migrate` (do not edit already-applied migration files or renumber existing entries).
