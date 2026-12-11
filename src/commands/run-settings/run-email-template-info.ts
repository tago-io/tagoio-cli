import { infoMSG, writeStatus } from "../../lib/messages.js";
import { loadTemplates, requireTemplate } from "./email-template-store.js";
import { connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { requireInput } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  body?: boolean;
  json?: boolean;
}

async function runEmailTemplateInfo(keyArg: string | undefined, options: IOptions): Promise<void> {
  if (options.body && options.json) {
    failWith("--body and --json cannot be used together.", "conflicting_flags", options.json);
  }
  const key = requireInput(keyArg, "key", options.json);
  const resources = connectProfile(options);
  const templates = await loadTemplates(resources, options.json);
  const template = requireTemplate(templates, key, options.json);

  if (options.body) {
    // The body exactly as stored, so `> file.md` round-trips through run-email-template-edit.
    process.stdout.write(template.value ?? "");
    return;
  }
  if (options.json) {
    writeJSON({ key, subject: template.subject ?? "", value: template.value ?? "" });
    return;
  }

  infoMSG(`Email template ${key}`);
  writeStatus(`  subject  ${template.subject ?? ""}`);
  writeStatus("");
  writeStatus(template.value ?? "");
}

export { runEmailTemplateInfo };
