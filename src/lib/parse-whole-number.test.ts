import { describe, expect, test } from "vitest";

import { parseWholeNumber } from "./parse-whole-number.js";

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
