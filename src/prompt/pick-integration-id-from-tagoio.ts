import type { Resources } from "@tago-io/sdk";
import prompts from "prompts";

import type { IntegrationKind, IntegrationRecord } from "../commands/integrations/integration-kind.js";
import { errorText } from "../lib/command-helpers.js";
import { errorHandler, writeStatus } from "../lib/messages.js";

/** The picker lists this many; the user passes the ID for anything past it. */
const PICKER_AMOUNT = 100;

/**
 * @description Builds the autocomplete choices. Exported so the labelling is
 * testable without driving the prompt.
 */
function toIntegrationChoices(list: IntegrationRecord[]): { title: string; value: string }[] {
  return list.map((item) => ({ title: `${item.name ?? "(no name)"} [${item.id}]`, value: item.id }));
}

/**
 * @description Interactive autocomplete picker over the profile's own
 * connectors or networks. Resolves to the chosen id.
 */
async function pickIntegrationIDFromTagoIO(resources: Resources, kind: IntegrationKind): Promise<string> {
  const list = await kind
    .api(resources)
    .list({ amount: PICKER_AMOUNT })
    .catch((error: unknown) => errorHandler(`Could not list ${kind.noun}s: ${errorText(error)}`));
  if (list.length === 0) {
    errorHandler(`This profile has no ${kind.noun}s of its own.`);
  }
  if (list.length === PICKER_AMOUNT) {
    writeStatus(`Showing the first ${PICKER_AMOUNT} ${kind.noun}s. To pick another, pass its ID.`);
  }

  const { id } = await prompts({
    message: `Which ${kind.noun} do you want to choose?`,
    name: "id",
    type: "autocomplete",
    choices: toIntegrationChoices(list),
  });

  if (!id) {
    errorHandler(`${kind.title} not selected`);
  }

  return id as string;
}

export { pickIntegrationIDFromTagoIO, toIntegrationChoices };
