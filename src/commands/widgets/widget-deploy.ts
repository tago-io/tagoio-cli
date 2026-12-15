import { Resources, type WidgetInfo } from "@tago-io/sdk";
import kleur from "kleur";
import prompts from "prompts";

import { getApiURL, getEnvironmentConfig, type IWidgetEntry } from "../../lib/config-file.js";
import { isUploadedSource, MAX_SOURCE_BYTES, type TransportContext, uploadWidgetSource } from "../../lib/custom-widget-transport.js";
import { errorHandler, errorHandlerJSON, infoMSG, successMSG } from "../../lib/messages.js";
import { requireLocalScope } from "../../lib/resolve-scope.js";
import { printScopeBanner } from "../../lib/scope-notice.js";
import { searchName } from "../../lib/search-name.js";
import { buildWidget, type BuildResult } from "../../lib/widget-build.js";
import { buildPathOf, widgetPathOf } from "./widget-config.js";

interface IOptions {
  environment?: string;
  all?: boolean;
  dryRun?: boolean;
  token?: string;
  silent?: boolean;
  json?: boolean;
}

type DeployStatus = "deployed" | "built" | "build_failed" | "bundle_failed" | "rejected";

interface DeployResult {
  folder: string;
  dashboard_id: string;
  widget_id: string;
  status: DeployStatus;
  bytes?: number;
  warnings?: string[];
  error?: string;
}

interface DeployContext {
  resources: Resources;
  transport: TransportContext;
  projectRoot: string;
  widgetPath: string;
  buildPath: string;
  dryRun?: boolean;
}

/** Seconds to wait when a 429 carries no Retry-After: the upload limit is per minute. */
const DEFAULT_RETRY_SECONDS = 60;

/** A longer Retry-After fails the placement instead, so a CI run cannot stall on it. */
const MAX_RETRY_SECONDS = 120;

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

/**
 * @description Picks the placements to deploy: every placement of a folder by
 * its exact name, everything with `--all`, or a prompt over the folders. An
 * unknown folder names the closest one rather than guessing, since deploying
 * the wrong widget overwrites its source.
 */
async function selectEntries(list: IWidgetEntry[], folderArg: string | undefined, options: IOptions): Promise<IWidgetEntry[]> {
  if (!list.length) {
    failWith(
      "No widgets in this environment's widgetList. Link existing ones with 'widget-link', or create one with 'widget-create --folder <folder>'.",
      "no_widgets",
      options.json,
    );
  }
  if (options.all) {
    return list;
  }

  const folders = [...new Set(list.map((entry) => entry.folder))];
  if (folderArg) {
    const selected = list.filter((entry) => entry.folder === folderArg);
    if (!selected.length) {
      const closest = searchName(
        folderArg,
        folders.map((folder) => ({ names: [folder], value: folder })),
      );
      failWith(`No widget folder "${folderArg}" in widgetList. Did you mean "${closest}"?`, "not_found", options.json);
    }
    return selected;
  }

  if (options.silent) {
    failWith("Missing required input: folder (or --all)", "missing_input", options.json);
  }
  const { chosen } = await prompts({
    type: "autocompleteMultiselect",
    name: "chosen",
    message: "Which widget folders to deploy?",
    choices: folders.map((folder) => ({ title: folder, value: folder })),
  });
  if (!chosen?.length) {
    failWith("No widget selected.", "missing_input", options.json);
  }
  return list.filter((entry) => (chosen as string[]).includes(entry.folder));
}

/**
 * @description Uploads one placement's source, waiting out the per-minute
 * upload limit once. Refuses a widget that is not a custom widget, because an
 * upload rewires `display.url` on whatever widget the API accepts.
 */
