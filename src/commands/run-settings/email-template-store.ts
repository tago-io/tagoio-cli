import { existsSync, readFileSync, statSync } from "node:fs";

import type { Resources } from "@tago-io/sdk";

import { failWith, readRunSettings, saveRunSettings } from "./run-settings-lib.js";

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

/** Reads a template body file. The existsSync guard turns a wrong path into a CLI error, not a stack trace. */
function readBodyFile(path: string, useJSON?: boolean): string {
  if (!existsSync(path)) {
    failWith(`File not found: ${path}`, "file_not_found", useJSON);
  }
  if (!statSync(path).isFile()) {
    failWith(`Not a file: ${path}`, "file_not_found", useJSON);
  }
  const body = readFileSync(path, "utf8");
  if (!body.trim()) {
    failWith(`File is empty: ${path}`, "empty_file", useJSON);
  }
  return body;
}

export { hasTemplate, loadTemplates, readBodyFile, requireTemplate, saveTemplates };
export type { EmailTemplate, EmailTemplates };
