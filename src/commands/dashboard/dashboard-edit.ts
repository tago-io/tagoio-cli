import { Resources, type DashboardInfo } from "@tago-io/sdk";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "../../lib/messages.js";
import { assertTagMode, buildTagPairs, combineTags, readsStoredTags } from "../../lib/tag-pairs.js";
import { pickDashboardIDFromTagoIO } from "../../prompt/pick-dashboard-id-from-tagoio.js";
import { buildBackground, type DashboardIcon, parseBackground, parseBlueprintDevices, parseDeviceBehavior, parseIcon, parseTabs } from "./dashboard-payload.js";

interface IOptions {
  environment?: string;
  label?: string;
  tab?: string[];
  tabs?: string;
  tabsFile?: string;
  blueprintDevices?: string;
  blueprintDevicesFile?: string;
  blueprintDeviceBehavior?: string;
  visible?: boolean;
  hidden?: boolean;
  icon?: string;
  iconColor?: string;
  /** A #RRGGBB color or "default"; undefined leaves the background alone. */
  background?: string;
  /** --header-autohide or --no-header-autohide; undefined leaves the title bar alone. */
  headerAutohide?: boolean;
  tagkey?: string[];
  tagvalue?: string[];
  mergeTags?: boolean;
  appendTags?: boolean;
  silent?: boolean;
  json?: boolean;
}

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

async function dashboardEdit(idArg: string | undefined, options: IOptions) {
  assertTagMode(options);
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }

  if (options.visible && options.hidden) {
    failWith("--visible and --hidden cannot be used together.", "conflicting_flags", options.json);
  }

  // Parsed before any call so a malformed flag costs no round trip.
  const tabs = parseTabs(options);
  const blueprintDevices = parseBlueprintDevices(options);
  const deviceBehavior = parseDeviceBehavior(options);
  const icon = parseIcon(options);
  const background = parseBackground(options);

  // The dashboard PUT only touches the fields sent, so the patch carries just
  // what was asked for. Tabs and slots replace the stored list as a whole.
  const patch: Record<string, unknown> = {};
  if (options.label !== undefined) {
    patch.label = options.label;
  }
  if (tabs) {
    patch.tabs = tabs;
  }
  if (blueprintDevices) {
    patch.blueprint_devices = blueprintDevices;
  }
  if (deviceBehavior) {
    patch.blueprint_device_behavior = deviceBehavior;
  }
  if (options.visible || options.hidden) {
    patch.visible = Boolean(options.visible);
  }

  const changesTheme = options.headerAutohide !== undefined;
  const changesBackground = background !== undefined;
  if (Object.keys(patch).length === 0 && !options.tagkey?.length && !icon && !changesTheme && !changesBackground) {
    failWith(
      "Nothing to update — pass --label, --tab/--tabs, --blueprint-devices, --blueprint-device-behavior, --visible/--hidden, --icon/--icon-color, --header-autohide, --background, or tags.",
      "no_changes",
      options.json,
    );
  }

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  let id = idArg;
  if (!id) {
    if (options.silent) {
      failWith("Missing required input: id", "missing_input", options.json);
    }
    id = await pickDashboardIDFromTagoIO(resources);
  }

  // Only Blueprint changes, the icon, the theme, the background and merged or appended tags need the stored dashboard; other edits must not pay for the lookup.
  const needsBlueprint = Boolean(blueprintDevices) || Boolean(deviceBehavior);
  const needsCurrent = needsBlueprint || Boolean(icon) || changesTheme || changesBackground || readsStoredTags(options);
  const current = needsCurrent
    ? await resources.dashboards.info(id).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        failWith(`Dashboard with id ${id} not found: ${message}`, "not_found", options.json);
      })
    : undefined;

  // Probed: the API stores slots on a Normal dashboard without complaint, and
  // the type stays "dashboard", so the slots would sit there doing nothing.
  if (needsBlueprint && current?.type !== "blueprint") {
    failWith(`Dashboard ${id} is a Normal dashboard; Blueprint slots and device selectors only work on a Blueprint dashboard.`, "not_blueprint", options.json);
  }

  // The icon goes back whole, so changing only its color keeps the stored url and vice versa.
  if (icon) {
    const merged: DashboardIcon = { ...((current?.icon as DashboardIcon | null) ?? {}), ...icon };
    if (!merged.url) {
      failWith(`Dashboard ${id} has no icon yet; pass --icon with --icon-color.`, "missing_icon", options.json);
    }
    patch.icon = merged;
  }

  // Probed: the PUT replaces theme as a whole, so the stored keys go back with
  // the one changed, as the Admin's own toggle does.
  if (changesTheme) {
    const storedTheme = (current?.theme as Record<string, unknown> | null | undefined) ?? {};
    patch.theme = { ...storedTheme, header_autohide: options.headerAutohide };
  }

  if (changesBackground) {
    patch.background = buildBackground(current?.background, background);
  }

  if (options.tagkey?.length) {
    const incoming = buildTagPairs(options.tagkey, options.tagvalue);
    patch.tags = combineTags(current?.tags ?? [], incoming, options);
  }

  await resources.dashboards.edit(id, patch as Partial<DashboardInfo>).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Failed to edit dashboard ${id}: ${message}`, "edit_failed", options.json);
  });

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id, updated: true })}\n`);
    return;
  }

  successMSG(`Dashboard ${id} updated.`);
}

export { dashboardEdit };
