import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, test, vi } from "vitest";

const readSyncSpy = vi.hoisted(() => ({ failNext: 0 }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    readSync: vi.fn((...args: Parameters<typeof actual.readSync>) => {
      if (readSyncSpy.failNext > 0) {
        readSyncSpy.failNext -= 1;
        throw Object.assign(new Error("EAGAIN: resource temporarily unavailable, read"), { code: "EAGAIN" });
      }
      return actual.readSync(...args);
    }),
  };
});

vi.mock("./messages.js", () => ({
  errorHandler: vi.fn((message: string) => {
    throw new Error(message);
  }),
  errorHandlerJSON: vi.fn((message: string, code: string) => {
    throw new Error(`json:${code}:${message}`);
  }),
}));

const { readInputFile } = await import("./read-input-file.js");

const directory = mkdtempSync(join(tmpdir(), "read-input-file-"));

describe("readInputFile", () => {
  test("returns the file content", () => {
    const path = join(directory, "body.md");
    writeFileSync(path, "Hello $name$");

    expect(readInputFile(path, {})).toBe("Hello $name$");
  });

  /** Stands in for `<(jq ...)` and `/dev/stdin`: exists, is not a regular file, and reads fine. */
  test("a path that is not a regular file but not a directory is read", () => {
    expect(readInputFile("/dev/null", {})).toBe("");
  });

  /** A slow writer on `/dev/stdin`: the first reads find the pipe empty and non-blocking. */
  test("a pipe read that finds no data yet is retried instead of failing", () => {
    readSyncSpy.failNext = 2;

    expect(readInputFile("/dev/null", {})).toBe("");
    expect(readSyncSpy.failNext).toBe(0);
  });

  test("a missing path fails with file_not_found", () => {
    expect(() => readInputFile(join(directory, "missing.md"), {})).toThrow(/^file_not_found: File not found/);
  });

  /** A bare readFileSync throws EISDIR with a stack trace. */
  test("a directory fails with file_not_found", () => {
    expect(() => readInputFile(directory, {})).toThrow(/^file_not_found: Not a file/);
  });

  test("--json errors carry the code", () => {
    expect(() => readInputFile(directory, { json: true })).toThrow(/^json:file_not_found:Not a file/);
  });
});
