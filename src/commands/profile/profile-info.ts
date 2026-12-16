import type { Resources } from "@tago-io/sdk";

import { connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, writeStatus } from "../../lib/messages.js";

interface IOptions {
  environment?: string;
  json?: boolean;
}

interface Usage {
  used: number;
  limit: number;
}

interface ProfileReport {
  id: string;
  name: string;
  plan: string;
  run_url: string | null;
  addons: Record<string, boolean>;
  usage: Record<string, Usage>;
  resources: Record<string, number>;
}

/**
 * `GET /profile/{id}/summary` as the API returns it. The SDK's ProfileSummary
 * leaves out `tago_run` and types the maps without an index signature.
 */
interface SummaryResponse {
  amount?: Record<string, number>;
  limit?: Record<string, number>;
  limit_used?: Record<string, number>;
  tago_run?: string;
  addons?: Record<string, unknown>;
}

/** The add-on flags; the API also returns `profile` and `updated_at` in the same object. */
const ADDON_KEYS = ["mobile", "custom_dns", "control_tower"] as const;

function pickAddons(addons: Record<string, unknown> | undefined): Record<string, boolean> {
  return Object.fromEntries(ADDON_KEYS.map((key) => [key, addons?.[key] === true]));
}

/** One entry per limit the profile has, with what is used of it this billing period. */
function buildUsage(limit: Record<string, number> = {}, used: Record<string, number> = {}): Record<string, Usage> {
  return Object.fromEntries(Object.entries(limit).map(([key, max]) => [key, { used: used[key] ?? 0, limit: max }]));
}

async function readReport(resources: Resources, useJSON?: boolean): Promise<ProfileReport> {
  const fail = (error: unknown): never => failWith(`Failed to read the profile: ${errorText(error)}`, "read_failed", useJSON);
  const profile = await resources.profiles.info("current").catch(fail);
  const summary = (await resources.profiles.summary(profile.info.id).catch(fail)) as unknown as SummaryResponse;
  return {
    id: profile.info.id,
    name: profile.info.name,
    plan: profile.account_plan,
    run_url: summary.tago_run ? `https://${summary.tago_run}` : null,
    addons: pickAddons(summary.addons),
    usage: buildUsage(summary.limit, summary.limit_used),
    resources: summary.amount ?? {},
  };
}

function percent({ used, limit }: Usage): string {
  return limit > 0 ? `${Math.round((used / limit) * 100)}%` : "-";
}

function printUsage(usage: Record<string, Usage>): void {
  const width = Math.max(...Object.keys(usage).map((key) => key.length), "resource".length);
  writeStatus(`  ${"resource".padEnd(width)}  ${"used".padStart(12)}  ${"limit".padStart(12)}  ${"%".padStart(5)}`);
  for (const [key, entry] of Object.entries(usage)) {
    writeStatus(`  ${key.padEnd(width)}  ${String(entry.used).padStart(12)}  ${String(entry.limit).padStart(12)}  ${percent(entry).padStart(5)}`);
  }
}

/** Human view, all on stderr: stdout stays for data. */
function printReport(report: ProfileReport): void {
  const addons = Object.entries(report.addons).map(([key, on]) => `${key} ${on ? "on" : "off"}`);
  const counts = Object.entries(report.resources).map(([key, count]) => `${key} ${count}`);
  infoMSG(`Profile: ${report.name} [${report.id}]`);
  writeStatus(`  plan       ${report.plan}`);
  writeStatus(`  add-ons    ${addons.join(", ")}`);
  writeStatus(`  TagoRUN    ${report.run_url ?? "not set"}`);
  writeStatus(`  resources  ${counts.join(", ")}`);
  writeStatus("");
  printUsage(report.usage);
}

/** Shows the profile's plan, add-ons, resource counts and how much of each limit is used. */
async function profileInfo(options: IOptions): Promise<void> {
  const resources = connectProfile(options);
  const report = await readReport(resources, options.json);
  if (options.json) {
    writeJSON(report);
    return;
  }
  printReport(report);
}

export { profileInfo };
