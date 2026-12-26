import { env } from "@/config/env";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "inngest", "abort-registry"]);

/** Handle stored in {@link ExecutionAbortRegistry} for an active cancellable run. */
interface RegisteredExecutionAbortHandle {
  controller: AbortController;
  release: () => void;
}

/**
 * Keyed in-memory registry of AbortControllers for active background executions
 * (`chat:<id>`, `translation:<id>`, `workflow:<id>`).
 * Allows stop/cancel/delete actions to terminate active HTTP provider loops in <1ms.
 *
 * ponytail: single-instance in-memory Map — only aborts executions running on the
 * same Node.js process. Backed by DB `ne(status, "failed")` guards and Inngest `cancelOn`
 * events; upgrade to Redis pub/sub when scaling horizontally across multiple instances.
 */
class ExecutionAbortRegistry {
  private controllers = new Map<
    string,
    { controller: AbortController; initiatorUserId?: string }
  >();

  /**
   * Registers a new AbortController for `key`. Aborts any prior controller
   * registered under the same key. Returns a conditional `release` handle that
   * only removes the entry if this exact controller is still active.
   */
  register(
    key: string,
    initiatorUserId?: string,
  ): RegisteredExecutionAbortHandle {
    const existing = this.controllers.get(key);
    if (existing) {
      log.debug("Aborting previous execution (key: {key})", { key });
      existing.controller.abort();
    }
    const controller = new AbortController();
    this.controllers.set(key, { controller, initiatorUserId });
    return {
      controller,
      release: () => {
        if (this.controllers.get(key)?.controller === controller) {
          this.controllers.delete(key);
          log.debug("Released active execution controller (key: {key})", {
            key,
          });
        }
      },
    };
  }

  /**
   * Returns the initiator user ID recorded for `key`, if known.
   */
  getInitiatorUserId(key: string): string | undefined {
    return this.controllers.get(key)?.initiatorUserId;
  }

  /**
   * Aborts and removes the controller registered under `key`.
   * Returns true if an active controller was found and aborted.
   */
  abort(key: string): boolean {
    const entry = this.controllers.get(key);
    if (!entry) {
      return false;
    }
    entry.controller.abort();
    this.controllers.delete(key);
    log.info("Aborted active execution (key: {key})", { key });
    return true;
  }

  /**
   * Checks whether an active controller exists for `key`.
   */
  has(key: string): boolean {
    return this.controllers.has(key);
  }

  /**
   * Removes the controller for `key` without aborting it.
   */
  delete(key: string): void {
    this.controllers.delete(key);
  }
}

const EXECUTION_ABORT_REGISTRY_KEY = Symbol.for(
  "ai-client.executionAbortRegistry",
);

/** Returns the process-local singleton {@link ExecutionAbortRegistry}. */
function getExecutionAbortRegistry(): ExecutionAbortRegistry {
  if (env.NODE_ENV !== "test" && !env.VITEST) {
    const g = globalThis as Record<symbol, ExecutionAbortRegistry | undefined>;
    if (!g[EXECUTION_ABORT_REGISTRY_KEY]) {
      g[EXECUTION_ABORT_REGISTRY_KEY] = new ExecutionAbortRegistry();
    }
    return g[EXECUTION_ABORT_REGISTRY_KEY];
  }
  return new ExecutionAbortRegistry();
}

/**
 * Singleton execution abort registry (persisted on `globalThis` outside tests).
 */
export const executionAbortRegistry = getExecutionAbortRegistry();
