import type { Resources } from "@tago-io/sdk";
import prompts from "prompts";

import { successMSG, writeStatus } from "../../lib/messages.js";
import { CONNECTOR, type IntegrationKind } from "./integration-kind.js";
import { errorText, failWith, openResources, resolveIntegrationID, type CommonOptions } from "./integration-lib.js";

interface DeleteOptions extends CommonOptions {
  yes?: boolean;
}

interface DeleteTarget {
  resources: Resources;
  kind: IntegrationKind;
  id: string;
}

/** Names the item in the prompt. Falls back to the id: a failed read should not block a delete. */
async function describeTarget({ resources, kind, id }: DeleteTarget): Promise<string> {
  const item = await kind
    .api(resources)
    .info(id)
    .catch(() => null);
  return item?.name ? `${kind.noun} "${item.name}" [${id}]` : `${kind.noun} ${id}`;
}

/**
 * The API deletes a network that connectors still use, and they keep its id.
 * Lists the profile's connectors on the network so the user hears about it.
 * Best-effort: a failed lookup returns none rather than blocking the delete.
 */
async function findDependentConnectors({ resources, kind, id }: DeleteTarget): Promise<string[]> {
  if (kind.hasNetworks) {
    return [];
  }
  const connectors = await CONNECTOR.api(resources)
    .list({ amount: 10000 })
    .catch(() => []);
  return connectors
    .filter((connector) => "networks" in connector && connector.networks?.includes(id))
    .map((connector) => `"${connector.name}" [${connector.id}]`);
}

function dependentsWarning(dependents: string[]): string {
  return dependents.length === 0 ? "" : ` Connectors still using it, which will keep its ID: ${dependents.join(", ")}.`;
}

async function confirmDelete(target: DeleteTarget, warning: string): Promise<boolean> {
  const label = await describeTarget(target);
  const { confirm } = await prompts({
    type: "confirm",
    name: "confirm",
    message: `Permanently delete ${label}? Its payload decoder is lost with it.${warning}`,
    initial: false,
  });
  return confirm === true;
}

/** Asks when prompting is allowed; with -y or --silent only prints the warning. Returns false when declined. */
async function confirmOrWarn(target: DeleteTarget, warning: string, skipPrompt: boolean): Promise<boolean> {
  if (!skipPrompt) {
    return confirmDelete(target, warning);
  }
  if (warning) {
    writeStatus(`Warning:${warning}`);
  }
  return true;
}

async function integrationDelete(kind: IntegrationKind, idArg: string | undefined, options: DeleteOptions): Promise<void> {
  const skipPrompt = Boolean(options.silent || options.yes);
  if (options.json && !skipPrompt) {
    // The prompt writes to stdout, which --json keeps for the result alone.
    failWith("Pass -y to confirm when using --json.", "confirmation_required", true);
  }
  const resources = openResources(options);
  const id = await resolveIntegrationID({ resources, kind, id: idArg, options });
  const target = { resources, kind, id };
  const dependents = await findDependentConnectors(target);
  const warning = dependentsWarning(dependents);

  const confirmed = await confirmOrWarn(target, warning, skipPrompt);
  if (!confirmed) {
    successMSG("Cancelled. No changes made.");
    return;
  }

  await kind
    .api(resources)
    .delete(id)
    .catch((error: unknown) => failWith(`Could not delete ${kind.noun} ${id}: ${errorText(error)}`, "delete_failed", options.json));

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id, deleted: true })}\n`);
    return;
  }
  successMSG(`${kind.title} ${id} deleted.`);
}

export { integrationDelete };
export type { DeleteOptions };
