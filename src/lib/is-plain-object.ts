/** True for an object literal such as `{ a: 1 }`: not null and not an array. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export { isPlainObject };
