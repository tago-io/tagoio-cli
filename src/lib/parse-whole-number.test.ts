import { describe, expect, test } from "vitest";

import { handlePositiveInteger, parseWholeNumber } from "./parse-whole-number.js";

describe("parseWholeNumber", () => {
  test.each([
    ["0", 0],
    ["7", 7],
    ["100", 100],
  ])("reads %j as %d", (text, expected) => {
    expect(parseWholeNumber(text)).toBe(expected);
  });

  // Number() would accept every one of these.
  test.each(["", " 2 ", "0x10", "1e2", "2.0", "-1", "+3"])("rejects %j", (text) => {
    expect(parseWholeNumber(text)).toBeNaN();
  });
});

describe("handlePositiveInteger", () => {
  test("parses a positive integer", () => {
    expect(handlePositiveInteger("25", undefined)).toBe(25);
  });

  // The SDK sends `amount || 20`, so 0 would quietly list 20 items.
  test.each(["", "0", "-5", "2.5", "abc", "0x10", "1e2", " 2 "])("rejects %j", (value) => {
    expect(() => handlePositiveInteger(value, undefined)).toThrow("is not a positive integer");
  });
});
