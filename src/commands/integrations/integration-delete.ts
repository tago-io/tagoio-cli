import type { Resources } from "@tago-io/sdk";

import { assertCanConfirm, confirmChange, connectProfile, errorText, failWith, willPrompt, writeJSON } from "../../lib/command-helpers.js";
import { successMSG, writeStatus } from "../../lib/messages.js";
import { CONNECTOR, NETWORK, type IntegrationKind } from "./integration-kind.js";
import { resolveIntegrationID, type CommonOptions } from "./integration-lib.js";

interface DeleteOptions extends CommonOptions {
  yes?: boolean;
}

interface DeleteTarget {
  resources: Resources;
  kind: IntegrationKind;
  id: string;
}

interface Reference {
  id: string;
  name: string;
}

/** One dependents lookup. `references` is null when the API refused it, so "unknown" never reads as "none". */
interface Lookup {
  references: Reference[] | null;
  /** The scan stopped at the lookup limit, so there may be more. */
  truncated: boolean;
}

/** What still points at the item, as --json reports it. The API deletes the item anyway, and these keep its ID. */
interface Dependents {
  connectors: Reference[] | null;
  devices: Reference[] | null;
  truncated: boolean;
}

/** Enough to warn about, without paging through a large profile. */
const DEPENDENT_LOOKUP_LIMIT = 1000;

/** Names printed in the warning before "and N more". */
const NAMES_IN_WARNING = 5;

/** Names the item in the prompt. Falls back to the id: a failed read should not block a delete. */
async function describeTarget({ resources, kind, id }: DeleteTarget): Promise<string> {
  const item = await kind
    .api(resources)
    .info(id, ["id", "name"])
    .catch(() => null);
  return item?.name ? `${kind.noun} "${item.name}" [${id}]` : `${kind.noun} ${id}`;
}

function toReference(item: { id: string; name?: string }): Reference {
  return { id: item.id, name: item.name ?? "" };
}

/** `scanned` is how many items the API returned before any filtering here. */
function toLookup(matches: { id: string; name?: string }[], scanned: number): Lookup {
  return { references: matches.map(toReference), truncated: scanned >= DEPENDENT_LOOKUP_LIMIT };
}

/** A refused lookup does not block the delete; it is reported, and --json gets null for it. */
function failedLookup(label: string, error: unknown): Lookup {
  writeStatus(`Warning: could not check which ${label} use it: ${errorText(error)}`);
  return { references: null, truncated: false };
}

/** Networks only: the profile's connectors that run on it. */
async function findDependentConnectors({ resources, kind, id }: DeleteTarget): Promise<Lookup> {
  if (kind !== NETWORK) {
    return { references: [], truncated: false };
  }
  return CONNECTOR.api(resources)
    .list({ amount: DEPENDENT_LOOKUP_LIMIT })
    .then(
      (connectors) =>
        toLookup(
          connectors.filter((connector) => "networks" in connector && connector.networks?.includes(id)),
          connectors.length,
        ),
      (error: unknown) => failedLookup("connectors", error),
    );
}

/** Devices on the connector or network. The API filters them, so only matches come back. */
async function findDependentDevices({ resources, kind, id }: DeleteTarget): Promise<Lookup> {
  const filter = kind === NETWORK ? { network: id } : { connector: id };
  return resources.devices.list({ amount: DEPENDENT_LOOKUP_LIMIT, fields: ["id", "name"], filter }).then(
    (devices) => toLookup(devices, devices.length),
    (error: unknown) => failedLookup("devices", error),
  );
}

async function findDependents(target: DeleteTarget): Promise<Dependents> {
  const [connectors, devices] = await Promise.all([findDependentConnectors(target), findDependentDevices(target)]);
  return { connectors: connectors.references, devices: devices.references, truncated: connectors.truncated || devices.truncated };
}

function listReferences(label: string, items: Reference[]): string {
  const shown = items.slice(0, NAMES_IN_WARNING).map((item) => `"${item.name}" [${item.id}]`);
  const hidden = items.length - shown.length;
  const more = hidden > 0 ? ` and ${hidden} more` : "";
  return `${label}: ${shown.join(", ")}${more}.`;
}

/** The warning about dependents, or "" when nothing uses the item. */
function dependentsWarning({ connectors, devices, truncated }: Dependents): string {
  const parts: string[] = [];
  if (connectors?.length) {
    parts.push(listReferences("Connectors still using it", connectors));
  }
  if (devices?.length) {
    parts.push(listReferences("Devices still using it", devices));
  }
  if (parts.length === 0) {
    return "";
  }
  const limitNote = truncated ? ` The check stopped at ${DEPENDENT_LOOKUP_LIMIT} items, so there may be more.` : "";
  return ` ${parts.join(" ")} They keep its ID after the delete.${limitNote}`;
}

/** Asks when prompting is allowed; with -y or --silent only prints the warning. Returns false when declined. */
async function confirmDelete(target: DeleteTarget, warning: string, options: DeleteOptions): Promise<boolean> {
  if (willPrompt(options)) {
    const label = await describeTarget(target);
    return confirmChange(`Permanently delete ${label}? Its payload decoder is lost with it.${warning}`, options);
  }
  if (warning) {
    writeStatus(`Warning:${warning}`);
  }
  return true;
}

async function integrationDelete(kind: IntegrationKind, idArg: string | undefined, options: DeleteOptions): Promise<void> {
  assertCanConfirm(options);
  const resources = connectProfile(options);
  const id = await resolveIntegrationID({ resources, kind, id: idArg, options });
  const target = { resources, kind, id };
  const dependents = await findDependents(target);
  const warning = dependentsWarning(dependents);

  const confirmed = await confirmDelete(target, warning, options);
  if (!confirmed) {
    return;
  }

  await kind
    .api(resources)
    .delete(id)
    .catch((error: unknown) => failWith(`Could not delete ${kind.noun} ${id}: ${errorText(error)}`, "delete_failed", options.json));

  if (options.json) {
    writeJSON({ id, deleted: true, still_used_by: dependents });
    return;
  }
  successMSG(`${kind.title} ${id} deleted.`);
}

export { integrationDelete };
