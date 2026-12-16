import { assertCanConfirm, confirmChange, connectProfile, errorText, failWith, willPrompt, writeJSON } from "../../lib/command-helpers.js";
import { successMSG, writeStatus } from "../../lib/messages.js";
import { resolveAuthorization, type Authorization, type CommonOptions } from "./authorization-lib.js";

interface DeleteOptions extends CommonOptions {
  yes?: boolean;
}

/** "" for an ordinary Authorization; an MQTT Endpoint's credential takes its devices down with it. */
function endpointWarning(item: Authorization): string {
  if (!item.analysis) {
    return "";
  }
  return ` It is the MQTT Endpoint credential of Analysis ${item.analysis}: devices using it are disconnected at once.`;
}

/** Asks when prompting is allowed; with -y or --silent only prints the warning. Returns false when declined. */
async function confirmDelete(item: Authorization, warning: string, options: DeleteOptions): Promise<boolean> {
  if (willPrompt(options)) {
    const message = `Delete Authorization "${item.name}"? Integrations sending data with its token stop working.${warning}`;
    return confirmChange(message, options);
  }
  if (warning) {
    writeStatus(`Warning:${warning}`);
  }
  return true;
}

async function authorizationDelete(name: string | undefined, options: DeleteOptions): Promise<void> {
  assertCanConfirm(options);
  const resources = connectProfile(options);
  const item = await resolveAuthorization(resources, name, options);
  const confirmed = await confirmDelete(item, endpointWarning(item), options);
  if (!confirmed) {
    return;
  }

  // The API deletes by the token itself; the token_hash is refused.
  await resources.serviceAuthorization.tokenDelete(item.token).catch((error: unknown) => {
    failWith(`Could not delete Authorization "${item.name}": ${errorText(error)}`, "delete_failed", options.json);
  });

  if (options.json) {
    writeJSON({ name: item.name, created_at: item.created_at, deleted: true });
    return;
  }
  successMSG(`Authorization "${item.name}" deleted.`);
}

export { authorizationDelete };
