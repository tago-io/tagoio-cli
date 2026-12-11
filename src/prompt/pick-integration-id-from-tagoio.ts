import type { Resources } from "@tago-io/sdk";
import prompts from "prompts";

import type { IntegrationKind, IntegrationRecord } from "../commands/integrations/integration-kind.js";
import { errorHandler } from "../lib/messages.js";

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
    .list({ amount: 100 })
    .catch((error: unknown) => errorHandler(`Could not list ${kind.noun}s: ${error instanceof Error ? error.message : String(error)}`));
  if (list.length === 0) {
    errorHandler(`This profile has no ${kind.noun}s of its own.`);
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
