import kleur from "kleur";

import { successMSG } from "../../lib/messages.js";
import { mapDate } from "../devices/device-list.js";
import type { IntegrationKind, IntegrationRecord } from "./integration-kind.js";
import { errorText, failWith, openResources, type CommonOptions } from "./integration-lib.js";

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
  const resources = openResources(options);

  const list = await kind
    .api(resources)
    .list({ amount: options.amount ?? DEFAULT_AMOUNT, name: options.name, includePublic: options.public })
    .catch((error: unknown) => failWith(`Could not list ${kind.noun}s: ${errorText(error)}`, "list_failed", options.json));

  if (options.json) {
    process.stdout.write(`${JSON.stringify(list)}\n`);
    return;
  }

  if (list.length > 0) {
    console.table(list.map((item) => toTableRow(item, options)));
  }
  successMSG(`${kleur.cyan(list.length)} ${kind.noun}s found.`);
}

export { integrationList };
export type { ListOptions };
