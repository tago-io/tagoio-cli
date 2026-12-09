import { successMSG } from "../../lib/messages.js";
import { loadTemplates, requireTemplate, saveTemplates } from "./email-template-store.js";
import { type ConfirmOptions, confirmChange, connectProfile, requireInput, writeJSON } from "./run-settings-lib.js";

interface IOptions extends ConfirmOptions {
  environment?: string;
  json?: boolean;
}

/** Exported so the wording is testable: a spy on `prompts.prompt` never sees a direct `prompts(...)` call. */
function buildDeleteMessage(key: string): string {
  return `Delete email template "${key}"? To keep a copy with its subject, run "tagoio run-email-template-info ${key} --json > ${key}.json" first.`;
}

async function runEmailTemplateDelete(keyArg: string | undefined, options: IOptions): Promise<void> {
  const key = requireInput(keyArg, "key", options.json);
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  requireTemplate(templates, key, options.json);

  if (!(await confirmChange(buildDeleteMessage(key), options))) {
    return;
  }
  // Read again: the API replaces every template, so the copy read before the
  // prompt would undo any change made in Admin while the prompt was open.
  const fresh = await loadTemplates(resources, options.json);
  requireTemplate(fresh, key, options.json);
  const { [key]: _deleted, ...remaining } = fresh;
  await saveTemplates(resources, remaining, options.json);

  if (options.json) {
    writeJSON({ key, deleted: true });
    return;
  }
  successMSG(`Email template ${key} deleted.`);
}

export { buildDeleteMessage, runEmailTemplateDelete };
