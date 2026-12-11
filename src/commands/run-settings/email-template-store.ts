import type { Resources } from "@tago-io/sdk";

import { readInputFile } from "../../lib/read-input-file.js";
import { failWith } from "../../lib/command-helpers.js";
import { readRunSettings, saveRunSettings } from "./run-settings-lib.js";

interface EmailTemplate {
  subject?: string;
  value?: string;
}

type EmailTemplates = Record<string, EmailTemplate>;

async function loadTemplates(resources: Resources, useJSON?: boolean): Promise<EmailTemplates> {
  const settings = await readRunSettings(resources, useJSON);
  return (settings.email_templates ?? {}) as EmailTemplates;
}

/**
 * The API replaces `email_templates` as a whole: sending one template deletes
 * every other. Callers load all of them, change one, and send all of them back.
 */
async function saveTemplates(resources: Resources, templates: EmailTemplates, useJSON?: boolean): Promise<void> {
  await saveRunSettings(resources, { email_templates: templates }, useJSON);
}

function hasTemplate(templates: EmailTemplates, key: string): boolean {
  return Object.hasOwn(templates, key);
}

/** Fails with not_found, listing the keys that do exist, so a typo is easy to spot. */
function requireTemplate(templates: EmailTemplates, key: string, useJSON?: boolean): EmailTemplate {
  if (!hasTemplate(templates, key)) {
    const existing = Object.keys(templates).join(", ") || "none";
    failWith(`Email template "${key}" does not exist. Existing templates: ${existing}.`, "not_found", useJSON);
  }
  return templates[key];
}

/** Refuses an empty --subject: the email would go out with no subject line. */
function checkSubject(subject: string | undefined, useJSON?: boolean): void {
  if (subject !== undefined && !subject.trim()) {
    failWith("--subject cannot be empty.", "invalid_subject", useJSON);
  }
}

/** Reads a template body file and refuses an empty one. */
function readBodyFile(path: string, useJSON?: boolean): string {
  const body = readInputFile(path, { json: useJSON });
  if (!body.trim()) {
    failWith(`File is empty: ${path}`, "empty_file", useJSON);
  }
  return body;
}

export { checkSubject, hasTemplate, loadTemplates, readBodyFile, requireTemplate, saveTemplates };
export type { EmailTemplate, EmailTemplates };
