import { failWith } from "./command-helpers.js";
import { readInputFile } from "./read-input-file.js";

interface JSONFlagSourceOptions {
  json?: boolean;
}

interface JSONFlagSource {
  raw: string;
  /** What to name in a parse error: the flag, or the file path it came from. */
  label: string;
}

/**
 * @description Resolves a JSON flag that may arrive inline (`--flag '<json>'`)
 * or from a file (`--flag-file path`). Returns `undefined` when neither was
 * given. A wrong path or a directory fails as a CLI error (see `readInputFile`).
 */
function readJSONFlagSource(inline: string | undefined, file: string | undefined, flag: string, options: JSONFlagSourceOptions): JSONFlagSource | undefined {
  if (inline !== undefined && file !== undefined) {
    failWith(`${flag} and ${flag}-file cannot be used together.`, "conflicting_flags", options.json);
  }

  if (inline !== undefined) {
    return { raw: inline, label: flag };
  }

  if (file === undefined) {
    return undefined;
  }

  return { raw: readInputFile(file, options), label: file };
}

export { readJSONFlagSource };
export type { JSONFlagSource, JSONFlagSourceOptions };
