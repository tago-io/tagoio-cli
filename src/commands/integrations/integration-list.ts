import kleur from "kleur";

import { connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { successMSG, writeStatus } from "../../lib/messages.js";
import { mapDate } from "../devices/device-list.js";
import type { IntegrationKind, IntegrationRecord } from "./integration-kind.js";
import type { CommonOptions } from "./integration-lib.js";

interface ListOptions extends CommonOptions {
  name?: string;
  amount?: number;
  public?: boolean;
}

const DEFAULT_AMOUNT = 100;

function toTableRow(item: IntegrationRecord, options: ListOptions): Record<string, unknown> {
  const row: Record<string, unknown> = { id: item.id, name: item.name, description: item.description ?? "" };
  if (options.public) {
    row.public = item.public;
  }
  if ("networks" in item) {
    row.networks = item.networks?.length ?? 0;
  }
  row.updated_at = mapDate(item.updated_at ?? null, {});
  return row;
}

/** Lists the profile's own connectors or networks, and the public catalog with `--public`. */
async function integrationList(kind: IntegrationKind, options: ListOptions): Promise<void> {
  const resources = connectProfile(options);
  const amount = options.amount ?? DEFAULT_AMOUNT;

  const list = await kind
    .api(resources)
    .list({ amount, name: options.name, includePublic: options.public })
    .catch((error: unknown) => failWith(`Could not list ${kind.noun}s: ${errorText(error)}`, "list_failed", options.json));

  if (options.json) {
    writeJSON(list);
    return;
  }

  if (list.length > 0) {
    console.table(list.map((item) => toTableRow(item, options)));
  }
  successMSG(`${kleur.cyan(list.length)} ${kind.noun}s found.`);
  if (list.length === amount) {
    writeStatus("There may be more. Narrow the list with --name, or raise --amount.");
  }
}

export { integrationList };
