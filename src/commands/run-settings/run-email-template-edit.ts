import { successMSG } from "../../lib/messages.js";
import { type EmailTemplate, type EmailTemplates, hasTemplate, loadTemplates, readBodyFile, requireTemplate, saveTemplates } from "./email-template-store.js";
import { connectProfile, failWith, requireInput, writeJSON } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  subject?: string;
  file?: string;
  create?: boolean;
  json?: boolean;
}

/** Checks the flags before any read, so a bad call costs no API request. */
function checkFlags(options: IOptions) {
  if (options.subject === undefined && options.file === undefined) {
    failWith("Nothing to update. Pass --subject, --file, or both.", "no_changes", options.json);
  }
  if (options.create && (options.subject === undefined || options.file === undefined)) {
    failWith("--create needs both --subject and --file.", "missing_input", options.json);
  }
  if (options.subject !== undefined && !options.subject.trim()) {
    failWith("--subject cannot be empty.", "invalid_subject", options.json);
  }
}

/** --create must name a new key, and an edit an existing one, so a typo never adds a template. */
function checkKeyState(templates: EmailTemplates, key: string, options: IOptions) {
  if (!options.create) {
    requireTemplate(templates, key, options.json);
    return;
  }
  if (hasTemplate(templates, key)) {
    failWith(`Email template "${key}" already exists. Leave out --create to edit it.`, "already_exists", options.json);
  }
}

function buildChanges(options: IOptions): EmailTemplate {
  const changes: EmailTemplate = {};
  if (options.subject !== undefined) {
    changes.subject = options.subject;
  }
  if (options.file !== undefined) {
    changes.value = readBodyFile(options.file, options.json);
  }
  return changes;
}

async function runEmailTemplateEdit(keyArg: string | undefined, options: IOptions): Promise<void> {
  const key = requireInput(keyArg, "key", options.json);
  checkFlags(options);
  const changes = buildChanges(options);
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  checkKeyState(templates, key, options);

  // A computed key defines an own property, so even "__proto__" is saved as a template.
  const updated = { ...templates, [key]: { ...templates[key], ...changes } };
  await saveTemplates(resources, updated, options.json);

  const created = Boolean(options.create);
  if (options.json) {
    writeJSON({ key, created });
    return;
  }
  successMSG(`Email template ${key} ${created ? "created" : "updated"}.`);
}

export { runEmailTemplateEdit };
