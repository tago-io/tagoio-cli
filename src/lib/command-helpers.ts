import { Resources } from "@tago-io/sdk";
import prompts from "prompts";

import { getEnvironmentConfig } from "./config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "./messages.js";

interface ProfileOptions {
  environment?: string;
  json?: boolean;
}

interface ConfirmOptions {
  yes?: boolean;
  silent?: boolean;
  json?: boolean;
}

/** Exits 1 with `code: message`, or with `{"error","code"}` on stderr under --json. */
function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/** Message of a rejected call: the SDK rejects with a bare string. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Writes the --json result: one line on stdout. */
function writeJSON(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** The configuration of the environment named by --env, or fails with env_not_found. */
function requireProfileConfig(options: ProfileOptions): NonNullable<ReturnType<typeof getEnvironmentConfig>> & { profileToken: string } {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }
  return config as typeof config & { profileToken: string };
}

/** Opens the profile named by --env, or fails with env_not_found. */
function connectProfile(options: ProfileOptions): Resources {
  const config = requireProfileConfig(options);
  return new Resources({ token: config.profileToken, region: config.profileRegion });
}

/** True when the command will stop and ask: neither -y nor --silent was given. */
function willPrompt(options: ConfirmOptions): boolean {
  return !(options.silent || options.yes);
}

/** True when no input prompt may run: --silent asks for none, and --json keeps stdout, where prompts draw, for the result. */
function cannotPrompt(options: { silent?: boolean; json?: boolean }): boolean {
  return Boolean(options.silent || options.json);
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

export { assertCanConfirm, cannotPrompt, confirmChange, connectProfile, errorText, failWith, requireProfileConfig, willPrompt, writeJSON };
export type { ConfirmOptions };
