import type { Resources } from "@tago-io/sdk";

import { cannotPrompt, connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, writeStatus } from "../../lib/messages.js";
import { pickRunUserIDFromTagoIO } from "../../prompt/pick-run-user-id-from-tagoio.js";
import { openRunUserSession, type RunUserSession } from "./run-user-session.js";

interface LoginOptions {
  environment?: string;
  expire?: string;
  showToken?: boolean;
  json?: boolean;
  silent?: boolean;
}

/** The SDK's own default, so a session from the CLI lasts as long as one opened elsewhere. */
const DEFAULT_SESSION = "8 hours";

async function resolveUserID(resources: Resources, idArg: string | undefined, options: LoginOptions): Promise<string> {
  if (idArg) {
    return idArg;
  }
  if (cannotPrompt(options)) {
    failWith("Missing required input: run user ID", "missing_input", options.json);
  }
  return pickRunUserIDFromTagoIO(resources);
}

/** The --json result: the token only travels when --show-token asks for it. */
function sessionPayload(session: RunUserSession, showToken?: boolean): Record<string, string> {
  const { token, ...details } = session;
  return showToken ? { ...details, token } : details;
}

/** Details go to stderr; stdout carries the token alone, ready for a pipe, and only under --show-token. */
function printSession(session: RunUserSession, showToken?: boolean): void {
  infoMSG(`Signed in as Run user ${session.run_user}.`);
  writeStatus(`  session     ${session.name}`);
  writeStatus(`  expires_at  ${session.expire_time}`);
  if (!showToken) {
    infoMSG("Token omitted. Pass --show-token to print it.");
    return;
  }
  process.stdout.write(`${session.token}\n`);
}

async function runUserLogin(idArg: string | undefined, options: LoginOptions): Promise<void> {
  const resources = connectProfile(options);
  const userID = await resolveUserID(resources, idArg, options);
  const expire = options.expire ?? DEFAULT_SESSION;
  const session = await openRunUserSession(resources, { userID, expire, useJSON: options.json });

  if (options.json) {
    writeJSON(sessionPayload(session, options.showToken));
    return;
  }
  printSession(session, options.showToken);
}

export { runUserLogin };
