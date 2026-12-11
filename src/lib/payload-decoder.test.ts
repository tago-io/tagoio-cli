import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("./messages.js", () => ({
  errorHandler: vi.fn((message: string) => {
    throw new Error(message);
  }),
  errorHandlerJSON: vi.fn((message: string, code: string) => {
    throw new Error(`json:${code}:${message}`);
  }),
  successMSG: vi.fn(),
}));

const { countPayloadDecoderLines, resolvePayloadDecoderFlags, writePayloadDecoderOut } = await import("./payload-decoder.js");

const directory = mkdtempSync(join(tmpdir(), "payload-decoder-"));
const CODE = "// parser\npayload.push({ variable: 'ação', value: '✓' });\n";
const STORED = Buffer.from(CODE, "utf8").toString("base64");

function writeSource(name: string, content: string): string {
  const path = join(directory, name);
  writeFileSync(path, content);
  return path;
}

describe("resolvePayloadDecoderFlags", () => {
  test("returns undefined when neither flag is set", () => {
    expect(resolvePayloadDecoderFlags(undefined, undefined, {})).toBeUndefined();
  });

  // The API keeps only the base64-alphabet characters of whatever it gets, so
  // sending the code as-is would store a broken parser.
  test("encodes the file as base64, keeping non-ASCII characters", () => {
    const path = writeSource("parser.js", CODE);

    const sent = resolvePayloadDecoderFlags(path, undefined, {});

    expect(sent).toBe(STORED);
  });

  test("--remove-payload-decoder sends an empty string", () => {
    expect(resolvePayloadDecoderFlags(undefined, true, {})).toBe("");
  });

  test("both flags together fail with conflicting_flags", () => {
    expect(() => resolvePayloadDecoderFlags("parser.js", true, { json: true })).toThrow(/json:conflicting_flags/);
  });

  test("an empty file fails instead of clearing the parser", () => {
    const path = writeSource("empty.js", "  \n");

    expect(() => resolvePayloadDecoderFlags(path, undefined, { json: true })).toThrow(/json:empty_payload_decoder/);
  });

  test("a missing file fails with file_not_found", () => {
    expect(() => resolvePayloadDecoderFlags(join(directory, "missing.js"), undefined, { json: true })).toThrow(/json:file_not_found/);
  });
});

describe("countPayloadDecoderLines", () => {
  test("counts the non-blank lines of the decoded parser", () => {
    expect(countPayloadDecoderLines(STORED)).toBe(2);
  });

  test("is 0 when no parser is set", () => {
    expect(countPayloadDecoderLines(null)).toBe(0);
    expect(countPayloadDecoderLines(undefined)).toBe(0);
  });
});

describe("writePayloadDecoderOut", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("writes the decoded parser to a file", () => {
    const target = join(directory, "out.js");

    writePayloadDecoderOut({ stored: STORED, target, owner: 'connector "A"' });

    expect(readFileSync(target, "utf8")).toBe(CODE);
  });

  test("- writes only the decoded parser to stdout", () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    writePayloadDecoderOut({ stored: STORED, target: "-", owner: 'connector "A"' });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(stdoutSpy).toHaveBeenCalledWith(CODE);
  });

  test("fails with no_payload_decoder when none is set", () => {
    expect(() => writePayloadDecoderOut({ stored: null, target: "-", owner: 'network "B"', json: true })).toThrow(
      /json:no_payload_decoder:The network "B" has no payload decoder/,
    );
  });

  test("an unwritable path fails with write_failed", () => {
    const target = join(directory, "no-such-dir", "out.js");

    expect(() => writePayloadDecoderOut({ stored: STORED, target, owner: 'connector "A"', json: true })).toThrow(/json:write_failed/);
  });

  test("--json with a file target acknowledges on stdout", () => {
    const target = join(directory, "ack.js");
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    writePayloadDecoderOut({ stored: STORED, target, owner: 'connector "A"', json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ written: target });
    expect(readFileSync(target, "utf8")).toBe(CODE);
  });
});
