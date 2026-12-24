/**
 * Loads `.env` into `process.env` for tsx-run scripts.
 * Must be imported before any `@/config/env` import so validation sees the
 * loaded values. Next.js loads `.env` itself; only standalone scripts need this.
 *
 * @author Maruf Bepary
 */
if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile();
  } catch {
    // .env file may not exist or may have already been loaded
  }
}
