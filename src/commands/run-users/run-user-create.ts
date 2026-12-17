import { Resources, type UserCreateInfo } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, infoMSG, requireOrFail, successMSG } from "../../lib/messages.js";
import { buildTags } from "../devices/device-create.js";
import { loadTemplates, requireTemplate } from "../run-settings/email-template-store.js";
import { resolveRunUserPassword } from "./run-user-password.js";

interface IOptions {
  environment?: string;
  name?: string;
  timezone?: string;
  company?: string;
  phone?: string;
  language?: string;
  tagkey?: string[];
  tagvalue?: string[];
  inactive?: boolean;
  generatePassword?: boolean;
  sendEmail?: boolean;
  emailTemplate?: string;
  silent?: boolean;
  json?: boolean;
}

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/**
 * Shape only — no claim about deliverability.
 *
 * Worth checking offline because a malformed address is almost always a typo,
 * and on a profile at its Run user quota a wasted round trip is expensive.
 */
function assertEmailShape(email: string, options: IOptions) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    failWith(`"${email}" is not a valid email address.`, "invalid_email", options.json);
  }
}

/**
 * @description Resolves the timezone for a new user.
 *
 * The API requires the field, and no profile-level timezone exists — probed
 * `profiles.info("current")` and `run.info()`, neither carries one.
 * `account.info()` does, and works with the profile token these commands
 * already hold; `start-config.ts` and `list-env.ts` already call it.
 *
 * Called lazily: the lookup costs ~800ms, so it runs only when `--timezone` is
 * absent and only after the email pre-check has passed. The prompt fallback
 * covers an account whose timezone is unset — the field is typed `string`, but
 * nothing guarantees a value, and sending an empty one would fail the create.
 */
async function resolveTimezone(resources: Resources, options: IOptions): Promise<string> {
  if (options.timezone) {
    return options.timezone;
  }

  const account = await resources.account.info().catch(() => null);
  if (account?.timezone) {
    return account.timezone;
  }

  return requireOrFail(undefined, "timezone", {
    silent: options.silent,
    json: options.json,
    promptMessage: "Timezone (e.g. America/Sao_Paulo):",
  });
}

/** Flag combinations that cannot work, refused before any request. */
function assertCreateFlags(options: IOptions) {
  if (options.silent && !options.generatePassword) {
    failWith("A typed password needs a prompt, so --silent also needs --generate-password.", "missing_input", options.json);
  }
  if (options.emailTemplate && !options.sendEmail) {
    failWith("--email-template only works with --send-email.", "conflicting_flags", options.json);
  }
  if (options.sendEmail && options.inactive) {
    failWith("--send-email cannot be used with --inactive: the API only emails an active user.", "conflicting_flags", options.json);
  }
}

/**
 * The API sends the welcome email in place of a template key it does not
 * know, so a typo would reach the user as the wrong email. Checked before the
 * create, since a sent email cannot be taken back.
 */
async function assertTemplateExists(resources: Resources, options: IOptions) {
  if (!options.emailTemplate) {
    return;
  }
  const templates = await loadTemplates(resources, options.json);
  requireTemplate(templates, options.emailTemplate, options.json);
}

/**
 * With --generate-password TagoIO creates the password: it never reaches the
 * CLI, and the user must set a new one at their first sign-in. Otherwise the
 * only input is the masked prompt; no flag carries a password, which is why
 * assertCreateFlags refuses --silent without --generate-password.
 */
async function passwordFields(email: string, options: IOptions): Promise<Pick<UserCreateInfo, "password" | "generate_password">> {
  if (options.generatePassword) {
    return { generate_password: true };
  }
  const password = await resolveRunUserPassword(options, `Password for ${email}:`);
  return { password };
}

/** `true` sends the Run's welcome email; a key names another email template. */
function emailField(options: IOptions): Pick<UserCreateInfo, "send_email"> {
  return options.sendEmail ? { send_email: options.emailTemplate ?? true } : {};
}

function printCreated(id: string, email: string, name: string, options: IOptions) {
  // On stderr in both modes, so a script reading --json still sees it.
  if (options.generatePassword && !options.sendEmail) {
    infoMSG("TagoIO generated the password and sent no email, so nobody knows it. Pass --send-email so the user gets one.");
  }
  if (options.json) {
    // `userCreate` resolves `{ user }` — the fourth distinct id key in this
    // codebase, after `{ device_id }`, `{ action }` and `{ dictionary }`.
    process.stdout.write(`${JSON.stringify({ id, email, name, active: !options.inactive })}\n`);
    return;
  }

  successMSG(`Run user created: ${email} [${id}].`);
}

async function runUserCreate(emailArg: string | undefined, options: IOptions) {
  assertCreateFlags(options);

  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  const email = await requireOrFail(emailArg, "email", {
    silent: options.silent,
    json: options.json,
    promptMessage: "Email:",
  });

  assertEmailShape(email, options);

  const name = await requireOrFail(options.name, "name", {
    silent: options.silent,
    json: options.json,
    promptMessage: "Name:",
  });

  await assertTemplateExists(resources, options);

  // The API rejects a duplicate email with its own opaque error, and the Run
  // user quota makes a wasted create expensive. Checking first turns that into
  // something actionable — the same reason `secret-create` pre-checks its key.
  //
  // Deliberately before the password prompt: there is no point typing a
  // credential for a create that is already doomed. A failing lookup is ignored
  // — the API stays the authority, and a listing outage must not block a create.
  const existing = await resources.run.listUsers({ amount: 10000, fields: ["id", "email"] }).catch(() => null);
  const clash = existing?.find((user) => user.email?.toLowerCase() === email.toLowerCase());
  if (clash) {
    failWith(`A run user with the email ${email} already exists. Emails are unique within a profile.`, "email_exists", options.json);
  }

  const timezone = await resolveTimezone(resources, options);

  const passwordInput = await passwordFields(email, options);

  const tags = buildTags(options.tagkey, options.tagvalue);

  const payload: UserCreateInfo = {
    name,
    email,
    ...passwordInput,
    ...emailField(options),
    timezone,
    active: !options.inactive,
    ...(options.company ? { company: options.company } : {}),
    ...(options.phone ? { phone: options.phone } : {}),
    ...(options.language ? { language: options.language } : {}),
    ...(tags ? { tags } : {}),
  };

  const created = await resources.run.userCreate(payload).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    // Only the API's message is reported. Echoing the payload here would put the
    // password into whatever captured the error. The quota rejection already
    // names its own limit, so it passes through intact.
    failWith(`Failed to create run user ${email}: ${message}`, "create_failed", options.json);
  });

  if (!created) {
    return;
  }

  printCreated(created.user, email, name, options);
}

export { assertEmailShape, runUserCreate };
