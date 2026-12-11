import { successMSG } from "../../lib/messages.js";
import { type EmailTemplate, loadTemplates, requireTemplate, saveTemplates } from "./email-template-store.js";
import { type ConfirmOptions, assertCanConfirm, confirmChange, connectProfile, willPrompt, writeJSON } from "../../lib/command-helpers.js";
import { requireInput } from "./run-settings-lib.js";

interface IOptions extends ConfirmOptions {
  environment?: string;
  json?: boolean;
}

/** Exported so the wording is testable: a spy on `prompts.prompt` never sees a direct `prompts(...)` call. */
function buildDeleteMessage(key: string, template: EmailTemplate): string {
  const subject = template?.subject ? ` (subject: ${JSON.stringify(template.subject)})` : "";
  return `Delete email template "${key}"${subject}? To keep the body, run "tagoio run-email-template-info ${key} --body > ${key}.md" first; run-email-template-edit --create restores it.`;
}

async function runEmailTemplateDelete(keyArg: string | undefined, options: IOptions): Promise<void> {
  const key = requireInput(keyArg, "key", options.json);
  assertCanConfirm(options);
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  const template = requireTemplate(templates, key, options.json);

  const prompted = willPrompt(options);
  if (!(await confirmChange(buildDeleteMessage(key, template), options))) {
    return;
  }
  // After a prompt, read again: the API replaces every template, so the copy
  // read before the prompt would undo any change made in Admin meanwhile.
  const current = prompted ? await loadTemplates(resources, options.json) : templates;
  requireTemplate(current, key, options.json);
  const { [key]: _deleted, ...remaining } = current;
  await saveTemplates(resources, remaining, options.json);

  if (options.json) {
    writeJSON({ key, deleted: true });
    return;
  }
  successMSG(`Email template ${key} deleted.`);
}

export { buildDeleteMessage, runEmailTemplateDelete };
