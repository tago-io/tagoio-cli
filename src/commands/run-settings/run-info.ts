import type { Resources } from "@tago-io/sdk";

import { connectProfile, errorText, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, writeStatus } from "../../lib/messages.js";
import { readRunSettings } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  json?: boolean;
}

interface CustomDomain {
  url: string;
  /** True once every DNS record the domain needs is in place. */
  active: boolean;
}

interface RunReport {
  name: string;
  sub_title: string;
  url: string;
  custom_domain: CustomDomain | null;
  /** The Admin's "Publish TagoRUN" switch. */
  active: boolean;
  signup_method: string;
  logo: string;
  signin_logo: string;
  favicon: string;
}

/**
 * A profile without a custom domain gets a 400 whose only detail is the message
 * "Custom Domain not configured yet", and the SDK passes on just the message.
 * Matching a loose part of it keeps small wording changes from turning into warnings.
 */
const NO_CUSTOM_DOMAIN = /not configured/i;

/**
 * The custom domain, or null when none is set. Another error only costs this
 * one field, so it is reported on stderr instead of failing the command.
 */
async function readCustomDomain(resources: Resources, profileID: string): Promise<CustomDomain | null> {
  const domain = await resources.run.getCustomDomain(profileID).catch((error: unknown) => {
    const reason = errorText(error);
    if (!NO_CUSTOM_DOMAIN.test(reason)) {
      writeStatus(`Could not read the TagoRUN custom domain: ${reason}`);
    }
    return null;
  });
  if (!domain) {
    return null;
  }
  const host = domain.subdomain ? `${domain.subdomain}.${domain.domain}` : domain.domain;
  return { url: `https://${host}`, active: domain.active };
}

function printReport(report: RunReport): void {
  const custom = report.custom_domain;
  const customText = custom ? `${custom.url}${custom.active ? "" : " (DNS not verified yet)"}` : "not set";
  infoMSG(`TagoRUN: ${report.name}`);
  writeStatus(`  url            ${report.url}`);
  writeStatus(`  custom domain  ${customText}`);
  writeStatus(`  sub-title      ${report.sub_title}`);
  writeStatus(`  published      ${report.active ? "yes" : "no"}`);
  writeStatus(`  signup         ${report.signup_method}`);
  writeStatus(`  logo           ${report.logo || "not set"}`);
  writeStatus(`  signin logo    ${report.signin_logo || "not set (uses the logo)"}`);
  writeStatus(`  favicon        ${report.favicon || "not set"}`);
}

/** Shows the TagoRUN name, its URLs, its images and whether it is published. */
async function runInfo(options: IOptions): Promise<void> {
  const resources = connectProfile(options);
  const settings = await readRunSettings(resources, options.json);
  // `profile` is in the response but not in the SDK's RunInfo.
  const { profile } = settings as typeof settings & { profile: string };
  const customDomain = await readCustomDomain(resources, profile);
  const report: RunReport = {
    name: settings.name,
    sub_title: settings.sub_title ?? "",
    url: `https://${settings.url}`,
    custom_domain: customDomain,
    active: settings.active,
    signup_method: settings.signup_method,
    logo: settings.logo ?? "",
    signin_logo: settings.signup_logo ?? "",
    favicon: settings.favicon ?? "",
  };
  if (options.json) {
    writeJSON(report);
    return;
  }
  printReport(report);
}

export { runInfo };
