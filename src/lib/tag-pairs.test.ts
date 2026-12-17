import { describe, expect, test, vi } from "vitest";

vi.mock("./messages.js", () => ({
  errorHandler: vi.fn((message: string) => {
    throw new Error(message);
  }),
  errorHandlerJSON: vi.fn((message: string, code: string) => {
    throw new Error(`json:${code}:${message}`);
  }),
}));

const { appendTags, assertTagMode, buildTagPairs, combineTags, mergeTags, readsStoredTags } = await import("./tag-pairs.js");

const STORED = [
  { key: "organization_id", value: "A" },
  { key: "env", value: "staging" },
  { key: "organization_id", value: "B" },
];

describe("buildTagPairs", () => {
  test("pairs keys and values by index, with an empty value for a missing one", () => {
    expect(buildTagPairs(["a", "b"], ["1"])).toEqual([
      { key: "a", value: "1" },
      { key: "b", value: "" },
    ]);
  });
});

describe("mergeTags", () => {
  test("keeps a repeated key that was not passed and overwrites the key passed in place", () => {
    expect(mergeTags(STORED, [{ key: "env", value: "prod" }])).toEqual([
      { key: "organization_id", value: "A" },
      { key: "env", value: "prod" },
      { key: "organization_id", value: "B" },
    ]);
  });

  test("a repeated key passed ends with only the value given", () => {
    expect(mergeTags(STORED, [{ key: "organization_id", value: "C" }])).toEqual([
      { key: "organization_id", value: "C" },
      { key: "env", value: "staging" },
    ]);
  });

  test("a key given twice in one call keeps only the last value", () => {
    const incoming = buildTagPairs(["zone", "zone"], ["a", "b"]);
    expect(mergeTags([{ key: "zone", value: "old" }], incoming)).toEqual([{ key: "zone", value: "b" }]);
  });

  test("a new key goes at the end", () => {
    expect(mergeTags([{ key: "a", value: "1" }], [{ key: "b", value: "2" }])).toEqual([
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ]);
  });
});

describe("appendTags", () => {
  test("adds another value to a key that already exists", () => {
    expect(appendTags(STORED, [{ key: "organization_id", value: "C" }])).toEqual([...STORED, { key: "organization_id", value: "C" }]);
  });

  test("does not repeat a pair that is already stored", () => {
    expect(appendTags(STORED, [{ key: "organization_id", value: "B" }])).toEqual(STORED);
  });

  test("a key given twice in one call with different values adds both", () => {
    const incoming = buildTagPairs(["zone", "zone"], ["a", "b"]);
    expect(appendTags([{ key: "zone", value: "old" }], incoming)).toEqual([
      { key: "zone", value: "old" },
      { key: "zone", value: "a" },
      { key: "zone", value: "b" },
    ]);
  });

  test("does not repeat a pair given twice", () => {
    const pair = { key: "zone", value: "a" };
    expect(appendTags([], [pair, pair])).toEqual([pair]);
  });
});

describe("combineTags and readsStoredTags", () => {
  const incoming = [{ key: "env", value: "prod" }];

  test("without a mode the tags given replace the stored ones, and nothing is read", () => {
    expect(combineTags(STORED, incoming, {})).toEqual(incoming);
    expect(readsStoredTags({ tagkey: ["env"] })).toBe(false);
  });

  test("--merge-tags and --append-tags read the stored tags when a tag is given", () => {
    expect(readsStoredTags({ tagkey: ["env"], mergeTags: true })).toBe(true);
    expect(readsStoredTags({ tagkey: ["env"], appendTags: true })).toBe(true);
    expect(readsStoredTags({ tagkey: [], appendTags: true })).toBe(false);
  });

  test("each mode picks its helper", () => {
    expect(combineTags(STORED, incoming, { mergeTags: true })).toEqual(mergeTags(STORED, incoming));
    expect(combineTags(STORED, incoming, { appendTags: true })).toEqual(appendTags(STORED, incoming));
  });
});

describe("assertTagMode", () => {
  test("--merge-tags with --append-tags fails with conflicting_flags", () => {
    expect(() => assertTagMode({ mergeTags: true, appendTags: true, json: true })).toThrow("json:conflicting_flags:");
  });

  test("one mode alone passes", () => {
    expect(() => assertTagMode({ appendTags: true })).not.toThrow();
  });
});
