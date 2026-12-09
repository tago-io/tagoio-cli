import type { Resources } from "@tago-io/sdk";

import { successMSG } from "../../lib/messages.js";
import { type EmailTemplate, loadTemplates, readBodyFile, requireTemplate } from "./email-template-store.js";
import { connectProfile, errorText, failWith, writeJSON } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  subject?: string;
  file?: string;
  json?: boolean;
}

/** The saved template when a key is given; nothing otherwise, and then both flags are required. */
async function loadSavedTemplate(resources: Resources, key: string | undefined, useJSON?: boolean): Promise<EmailTemplate> {
  if (!key) {
    return {};
  }
  const templates = await loadTemplates(resources, useJSON);
  return requireTemplate(templates, key, useJSON);
}

async function runEmailTemplateTest(key: string | undefined, options: IOptions): Promise<void> {
  if (!key && (options.subject === undefined || options.file === undefined)) {
    failWith("Pass a template key, or both --subject and --file.", "missing_input", options.json);
  }
  if (options.subject !== undefined && !options.subject.trim()) {
    failWith("--subject cannot be empty.", "invalid_subject", options.json);
  }
  const fileBody = options.file === undefined ? undefined : readBodyFile(options.file, options.json);
  const resources = connectProfile(options);
  const saved = await loadSavedTemplate(resources, key, options.json);

  const subject = options.subject ?? saved.subject;
  const body = fileBody ?? saved.value;
  if (!subject?.trim() || !body?.trim()) {
    const source = key ? `Email template "${key}" has` : "--subject and --file have";
    failWith(`${source} no subject or body. Pass a non-empty --subject or --file.`, "missing_input", options.json);
  }

  const response = await resources.run.emailTest({ subject, body }).catch((error: unknown) => {
    failWith(`Failed to send the test email: ${errorText(error)}`, "send_failed", options.json);
  });
  if (options.json) {
    writeJSON({ sent: true, message: response });
    return;
  }
  successMSG(String(response));
}

export { runEmailTemplateTest };
