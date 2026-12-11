import { writeFileSync } from "node:fs";

import { errorHandler, errorHandlerJSON, successMSG } from "./messages.js";
import { readInputFile } from "./read-input-file.js";

interface PayloadDecoderOptions {
  json?: boolean;
}

/** Sent as `payload_decoder` to clear it. The API stores `""` and `null` alike as `null`. */
const REMOVED_PAYLOAD_DECODER = "";

/** Target of `--payload-decoder-out` that means standard output instead of a file. */
const STDOUT_TARGET = "-";

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/**
 * @description Reads the parser source the user named in `--payload-decoder`
 * and encodes it for the API. Connectors, networks and devices all store
 * `payload_decoder` as base64, and the API does not validate it: plain code is
 * accepted and silently cut down to its base64-alphabet characters. Encoding
 * here is the only thing keeping the stored parser intact.
 */
function encodePayloadDecoderFile(path: string, options: PayloadDecoderOptions): string {
  const code = readInputFile(path, options);
  if (code.trim() === "") {
    failWith(`Payload decoder file ${path} is empty. Use --remove-payload-decoder to clear the parser.`, "empty_payload_decoder", options.json);
  }
  return Buffer.from(code, "utf8").toString("base64");
}

/**
 * @description Resolves the `--payload-decoder <file>` / `--remove-payload-decoder`
 * pair into the value to send, or `undefined` when neither flag was given.
 */
function resolvePayloadDecoderFlags(file: string | undefined, remove: boolean | undefined, options: PayloadDecoderOptions): string | undefined {
  if (file !== undefined && remove) {
    failWith("Pass only one of --payload-decoder or --remove-payload-decoder.", "conflicting_flags", options.json);
  }
  if (remove) {
    return REMOVED_PAYLOAD_DECODER;
  }
  return file === undefined ? undefined : encodePayloadDecoderFile(file, options);
}

/** Turns the stored base64 back into the parser source. */
function decodePayloadDecoder(stored: string): string {
  return Buffer.from(stored, "base64").toString("utf8");
}

/** Line count of the stored parser, for the human views; 0 when none is set. */
function countPayloadDecoderLines(stored: string | null | undefined): number {
  if (!stored) {
    return 0;
  }
  return decodePayloadDecoder(stored)
    .split("\n")
    .filter((line) => line.trim() !== "").length;
}

interface WritePayloadDecoderParams {
  stored: string | null | undefined;
  /** File path, or `-` for standard output. */
  target: string;
  /** What owns the parser, for messages: `connector "LoRa Sensor"`. */
  owner: string;
  json?: boolean;
}

/**
 * @description Writes the decoded parser for `--payload-decoder-out`. To
 * standard output it goes alone, so `> parser.js` captures the code and
 * nothing else.
 */
function writePayloadDecoderOut(params: WritePayloadDecoderParams): void {
  if (!params.stored) {
    failWith(`The ${params.owner} has no payload decoder.`, "no_payload_decoder", params.json);
  }
  const code = decodePayloadDecoder(params.stored);
  if (params.target === STDOUT_TARGET) {
    process.stdout.write(code);
    return;
  }
  try {
    writeFileSync(params.target, code, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    failWith(`Could not write the payload decoder to ${params.target}: ${detail}`, "write_failed", params.json);
  }
  if (params.json) {
    process.stdout.write(`${JSON.stringify({ written: params.target })}\n`);
    return;
  }
  successMSG(`Payload decoder of the ${params.owner} written to ${params.target}.`);
}

export { countPayloadDecoderLines, resolvePayloadDecoderFlags, STDOUT_TARGET, writePayloadDecoderOut };
export type { PayloadDecoderOptions, WritePayloadDecoderParams };
