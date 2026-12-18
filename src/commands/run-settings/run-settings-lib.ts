import type { Resources, RunInfo } from "@tago-io/sdk";

import { errorText, failWith } from "../../lib/command-helpers.js";

/** The parts of the TagoRUN settings this family writes. */
interface RunSettingsPatch {
  name?: string;
  logo?: string;
  signup_logo?: string;
  favicon?: string;
  sidebar_buttons?: unknown[];
  email_templates?: Record<string, unknown>;
  theme?: Record<string, unknown>;
  dashboard_list?: Record<string, unknown>;
}

async function readRunSettings(resources: Resources, useJSON?: boolean): Promise<RunInfo> {
  return resources.run.info().catch((error: unknown) => {
    failWith(`Failed to read the TagoRUN settings: ${errorText(error)}`, "read_failed", useJSON);
  });
}

/**
 * Writes only the fields in the patch: `PUT /run` keeps every top-level field
 * it is not sent. Inside a field there is no merge, so a patch of
 * `email_templates` must carry every template, and a patch of `theme` every
 * theme key (preset, sign-in background, sidebar layout), not just the changed one.
 */
async function saveRunSettings(resources: Resources, patch: RunSettingsPatch, useJSON?: boolean): Promise<void> {
  await resources.run.edit(patch as Parameters<Resources["run"]["edit"]>[0]).catch((error: unknown) => {
    failWith(`Failed to save the TagoRUN settings: ${errorText(error)}`, "edit_failed", useJSON);
  });
}

/** Fails with missing_input when a required argument or flag was not given. */
function requireInput(value: string | undefined, name: string, useJSON?: boolean): string {
  if (!value) {
    failWith(`Missing required input: ${name}`, "missing_input", useJSON);
  }
  return value;
}

export { readRunSettings, requireInput, saveRunSettings };
