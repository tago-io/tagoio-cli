import { describe, expect, test } from "vitest";

import { handlePositiveInteger } from "./index.js";

describe("handlePositiveInteger", () => {
  test("parses a positive integer", () => {
    expect(handlePositiveInteger("25", undefined)).toBe(25);
  });

  // The SDK sends `amount || 20`, so 0 would quietly list 20 items.
  test.each(["", "0", "-5", "2.5", "abc"])("rejects %j", (value) => {
    expect(() => handlePositiveInteger(value, undefined)).toThrow("is not a positive integer");
  });
});
