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

async function runEmailTemplateDelete(keyArg: string | undefined, options: IOptions) {
  const key = requireInput(keyArg, "key", options.json);
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  requireTemplate(templates, key, options.json);

  if (!(await confirmChange(buildDeleteMessage(key), options))) {
    return;
  }
  const { [key]: _deleted, ...remaining } = templates;
  await saveTemplates(resources, remaining, options.json);

  if (options.json) {
    writeJSON({ key, deleted: true });
    return;
  }
  successMSG(`Email template ${key} deleted.`);
}

export { buildDeleteMessage, runEmailTemplateDelete };
