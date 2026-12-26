/**
 * Recursively removes `propertyNames` from a JSON Schema object in place.
 * LLM function calling specifications (OpenAI, Anthropic, Gemini, Groq)
 * do not support JSON Schema `propertyNames` constraints.
 *
 * @param schema - Target JSON schema object, array, or primitive
 * @returns The mutated schema with propertyNames stripped
 * @author Maruf Bepary
 */
export function removePropertyNamesInPlace<T>(
  schema: T,
  visited: WeakSet<object> = new WeakSet(),
  isPropertyMap = false,
): T {
  if (schema == null || typeof schema !== "object") {
    return schema;
  }

  if (visited.has(schema)) {
    return schema;
  }
  visited.add(schema);

  if (Array.isArray(schema)) {
    for (const item of schema) {
      removePropertyNamesInPlace(item, visited, false);
    }
    return schema;
  }

  const record = schema as Record<string, unknown>;
  if (!isPropertyMap) {
    delete record.propertyNames;
  }

  for (const [key, value] of Object.entries(record)) {
    if (value && typeof value === "object") {
      removePropertyNamesInPlace(value, visited, key === "properties");
    }
  }

  return schema;
}

/** Sets `type: "object"` on a schema root that omits `type` and composition keywords. */
function ensureRootObjectType(root: unknown): void {
  if (!root || typeof root !== "object" || Array.isArray(root)) {
    return;
  }
  const obj = root as Record<string, unknown>;
  if (
    obj.type === undefined &&
    obj.anyOf === undefined &&
    obj.oneOf === undefined &&
    obj.allOf === undefined
  ) {
    obj.type = "object";
  }
}

/**
 * Cleans tool parameters/inputSchema of unsupported keywords before passing to AI SDK.
 *
 * @param toolDef - Tool definition containing inputSchema or parameters
 * @returns The tool definition with sanitized schema
 * @author Maruf Bepary
 */
export function cleanToolSchema<T>(toolDef: T): T {
  if (!toolDef || typeof toolDef !== "object") {
    return toolDef;
  }

  const def = toolDef as {
    inputSchema?: { jsonSchema?: unknown };
    parameters?: { jsonSchema?: unknown };
  };

  if (def.inputSchema) {
    const target = def.inputSchema.jsonSchema ?? def.inputSchema;
    removePropertyNamesInPlace(target);
    ensureRootObjectType(target);
  }

  if (def.parameters) {
    const target = def.parameters.jsonSchema ?? def.parameters;
    removePropertyNamesInPlace(target);
    ensureRootObjectType(target);
  }

  return toolDef;
}
