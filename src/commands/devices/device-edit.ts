import { Resources, type DeviceEditInfo, type DeviceInfo, type TagsObj } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "../../lib/messages.js";
import { resolvePayloadDecoderFlags } from "../../lib/payload-decoder.js";
import { pickDeviceIDFromTagoIO } from "../../prompt/pick-device-id-from-tagoio.js";
import { MISSING_REGEX_CODE, MISSING_REGEX_MESSAGE, assertRetentionInRange, usesChunks } from "./device-create.js";

interface IOptions {
  environment?: string;
  name?: string;
  description?: string;
  active?: boolean;
  inactive?: boolean;
  network?: string;
  connector?: string;
  chunkRetention?: number;
  mutableRegex?: string;
  payloadDecoder?: string;
  removePayloadDecoder?: boolean;
  tagkey?: string[];
  tagvalue?: string[];
  mergeTags?: boolean;
  silent?: boolean;
  json?: boolean;
}

/**
 * `DeviceEditInfo` offers `parse_function` for the device's own parser, but the
 * API ignores it without an error. It takes `payload_decoder` in base64, the
 * field `devices.info` returns, and the SDK type leaves that one out.
 */
type DeviceEditPatch = DeviceEditInfo & { payload_decoder?: string };

interface OutputOptions {
  json?: boolean;
}

function failWith(message: string, code: string, useJSON: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(message);
}

/** Zips the repeatable `--tagkey`/`--tagvalue` arrays into the SDK tag shape, by index. */
function buildTagPairs(keys?: string[], values?: string[]): TagsObj[] {
  return (keys ?? []).map((key, index) => ({ key, value: values?.[index] ?? "" }));
}

/** Merges new tags into existing ones, overriding by key. */
function mergeTags(existing: TagsObj[], incoming: TagsObj[]): TagsObj[] {
  const byKey = new Map(existing.map((tag) => [tag.key, tag.value]));
  for (const tag of incoming) {
    byKey.set(tag.key, tag.value);
  }
  return [...byKey].map(([key, value]) => ({ key, value }));
}

/**
 * @description Shared edit path: applies a DeviceEditInfo patch to a device and
 * reports the result. `device-network` reuses this so both commands edit through
 * one code path.
 */
async function applyDeviceEdit(resources: Resources, id: string, patch: DeviceEditPatch, options: OutputOptions = {}): Promise<void> {
  await resources.devices.edit(id, patch).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Failed to edit device ${id}: ${message}`, "edit_failed", Boolean(options.json));
  });

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id, updated: true })}\n`);
    return;
  }

  successMSG(`Device ${id} updated.`);
}

/**
 * @description Checks that need no request, so a bad flag fails before the
 * device picker lists devices. An empty regex counts as missing, the same rule
 * device-create applies.
 */
function assertLocalFlags(options: IOptions) {
  const useJSON = Boolean(options.json);

  if (options.active && options.inactive) {
    failWith("Conflicting flags: pass only one of --active or --inactive.", "conflicting_flags", useJSON);
  }

  if (options.mutableRegex === "") {
    failWith(MISSING_REGEX_MESSAGE, MISSING_REGEX_CODE, useJSON);
  }
}

/**
 * @description Probed against a live profile: the API answers success and
 * drops --mutable-regex on a device that is not hybrid, and --chunk-retention
 * on a mutable one, so the device type is checked here. It also accepts any
 * retention up to 36 whatever the chunk period, so the documented range for
 * the device's period is checked as device-create does. A hybrid device that
 * has data needs no check: the API refuses a regex change and says why.
 */
function assertFlagsFitDevice(id: string, info: DeviceInfo | undefined, options: IOptions) {
  const useJSON = Boolean(options.json);
  const type = info?.type;

  if (options.mutableRegex !== undefined && type !== "hybrid") {
    failWith(`Device ${id} is ${type}; --mutable-regex applies only to hybrid devices.`, "invalid_flag", useJSON);
  }

  if (options.chunkRetention === undefined) {
    return;
  }

  // usesChunks is the rule shared with device-create; the "mutable" test only
  // narrows `info` so TypeScript sees its chunk_period.
  if (!info || !usesChunks(type) || info.type === "mutable") {
    failWith(`Device ${id} is ${type}; --chunk-retention applies only to immutable and hybrid devices.`, "invalid_flag", useJSON);
  }

  assertRetentionInRange(info.chunk_period, options.chunkRetention, useJSON);
}

/**
 * @description Reads the device only when a flag needs it: --mutable-regex
 * and --chunk-retention to check the type, and --merge-tags to keep the
 * existing tags. One read serves all three.
 */
async function readDeviceIfNeeded(resources: Resources, id: string, options: IOptions): Promise<DeviceInfo | undefined> {
  const needsType = options.mutableRegex !== undefined || options.chunkRetention !== undefined;
  const needsInfo = needsType || (Boolean(options.tagkey?.length) && options.mergeTags);
  if (!needsInfo) {
    return undefined;
  }

  return resources.devices.info(id).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Device ${id} not found: ${message}`, "not_found", Boolean(options.json));
  });
}

async function deviceEdit(idArg: string | undefined, options: IOptions) {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", Boolean(options.json));
  }

  assertLocalFlags(options);
  // Read the file before the picker, so a wrong path fails without listing devices.
  const payloadDecoder = resolvePayloadDecoderFlags(options.payloadDecoder, options.removePayloadDecoder, { json: options.json });
  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  let id = idArg;
  if (!id) {
    if (options.silent) {
      failWith("Missing required input: id", "missing_input", Boolean(options.json));
    }
    id = await pickDeviceIDFromTagoIO(resources);
  }

  // Build the patch from only the flags the user set.
  const patch: DeviceEditPatch = {};
  if (options.name !== undefined) {
    patch.name = options.name;
  }
  if (options.description !== undefined) {
    patch.description = options.description;
  }
  if (options.active || options.inactive) {
    patch.active = Boolean(options.active);
  }
  if (options.network !== undefined) {
    patch.network = options.network;
  }
  if (options.connector !== undefined) {
    patch.connector = options.connector;
  }
  if (options.chunkRetention !== undefined) {
    patch.chunk_retention = options.chunkRetention;
  }
  if (payloadDecoder !== undefined) {
    patch.payload_decoder = payloadDecoder;
  }

  const info = await readDeviceIfNeeded(resources, id, options);
  assertFlagsFitDevice(id, info, options);

  if (options.mutableRegex !== undefined) {
    patch.mutable_variable_regex = options.mutableRegex;
  }

  if (options.tagkey?.length) {
    const incoming = buildTagPairs(options.tagkey, options.tagvalue);
    if (options.mergeTags) {
      patch.tags = mergeTags(info?.tags ?? [], incoming);
    } else {
      patch.tags = incoming;
    }
  }

  if (Object.keys(patch).length === 0) {
    failWith("Nothing to update — pass at least one field to edit.", "no_changes", Boolean(options.json));
  }

  await applyDeviceEdit(resources, id, patch, { json: options.json });
}

export { deviceEdit, applyDeviceEdit, mergeTags, buildTagPairs };
