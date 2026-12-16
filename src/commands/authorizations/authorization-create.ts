import { connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, successMSG } from "../../lib/messages.js";
import { FORMATS, toView, type Authorization, type CommonOptions, type FormatName } from "./authorization-lib.js";

interface CreateOptions extends CommonOptions {
  format?: string;
  param?: string;
  showToken?: boolean;
}

function parseFormat(format: string | undefined, useJSON?: boolean): string {
  const name = (format ?? "standard").toLowerCase();
  if (!(name in FORMATS)) {
    failWith(`--format "${format}" is not one of: ${Object.keys(FORMATS).join(", ")}.`, "invalid_format", useJSON);
  }
  return FORMATS[name as FormatName];
}

/** stdout gets the token alone under --show-token, so it can be piped; everything else goes to stderr. */
function printCreated(view: Record<string, unknown>, created: Authorization, showToken?: boolean): void {
  successMSG(`Authorization "${created.name}" created (format ${view.format}).`);
  if (!showToken) {
    infoMSG(`Token omitted. Read it with: tagoio authorization-list --name "${created.name}" --show-token`);
    return;
  }
  process.stdout.write(`${created.token}\n`);
}

async function authorizationCreate(name: string, options: CreateOptions): Promise<void> {
  const displayAs = parseFormat(options.format, options.json);
  const resources = connectProfile(options);
  const body = { name, display_as: displayAs, verification_code: options.param };

  const response = await resources.serviceAuthorization.tokenCreate(body as never).catch((error: unknown) => {
    failWith(`Could not create Authorization "${name}": ${errorText(error)}`, "create_failed", options.json);
  });
  const created = response as unknown as Authorization;
  const view = toView(created, options.showToken);

  if (options.json) {
    writeJSON(view);
    return;
  }
  printCreated(view, created, options.showToken);
}

export { authorizationCreate };