async function publish(context: DeployContext, entry: IWidgetEntry, source: string): Promise<Omit<DeployResult, "folder" | "dashboard_id" | "widget_id">> {
  const widget = await context.resources.dashboards.widgets.info(entry.dashboard_id, entry.widget_id).catch((error: unknown) => {
    return { error: error instanceof Error ? error.message : String(error) };
  });
  if ("error" in widget) {
    return { status: "rejected", error: `widget not found: ${widget.error}` };
  }
  if (widget.type !== "iframe") {
    return { status: "rejected", error: `widget is a "${widget.type}" widget, not a custom widget` };
  }

  const params = { dashboardID: entry.dashboard_id, widgetID: entry.widget_id, source };
  // A timeout or dropped connection fails this placement only, so the others still deploy.
  const upload = () =>
    uploadWidgetSource(context.transport, params).catch((error: unknown) => ({
      kind: "request_error" as const,
      message: error instanceof Error ? error.message : String(error),
    }));

  let response = await upload();
  if (response.kind === "rate_limited") {
    const seconds = response.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS;
    if (seconds > MAX_RETRY_SECONDS) {
      return { status: "rejected", error: `upload limit reached; the API asks to wait ${seconds}s` };
    }
    infoMSG(`Upload limit reached; trying ${entry.folder} again in ${seconds}s.`);
    await new Promise((resolveWait) => setTimeout(resolveWait, seconds * 1000));
    response = await upload();
  }

  if (response.kind === "rate_limited") {
    return { status: "rejected", error: "upload limit reached twice; try again in a minute" };
  }
  if (response.kind === "request_error") {
    // A timeout aborts only the request: the platform may still have pointed the widget at the source.
    const otherURL = otherURLOf(widget, entry.widget_id);
    const restored = otherURL ? await restorePreviousURL(context, entry, otherURL) : null;
    return { status: "rejected", error: restored ? `${response.message}; ${restored}` : response.message };
  }
  const { outcome } = response;
  if (!outcome.success) {
    const fallback = await afterBundleFailure(context, entry, widget);
    return { status: "bundle_failed", warnings: outcome.warnings, error: `source saved but the bundle FAILED (${outcome.error ?? "no detail"}); ${fallback}` };
  }
  return { status: "deployed", warnings: outcome.warnings };
}

/** The URL a widget ran before the upload, when it was not an uploaded source, such as a page hosted elsewhere. */
function otherURLOf(widget: WidgetInfo, widgetID: string): string | null {
  const url = (widget.display as { url?: string } | undefined)?.url;
  return url && !isUploadedSource(url, widgetID) ? url : null;
}

/**
 * @description Says what the widget renders after a failed bundle, which has
 * already pointed `display.url` at the new source. Only a widget that already
 * ran an uploaded source has a previous build to fall back on. A widget that
 * pointed at another URL is put back on it, so a failed deploy does not leave
 * it showing an unbundled source.
 */
async function afterBundleFailure(context: DeployContext, entry: IWidgetEntry, widget: WidgetInfo): Promise<string> {
  const otherURL = otherURLOf(widget, entry.widget_id);
  if (!otherURL) {
    const artifactURL = (widget.display as { artifact_url?: string | null } | undefined)?.artifact_url;
    return artifactURL ? "the widget keeps rendering its previous build" : "the widget has no successful build to render";
  }
  return (await restorePreviousURL(context, entry, otherURL)) ?? "the widget no longer points at the uploaded source, so it was left as is";
}

/**
 * @description Points the widget back at `previousURL` when the upload left it
 * on the uploaded source, or returns `null` when it does not point there. The
 * widget is read again rather than reusing the copy read before the upload,
 * which can be minutes old: the PUT does not merge (see widget-edit), so only
 * `display.url` changes and an edit made meanwhile is kept.
 */
async function restorePreviousURL(context: DeployContext, entry: IWidgetEntry, previousURL: string): Promise<string | null> {
  const failure = (error: unknown, what: string) =>
    `${what} failed (${error instanceof Error ? error.message : String(error)}), so it may show an unbundled source; set its URL back to ${previousURL} in the Admin`;
  const widgets = context.resources.dashboards.widgets;

  const current = await widgets.info(entry.dashboard_id, entry.widget_id).catch((error: unknown) => ({ error }));
  if ("error" in current) {
    return failure(current.error, "reading the widget back");
  }
  const display = { ...current.display } as Record<string, unknown> & { url?: string };
  if (!display.url || !isUploadedSource(display.url, entry.widget_id)) {
    return null;
  }

  // analysis_run is always sent, since a body without it clears it.
  return widgets
    .edit(entry.dashboard_id, entry.widget_id, { display: { ...display, url: previousURL }, analysis_run: current.analysis_run ?? null } as Partial<WidgetInfo>)
    .then(() => `the widget was pointed back at its previous URL, ${previousURL}`)
    .catch((error: unknown) => failure(error, "pointing the widget back at its previous URL"));
}

/**
 * @description Builds a folder and checks the platform's size cap, returning
 * the failure as a value so the caller can report it per placement.
 */
