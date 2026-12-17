import type { TagsObj } from "@tago-io/sdk";

import { failWith } from "./command-helpers.js";

/** The tag flags every edit command shares. */
interface TagFlags {
  tagkey?: string[];
  tagvalue?: string[];
  mergeTags?: boolean;
  appendTags?: boolean;
  json?: boolean;
}

/** Zips the repeatable `--tagkey`/`--tagvalue` arrays into the SDK tag shape, by index. */
function buildTagPairs(keys?: string[], values?: string[]): TagsObj[] {
  return (keys ?? []).map((key, index) => ({ key, value: values?.[index] ?? "" }));
}

/**
 * --merge-tags: a key passed ends with only the value given, in the place of its
 * first stored value. Every tag with a key not passed stays, repeated keys included.
 */
function mergeTags(existing: TagsObj[], incoming: TagsObj[]): TagsObj[] {
  const given = new Map(incoming.map((tag) => [tag.key, tag.value]));
  const placed = new Set<string>();
  const merged: TagsObj[] = [];
  for (const tag of existing) {
    if (!given.has(tag.key)) {
      merged.push(tag);
    } else if (!placed.has(tag.key)) {
      merged.push({ key: tag.key, value: given.get(tag.key) as string });
      placed.add(tag.key);
    }
  }
  const added = [...given].filter(([key]) => !placed.has(key)).map(([key, value]) => ({ key, value }));
  return [...merged, ...added];
}

/** --append-tags: every stored tag stays and each pair given is added, unless that exact pair is already there. */
function appendTags(existing: TagsObj[], incoming: TagsObj[]): TagsObj[] {
  const appended = [...existing];
  for (const tag of incoming) {
    if (!appended.some((stored) => stored.key === tag.key && stored.value === tag.value)) {
      appended.push(tag);
    }
  }
  return appended;
}

/** True when the edit has to read the stored tags first: only --merge-tags and --append-tags build on them. */
function readsStoredTags(options: TagFlags): boolean {
  return Boolean(options.tagkey?.length) && Boolean(options.mergeTags || options.appendTags);
}

/** The tags to send: the ones given alone (the default replace), merged, or appended. */
function combineTags(existing: TagsObj[], incoming: TagsObj[], options: TagFlags): TagsObj[] {
  if (options.appendTags) {
    return appendTags(existing, incoming);
  }
  return options.mergeTags ? mergeTags(existing, incoming) : incoming;
}

function assertTagMode(options: TagFlags): void {
  if (options.mergeTags && options.appendTags) {
    failWith("--merge-tags and --append-tags cannot be used together.", "conflicting_flags", options.json);
  }
}

export { appendTags, assertTagMode, buildTagPairs, combineTags, mergeTags, readsStoredTags };
export type { TagFlags };
