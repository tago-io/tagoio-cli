import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";

import { errorHandler, errorHandlerJSON } from "./messages.js";

interface ReadInputFileOptions {
  json?: boolean;
}

const PIPE_RETRY_DELAY_MS = 20;
const PIPE_CHUNK_BYTES = 64 * 1024;

/** Shared with json-flag-source.ts, which reads files through this module. */
function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/** Blocks the thread for a moment without spinning the CPU. */
function pause(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * One read from a pipe. Any `import` of `node:process` (commander and chalk
 * do it) makes Node switch stdin to non-blocking, so a read made before the
 * writer sends anything fails with EAGAIN instead of waiting. Wait, then try
 * again.
 */
function readChunk(fd: number, buffer: Buffer): number {
  for (;;) {
    try {
      return readSync(fd, buffer, 0, buffer.length, null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") {
        throw error;
      }
      pause(PIPE_RETRY_DELAY_MS);
    }
  }
}

/** Reads a pipe such as `/dev/stdin` or `<(jq ...)` until the writer closes it. */
function readPipe(path: string): string {
  const fd = openSync(path, "r");
  const buffer = Buffer.alloc(PIPE_CHUNK_BYTES);
  const chunks: Buffer[] = [];
  try {
    for (let bytes = readChunk(fd, buffer); bytes > 0; bytes = readChunk(fd, buffer)) {
      chunks.push(Buffer.from(buffer.subarray(0, bytes)));
    }
  } finally {
    closeSync(fd);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * @description Reads a file the user named in a flag. A bare `readFileSync`
 * on a wrong path or on a directory escapes as an unhandled Node ENOENT or
 * EISDIR with a stack trace; both become `file_not_found` CLI errors here.
 * Pipes such as `/dev/stdin` and `<(jq ...)` are read until the writer is
 * done, even when it is slow to start.
 */
function readInputFile(path: string, options: ReadInputFileOptions): string {
  if (!existsSync(path)) {
    failWith(`File not found: ${path}`, "file_not_found", options.json);
  }
  const stats = statSync(path);
  if (stats.isDirectory()) {
    failWith(`Not a file: ${path}`, "file_not_found", options.json);
  }
  return stats.isFile() ? readFileSync(path, "utf8") : readPipe(path);
}

export { failWith, readInputFile };
export type { ReadInputFileOptions };
