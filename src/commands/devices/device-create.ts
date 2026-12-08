import { Resources, type TagsObj } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, requireOrFail, successMSG } from "../../lib/messages.js";

interface IOptions {
  environment?: string;
  type?: string;
  network?: string;
  connector?: string;
  serie?: string;
  description?: string;
  chunkPeriod?: "day" | "week" | "month" | "quarter";
  chunkRetention?: number;
  mutableRegex?: string;
  tagkey?: string[];
  tagvalue?: string[];
  inactive?: boolean;
  silent?: boolean;
  json?: boolean;
}

/** Max chunk retention allowed by the API per chunk period. */
const CHUNK_RETENTION_MAX = { day: 31, week: 26, month: 36, quarter: 36 } as const;

/** Storage types the CLI creates. `legacy` is deprecated, so it is left out. */
const DEVICE_TYPES = ["mutable", "immutable", "hybrid"] as const;
type DeviceType = (typeof DEVICE_TYPES)[number];

/** Immutable and hybrid devices store time-partitioned telemetry, so both need a chunk policy. */
const usesChunks = (type: DeviceType) => type === "immutable" || type === "hybrid";

function failWith(message: string, code: string, useJSON: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(message);
}

/** Zips the repeatable `--tagkey`/`--tagvalue` arrays into the SDK tag shape, by index. */
function buildTags(keys?: string[], values?: string[]): TagsObj[] | undefined {
  if (!keys?.length) {
    return undefined;
  }
  return keys.map((key, index) => ({ key, value: values?.[index] ?? "" }));
}

/**
 * @description Checks the storage flags before any prompt or API call. The API
 * rejects a device missing its chunk policy or hybrid regex with a generic
 * error, so failing here names the flag to add instead.
 */
function validateStorageOptions(options: IOptions): DeviceType {
  const useJSON = Boolean(options.json);
  const type = (options.type ?? "mutable") as DeviceType;

  if (!DEVICE_TYPES.includes(type)) {
    failWith(`Invalid --type "${options.type}". Use one of: ${DEVICE_TYPES.join(", ")}.`, "invalid_type", useJSON);
  }

  if (usesChunks(type) && (!options.chunkPeriod || options.chunkRetention === undefined)) {
    failWith("Immutable and hybrid devices require --chunk-period and --chunk-retention.", "missing_chunk_config", useJSON);
  }

  // An empty regex counts as missing, the same rule device-edit applies.
  if (type === "hybrid" && !options.mutableRegex) {
    failWith("Hybrid devices require a non-empty --mutable-regex.", "missing_mutable_regex", useJSON);
  }

  assertFlagsMatchType(type, options);
  assertChunkRetention(options);
  return type;
}

/**
 * @description Refuses storage flags the chosen type does not use. The API
 * drops them without a word, so a forgotten --type would otherwise create a
 * mutable device with no retention and exit 0.
 */
function assertFlagsMatchType(type: DeviceType, options: IOptions) {
  const useJSON = Boolean(options.json);

  if (!usesChunks(type) && (options.chunkPeriod !== undefined || options.chunkRetention !== undefined)) {
    failWith("--chunk-period and --chunk-retention apply only to --type immutable or hybrid.", "invalid_flag", useJSON);
  }

  if (type !== "hybrid" && options.mutableRegex !== undefined) {
    failWith("--mutable-regex applies only to --type hybrid.", "invalid_flag", useJSON);
  }
}

function assertChunkRetention(options: IOptions) {
  if (!options.chunkPeriod || options.chunkRetention === undefined) {
    return;
  }

  const max = CHUNK_RETENTION_MAX[options.chunkPeriod];
  if (options.chunkRetention < 0 || options.chunkRetention > max) {
    failWith(`--chunk-retention for --chunk-period ${options.chunkPeriod} must be between 0 and ${max}.`, "invalid_chunk_retention", Boolean(options.json));
  }
}

async function deviceCreate(nameArg: string | undefined, options: IOptions) {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", Boolean(options.json));
  }

  const type = validateStorageOptions(options);
  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  const requireOpts = { silent: options.silent, json: options.json };
  const name = await requireOrFail(nameArg, "name", { ...requireOpts, promptMessage: "Device name:" });
  const network = await requireOrFail(options.network, "network", { ...requireOpts, promptMessage: "Network ID:" });
  const connector = await requireOrFail(options.connector, "connector", { ...requireOpts, promptMessage: "Connector ID:" });

  const tags = buildTags(options.tagkey, options.tagvalue);

  const payload = {
    name,
    type,
    network,
    connector,
    active: !options.inactive,
    ...(options.serie ? { serie_number: options.serie } : {}),
    ...(options.description ? { description: options.description } : {}),
    ...(usesChunks(type) ? { chunk_period: options.chunkPeriod, chunk_retention: options.chunkRetention } : {}),
    ...(type === "hybrid" ? { mutable_variable_regex: options.mutableRegex } : {}),
    ...(tags ? { tags } : {}),
  };

  const created = await resources.devices.create(payload as never).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Failed to create device: ${message}`, "create_failed", Boolean(options.json));
  });

  if (!created) {
    return;
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id: created.device_id, name, token: created.token })}\n`);
    return;
  }

  successMSG(`Device created: ${name} [${created.device_id}].`);
}

export { deviceCreate, buildTags };
