import { Resources, type DeviceEditInfo, type DeviceInfo, type TagsObj } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "../../lib/messages.js";
import { pickDeviceIDFromTagoIO } from "../../prompt/pick-device-id-from-tagoio.js";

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
  tagkey?: string[];
  tagvalue?: string[];
  mergeTags?: boolean;
  silent?: boolean;
  json?: boolean;
}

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
async function applyDeviceEdit(resources: Resources, id: string, patch: DeviceEditInfo, options: OutputOptions = {}) {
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
 * @description Reads the device only when a flag needs it: --mutable-regex to
 * check the type, and --merge-tags to keep the existing tags. One read serves
 * both.
 */
async function readDeviceIfNeeded(resources: Resources, id: string, options: IOptions): Promise<DeviceInfo | undefined> {
  const needsInfo = options.mutableRegex !== undefined || (Boolean(options.tagkey?.length) && options.mergeTags);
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

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  let id = idArg;
  if (!id) {
    if (options.silent) {
      failWith("Missing required input: id", "missing_input", Boolean(options.json));
    }
    id = await pickDeviceIDFromTagoIO(resources);
  }

  // Build the patch from only the flags the user set.
  const patch: DeviceEditInfo = {};
  if (options.name !== undefined) {
    patch.name = options.name;
  }
  if (options.description !== undefined) {
    patch.description = options.description;
  }
  if (options.active && options.inactive) {
    failWith("Conflicting flags: pass only one of --active or --inactive.", "conflicting_flags", Boolean(options.json));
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

  const info = await readDeviceIfNeeded(resources, id, options);

  // Probed against a live profile: on a device that is not hybrid, the API
  // answers success and drops the regex, so the type is checked here. A device
  // that has data needs no check: the API refuses that change and says why.
  if (options.mutableRegex !== undefined) {
    if (info?.type !== "hybrid") {
      failWith(`Device ${id} is ${info?.type}; --mutable-regex applies only to hybrid devices.`, "invalid_flag", Boolean(options.json));
    }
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
