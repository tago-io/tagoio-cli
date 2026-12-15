import type { Resources } from "@tago-io/sdk";
import prompts from "prompts";

import { cannotPrompt, errorText, failWith } from "../../lib/command-helpers.js";

/**
 * The Admin's "Token format" and the `display_as` value the API stores for it.
 * Probed: any other value is refused with an enum error.
 */
const FORMATS = { standard: "full", tagotip: "full,hash", "tagotip-mqtt": "full,hash_user_pass" } as const;

type FormatName = keyof typeof FORMATS;

/** One Authorization as the list returns it. `analysis` is set only on an MQTT Endpoint's credential. */
interface Authorization {
  name: string;
  token: string;
  token_hash: string;
  verification_code: string | null;
  /** The SDK turns it into a Date. */
  created_at: Date | string;
  display_as: string;
  analysis: string | null;
}

interface CommonOptions {
  environment?: string;
  json?: boolean;
  silent?: boolean;
}

interface ListQuery {
  name?: string;
  amount?: number;
  page?: number;
}

/** Without `fields`, the API leaves out verification_code and created_at. */
const LIST_FIELDS = ["name", "token", "token_hash", "verification_code", "created_at", "display_as", "analysis"];

/** The name filter is exact and case-insensitive; `*` is a wildcard. */
async function listAuthorizations(resources: Resources, query: ListQuery, useJSON?: boolean): Promise<Authorization[]> {
  const filter = query.name ? { name: query.name } : {};
  const request = { amount: query.amount, page: query.page, fields: LIST_FIELDS, filter };
  const list = await resources.serviceAuthorization.tokenList(request as never).catch((error: unknown) => {
    failWith(`Could not list the Authorizations: ${errorText(error)}`, "list_failed", useJSON);
  });
  return list as unknown as Authorization[];
}

function formatName(displayAs: string): string {
  const match = Object.entries(FORMATS).find(([, value]) => value === displayAs);
  return match ? match[0] : displayAs;
}

/**
 * What the commands show, picked field by field so a credential the API adds
 * later never slips through. token and token_hash only travel under --show-token.
 */
function toView(item: Partial<Authorization>, showToken?: boolean): Record<string, unknown> {
  const view = {
    name: item.name,
    format: formatName(item.display_as ?? ""),
    verification_code: item.verification_code,
    created_at: item.created_at,
    analysis: item.analysis,
  };
  return showToken ? { ...view, token: item.token, token_hash: item.token_hash } : view;
}

function labelOf(item: Authorization): string {
  const createdAt = new Date(item.created_at).toISOString();
  return `"${item.name}" (created ${createdAt})`;
}

async function pickAuthorization(resources: Resources, options: CommonOptions): Promise<Authorization> {
  const list = await listAuthorizations(resources, { amount: 1000 }, options.json);
  if (list.length === 0) {
    failWith("The profile has no Authorizations.", "not_found", options.json);
  }
  const choices = list.map((item) => ({ title: labelOf(item), value: item }));
  const { picked } = await prompts({ type: "autocomplete", name: "picked", message: "Which Authorization?", choices });
  if (!picked) {
    failWith("No Authorization selected.", "missing_input", options.json);
  }
  return picked as Authorization;
}

/** Finds the one Authorization with this name, or opens the picker when no name is given. */
async function resolveAuthorization(resources: Resources, name: string | undefined, options: CommonOptions): Promise<Authorization> {
  if (!name) {
    if (cannotPrompt(options)) {
      failWith("Missing required input: Authorization name", "missing_input", options.json);
    }
    return pickAuthorization(resources, options);
  }
  // The API reads "*" as a wildcard; only the exact name, in any case, counts here.
  const candidates = await listAuthorizations(resources, { name, amount: 100 }, options.json);
  const matches = candidates.filter((item) => item.name.toLowerCase() === name.toLowerCase());
  if (matches.length === 0) {
    failWith(`No Authorization is named "${name}".`, "not_found", options.json);
  }
  if (matches.length > 1) {
    const found = matches.map(labelOf).join(", ");
    failWith(`${matches.length} Authorizations match "${name}": ${found}. Run without a name to pick one.`, "ambiguous", options.json);
  }
  return matches[0];
}

export { FORMATS, listAuthorizations, resolveAuthorization, toView };
export type { Authorization, CommonOptions, FormatName };