async function buildFolder(context: Pick<DeployContext, "projectRoot" | "widgetPath" | "buildPath">, folder: string): Promise<BuildResult | { error: string }> {
  const built = await buildWidget({ projectRoot: context.projectRoot, widgetPath: context.widgetPath, buildPath: context.buildPath, folder }).catch(
    (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
  );
  if (!("error" in built) && built.bytes > MAX_SOURCE_BYTES) {
    return { error: `the built source has ${built.bytes} bytes, over the ${MAX_SOURCE_BYTES} byte limit` };
  }
  return built;
}

/**
 * @description Builds each selected folder once and uploads it to every one of
 * its placements. Failures are collected rather than stopping the run, so one
 * broken widget does not hold back the others. A folder already built (by
 * `widget-create`, before it made the widget) is passed in `prebuilt`.
 */
async function deployEntries(context: DeployContext, entries: IWidgetEntry[], prebuilt?: Map<string, BuildResult>): Promise<DeployResult[]> {
  const results: DeployResult[] = [];
  const folders = [...new Set(entries.map((entry) => entry.folder))];

  for (const folder of folders) {
    const placements = entries.filter((entry) => entry.folder === folder);
    const built = prebuilt?.get(folder) ?? (await buildFolder(context, folder));
    if ("error" in built) {
      results.push(...placements.map((entry) => ({ ...entry, status: "build_failed" as const, error: built.error })));
      continue;
    }

    results.push(...(await deployPlacements(context, placements, built)));
  }
  return results;
}

/**
 * @description Uploads one built folder to each of its placements. After a
 * bundle failure the rest are not uploaded: the same source would fail again,
 * and each upload would spend one of the per-minute uploads and could point
 * another widget at the unbundled source.
 */
async function deployPlacements(context: DeployContext, placements: IWidgetEntry[], built: BuildResult): Promise<DeployResult[]> {
  const results: DeployResult[] = [];
  let failedWidgetID: string | undefined;
  for (const entry of placements) {
    if (failedWidgetID) {
      results.push({
        ...entry,
        bytes: built.bytes,
        status: "bundle_failed",
        error: `not uploaded: the same source failed to bundle on widget ${failedWidgetID}`,
      });
      continue;
    }
    const outcome = context.dryRun ? { status: "built" as const } : await publish(context, entry, built.source);
    results.push({ ...entry, bytes: built.bytes, ...outcome });
    if (outcome.status === "bundle_failed") {
      failedWidgetID = entry.widget_id;
    }
  }
  return results;
}

function reportResult(result: DeployResult): void {
  const target = `${result.folder} → widget ${result.widget_id}`;
  if (result.status === "deployed" || result.status === "built") {
    successMSG(`${target} (${result.bytes} bytes)${result.status === "built" ? " built, not uploaded (--dry-run)" : ""}`);
  } else {
    infoMSG(kleur.red(`${target}: ${result.status}: ${result.error}`));
  }
  for (const warning of result.warnings ?? []) {
    infoMSG(kleur.yellow(`  ${warning}`));
  }
}

async function widgetDeploy(folderArg: string | undefined, options: IOptions) {
  const scope = requireLocalScope("widget-deploy");
  printScopeBanner(scope, options.silent);

  const config = getEnvironmentConfig(options.environment);
  if (!config) {
    failWith("Environment not found", "env_not_found", options.json);
  }
  const token = options.token ?? config.profileToken;
  if (!token) {
    failWith("No profile token found. Pass --token or run 'tagoio login'.", "env_not_found", options.json);
  }

  const entries = await selectEntries(config.widgetList ?? [], folderArg, options);
  const context: DeployContext = {
    resources: new Resources({ token, region: config.profileRegion }),
    transport: { apiURL: getApiURL(config.profileRegion), token },
    projectRoot: scope.root,
    widgetPath: widgetPathOf(config),
    buildPath: buildPathOf(config),
    dryRun: options.dryRun,
  };

  const results = await deployEntries(context, entries);
  if (options.json) {
    process.stdout.write(`${JSON.stringify(results)}\n`);
  } else {
    results.forEach(reportResult);
  }

  const failed = results.filter((result) => result.status !== "deployed" && result.status !== "built");
  if (failed.length) {
    failWith(`${failed.length} of ${results.length} widget placement(s) failed.`, "deploy_failed", options.json);
  }
}

export { buildFolder, deployEntries, publish, selectEntries, widgetDeploy };
export type { DeployContext, DeployResult };
