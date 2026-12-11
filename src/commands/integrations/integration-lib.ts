import { Resources } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON } from "../../lib/messages.js";
import { pickIntegrationIDFromTagoIO } from "../../prompt/pick-integration-id-from-tagoio.js";
import type { IntegrationKind, IntegrationRecord } from "./integration-kind.js";

interface CommonOptions {
  environment?: string;
  json?: boolean;
  silent?: boolean;
}

interface IntegrationTarget {
  resources: Resources;
  kind: IntegrationKind;
  /** The id argument; the picker runs when it is missing. */
  id: string | undefined;
  options: CommonOptions;
}

/** What the API says for a missing item: "Connector can't be found", "Device/network can't be found". */
const NOT_FOUND_PATTERN = /can't be found/i;

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/** Message of a rejected SDK call: the SDK rejects with a bare string. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function openResources(options: CommonOptions): Resources {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }
  return new Resources({ token: config.profileToken, region: config.profileRegion });
}

/** Uses the id argument, or the picker when there is none and prompting is allowed. */
async function resolveIntegrationID({ resources, kind, id, options }: IntegrationTarget): Promise<string> {
  if (id) {
    return id;
  }
  if (options.silent) {
    failWith("Missing required input: id", "missing_input", options.json);
  }
  return pickIntegrationIDFromTagoIO(resources, kind);
}

/**
 * Reads one item. Only the API's own "can't be found" answer becomes
 * `not_found`; a denied policy or a server error is `info_failed`, so a script
 * does not take it as a sign that the item is missing.
 */
async function fetchIntegration({ resources, kind, id, options }: IntegrationTarget & { id: string }): Promise<IntegrationRecord> {
  return kind
    .api(resources)
    .info(id)
    .catch((error: unknown) => {
      const text = errorText(error);
      const code = NOT_FOUND_PATTERN.test(text) ? "not_found" : "info_failed";
      return failWith(`Could not read ${kind.noun} ${id}: ${text}`, code, options.json);
    });
}

export { errorText, failWith, fetchIntegration, openResources, resolveIntegrationID };
export type { CommonOptions, IntegrationTarget };
