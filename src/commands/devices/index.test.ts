import { describe, expect, test } from "vitest";

import { handleNumber } from "./index.js";

describe("handleNumber", () => {
  test("parses a number", () => {
    expect(handleNumber("26", undefined)).toBe(26);
  });

  // `Number("")` is 0: an empty --chunk-retention would schedule every chunk
  // for deletion when the next period starts.
  test.each(["", "  ", "abc"])("rejects %j instead of reading it as a number", (value) => {
    expect(() => handleNumber(value, undefined)).toThrow("is not a number");
  });
});
