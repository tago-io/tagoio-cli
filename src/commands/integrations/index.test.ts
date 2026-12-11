import { describe, expect, test } from "vitest";

import { handlePositiveInteger } from "./index.js";

describe("handlePositiveInteger", () => {
  test("parses a positive integer", () => {
    expect(handlePositiveInteger("25", undefined)).toBe(25);
  });

  // The SDK sends `amount || 20`, so 0 would quietly list 20 items.
  // Number() would read "0x10" as 16 and "1e2" as 100.
  test.each(["", "0", "-5", "2.5", "abc", "0x10", "1e2", " 2 "])("rejects %j", (value) => {
    expect(() => handlePositiveInteger(value, undefined)).toThrow("is not a positive integer");
  });
});
