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
  chunkPeriod?: ChunkPeriod;
  chunkRetention?: number;
  mutableRegex?: string;
  tagkey?: string[];
  tagvalue?: string[];
  inactive?: boolean;
  /** False with --no-token: --json leaves the device token out. */
  token?: boolean;
  silent?: boolean;
  json?: boolean;
}

/**
 * Retention range per chunk period, as the Data Retention docs list it.
 * Probed against a live profile: the API itself only refuses values above 36,
 * on create and on edit, so these ranges are enforced by the CLI alone.
 */
const CHUNK_RETENTION_MAX = { day: 31, week: 26, month: 36, quarter: 36 } as const;
type ChunkPeriod = keyof typeof CHUNK_RETENTION_MAX;

/** Storage types the CLI creates. `legacy` is deprecated, so it is left out. */
const DEVICE_TYPES = ["mutable", "immutable", "hybrid"] as const;
type DeviceType = (typeof DEVICE_TYPES)[number];

/** Shared with device-edit, so both commands refuse an empty regex the same way. */
const MISSING_REGEX_MESSAGE = "Hybrid devices require a non-empty --mutable-regex.";
const MISSING_REGEX_CODE = "missing_mutable_regex";

/** Immutable and hybrid devices store time-partitioned telemetry, so both use a chunk policy. */
const usesChunks = (type: string | undefined): boolean => type === "immutable" || type === "hybrid";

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

  assertFlagsMatchType(type, options);
  if (options.chunkPeriod && options.chunkRetention !== undefined) {
    assertRetentionInRange(options.chunkPeriod, options.chunkRetention, useJSON);
  }
  return type;
}

/**
 * @description Matches the regex and chunk flags to the chosen type. The API
 * drops flags a type does not use without a word, so a forgotten --type would
 * otherwise create a mutable device with no retention and exit 0. An empty
 * regex counts as missing, the same rule device-edit applies.
 */
function assertFlagsMatchType(type: DeviceType, options: IOptions) {
  const useJSON = Boolean(options.json);

  if (type === "hybrid" && !options.mutableRegex) {
    failWith(MISSING_REGEX_MESSAGE, MISSING_REGEX_CODE, useJSON);
  }

  if (!usesChunks(type) && (options.chunkPeriod !== undefined || options.chunkRetention !== undefined)) {
    failWith("--chunk-period and --chunk-retention apply only to --type immutable or hybrid.", "invalid_flag", useJSON);
  }

  if (type !== "hybrid" && options.mutableRegex !== undefined) {
    failWith("--mutable-regex applies only to --type hybrid.", "invalid_flag", useJSON);
  }
}

/**
 * @description Fails when `retention` is outside the documented range for
 * `period`. An unknown period has no range here; the API refuses it and lists
 * the valid ones.
 */
function assertRetentionInRange(period: ChunkPeriod, retention: number, useJSON: boolean): void {
  const max = CHUNK_RETENTION_MAX[period];
  if (max !== undefined && (retention < 0 || retention > max)) {
    failWith(`--chunk-retention for chunk period ${period} must be between 0 and ${max}.`, "invalid_chunk_retention", useJSON);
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
    const result = options.token === false ? { id: created.device_id, name } : { id: created.device_id, name, token: created.token };
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }

  successMSG(`Device created: ${name} [${created.device_id}].`);
}

export { deviceCreate, buildTags, usesChunks, assertRetentionInRange, MISSING_REGEX_MESSAGE, MISSING_REGEX_CODE };
