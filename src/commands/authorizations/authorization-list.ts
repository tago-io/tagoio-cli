import kleur from "kleur";

import { connectProfile, writeJSON } from "../../lib/command-helpers.js";
import { successMSG, writeStatus } from "../../lib/messages.js";
import { listAuthorizations, toView, type CommonOptions } from "./authorization-lib.js";

interface ListOptions extends CommonOptions {
  name?: string;
  amount?: number;
  page?: number;
  showToken?: boolean;
}

const DEFAULT_AMOUNT = 100;

/** The table row: an MQTT Endpoint's credential names its Analysis, so it is not mistaken for a spare one. */
function toTableRow(view: Record<string, unknown>): Record<string, unknown> {
  const { analysis, verification_code, ...rest } = view;
  return { ...rest, param: verification_code ?? "", used_by: analysis ? `MQTT Endpoint of Analysis ${analysis}` : "" };
}

async function authorizationList(options: ListOptions): Promise<void> {
  const resources = connectProfile(options);
  const amount = options.amount ?? DEFAULT_AMOUNT;
  const list = await listAuthorizations(resources, { name: options.name, amount, page: options.page }, options.json);
  const views = list.map((item) => toView(item, options.showToken));

  if (options.json) {
    writeJSON(views);
    return;
  }
  console.table(views.map(toTableRow));
  successMSG(`${kleur.cyan(list.length)} Authorizations found.`);
  if (list.length >= amount) {
    writeStatus("There may be more. Narrow the list with --name, or use --page or --amount.");
  }
}

export { authorizationList };
