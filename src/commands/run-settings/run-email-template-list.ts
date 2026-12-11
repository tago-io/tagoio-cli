import { infoMSG, writeStatus } from "../../lib/messages.js";
import { loadTemplates } from "./email-template-store.js";
import { connectProfile, writeJSON } from "../../lib/command-helpers.js";

interface IOptions {
  environment?: string;
  json?: boolean;
}

async function runEmailTemplateList(options: IOptions): Promise<void> {
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  const entries = Object.entries(templates).map(([key, template]) => ({ key, subject: template.subject ?? "" }));

  if (options.json) {
    writeJSON(entries);
    return;
  }

  if (entries.length === 0) {
    infoMSG("TagoRUN has no email templates.");
    return;
  }

  infoMSG(`Email templates: ${entries.length}`);
  const width = Math.max(...entries.map((entry) => entry.key.length));
  for (const entry of entries) {
    writeStatus(`  ${entry.key.padEnd(width)}  ${entry.subject}`);
  }
}

export { runEmailTemplateList };
