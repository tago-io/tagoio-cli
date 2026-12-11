import { Resources, type RunInfo } from "@tago-io/sdk";
import prompts from "prompts";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "../../lib/messages.js";

interface ProfileOptions {
  environment?: string;
  json?: boolean;
}

interface ConfirmOptions {
  yes?: boolean;
  silent?: boolean;
  json?: boolean;
}

/** The parts of the TagoRUN settings this family writes. */
interface RunSettingsPatch {
  sidebar_buttons?: unknown[];
  email_templates?: Record<string, unknown>;
  theme?: Record<string, unknown>;
}

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeJSON(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** Opens the profile named by --env, or fails with env_not_found. */
function connectProfile(options: ProfileOptions): Resources {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }
  return new Resources({ token: config.profileToken, region: config.profileRegion });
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

/** True when the command will stop and ask: neither -y nor --silent was given. */
function willPrompt(options: ConfirmOptions): boolean {
  return !(options.silent || options.yes);
}

/**
 * Fails when --json would have to prompt: the prompt writes to stdout, which
 * --json keeps for the result alone. Commands call it before any API request.
 */
function assertCanConfirm(options: ConfirmOptions): void {
  if (options.json && willPrompt(options)) {
    failWith("Pass -y to confirm when using --json.", "confirmation_required", true);
  }
}

/** Asks before a change. Returns false, and says nothing was changed, when declined. */
async function confirmChange(message: string, options: ConfirmOptions): Promise<boolean> {
  if (!willPrompt(options)) {
    return true;
  }
  assertCanConfirm(options);
  const { confirm } = await prompts({ type: "confirm", name: "confirm", message, initial: false });
  if (confirm !== true) {
    successMSG("Cancelled. No changes made.");
    return false;
  }
  return true;
}

/** Fails with missing_input when a required argument or flag was not given. */
function requireInput(value: string | undefined, name: string, useJSON?: boolean): string {
  if (!value) {
    failWith(`Missing required input: ${name}`, "missing_input", useJSON);
  }
  return value;
}

export { assertCanConfirm, confirmChange, connectProfile, errorText, failWith, readRunSettings, requireInput, saveRunSettings, willPrompt, writeJSON };
export type { ConfirmOptions };
