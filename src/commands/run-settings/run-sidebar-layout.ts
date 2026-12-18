import { infoMSG, successMSG } from "../../lib/messages.js";
import { connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { isPlainObject } from "../../lib/is-plain-object.js";
import { readRunSettings, saveRunSettings } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  allowHide?: boolean;
  dashboardSearch?: boolean;
  dashboardLabel?: string;
  json?: boolean;
}

/** The Admin's Grid/List toggle, stored in `theme.sidebar_layout.button_style`. */
const BUTTON_STYLES: readonly string[] = ["grid", "list"];

/** The sidebar-wide settings in `theme.sidebar_layout`. */
interface SidebarLayout {
  button_style: string;
  allow_hide: boolean;
}

/** What TagoRUN shows for a profile that never saved a layout: Grid, with hiding off. */
const DEFAULT_LAYOUT: SidebarLayout = { button_style: "grid", allow_hide: false };

function resolveStyle(style: string | undefined, useJSON?: boolean): string | undefined {
  const normalized = style?.toLowerCase();
  if (normalized !== undefined && !BUTTON_STYLES.includes(normalized)) {
    failWith(`Layout "${style}" is not one of: ${BUTTON_STYLES.join(", ")}.`, "invalid_layout", useJSON);
  }
  return normalized;
}

/** The layout in effect: the stored keys over the defaults. */
function effectiveLayout(stored: Record<string, unknown>): SidebarLayout {
  return {
    button_style: typeof stored.button_style === "string" ? stored.button_style : DEFAULT_LAYOUT.button_style,
    allow_hide: typeof stored.allow_hide === "boolean" ? stored.allow_hide : DEFAULT_LAYOUT.allow_hide,
  };
}

/** Only the settings the user passed, so the save leaves the rest of sidebar_layout as stored. */
function requestedChanges(style: string | undefined, allowHide: boolean | undefined): Partial<SidebarLayout> {
  const changes: Partial<SidebarLayout> = {};
  if (style !== undefined) {
    changes.button_style = style;
  }
  if (allowHide !== undefined) {
    changes.allow_hide = allowHide;
  }
  return changes;
}

/**
 * The Dashboards list under the buttons, stored in `dashboard_list`. TagoRUN
 * reads a missing or false `enable_search` as no search, and a missing or
 * blank `label` as the title "Dashboards".
 */
interface DashboardList {
  enable_search: boolean;
  label: string | null;
}

function effectiveDashboardList(stored: Record<string, unknown>): DashboardList {
  return {
    enable_search: stored.enable_search === true,
    label: typeof stored.label === "string" && stored.label.trim() ? stored.label : null,
  };
}

/** Only the settings the user passed. A blank label is stored as null, as the Admin stores the default title. */
function requestedListChanges(options: IOptions): Partial<DashboardList> {
  const changes: Partial<DashboardList> = {};
  if (options.dashboardSearch !== undefined) {
    changes.enable_search = options.dashboardSearch;
  }
  if (options.dashboardLabel !== undefined) {
    changes.label = options.dashboardLabel.trim() ? options.dashboardLabel : null;
  }
  return changes;
}

/** Merges the changes over a stored object and says whether anything differs from it. */
function mergeChanges(stored: Record<string, unknown>, changes: object): { merged: Record<string, unknown>; changed: boolean } {
  // Compared with what is stored, not with the defaults: a value the user asks
  // for is saved even when the profile never stored one.
  const changed = Object.entries(changes).some(([key, value]) => stored[key] !== value);
  return { merged: { ...stored, ...changes }, changed };
}

const STYLE_NAMES: Record<string, string> = { grid: "Grid", list: "List" };

function describeLayout(layout: SidebarLayout): string {
  // A value the Admin does not write is shown as stored, not passed off as Grid.
  const style = STYLE_NAMES[layout.button_style] ?? JSON.stringify(layout.button_style);
  return `${style} layout; users ${layout.allow_hide ? "can" : "cannot"} hide buttons`;
}

function describeDashboardList(list: DashboardList): string {
  const title = list.label === null ? "the default title" : `the title ${JSON.stringify(list.label)}`;
  return `the Dashboards list has ${list.enable_search ? "search" : "no search"} and ${title}`;
}

interface SidebarView {
  layout: SidebarLayout;
  list: DashboardList;
  updated: boolean;
  requested: boolean;
}

function reportLayout(view: SidebarView, options: IOptions): void {
  const { layout, list, updated, requested } = view;
  if (options.json) {
    writeJSON({ ...layout, dashboard_search: list.enable_search, dashboard_label: list.label, updated });
    return;
  }
  const description = `${describeLayout(layout)}; ${describeDashboardList(list)}`;
  if (updated) {
    successMSG(`Sidebar set to ${description}.`);
    return;
  }
  infoMSG(`Sidebar: ${description}.${requested ? " No changes made." : ""}`);
}

/**
 * Shows or changes the layout and the Dashboards list. `PUT /run` replaces
 * `theme` as a whole, so a layout change sends the full theme read just before
 * it, with only sidebar_layout changed. `dashboard_list` goes whole too, with
 * the stored keys kept.
 */
async function runSidebarLayout(style: string | undefined, options: IOptions): Promise<void> {
  const requestedStyle = resolveStyle(style, options.json);
  const layoutChanges = requestedChanges(requestedStyle, options.allowHide);
  const listChanges = requestedListChanges(options);
  const resources = connectProfile(options);
  const settings = await readRunSettings(resources, options.json);
  const theme = (settings.theme ?? {}) as Record<string, unknown>;
  const storedLayout = isPlainObject(theme.sidebar_layout) ? theme.sidebar_layout : {};
  // The SDK's RunInfo has no dashboard_list; the API returns it, null until first saved.
  const dashboardList = (settings as { dashboard_list?: unknown }).dashboard_list;
  const storedList = isPlainObject(dashboardList) ? dashboardList : {};

  const layout = mergeChanges(storedLayout, layoutChanges);
  const list = mergeChanges(storedList, listChanges);
  const patch = {
    ...(layout.changed ? { theme: { ...theme, sidebar_layout: layout.merged } } : {}),
    ...(list.changed ? { dashboard_list: list.merged } : {}),
  };
  const updated = layout.changed || list.changed;
  if (updated) {
    await saveRunSettings(resources, patch, options.json);
  }
  const requested = Object.keys(layoutChanges).length + Object.keys(listChanges).length > 0;
  reportLayout({ layout: effectiveLayout(layout.merged), list: effectiveDashboardList(list.merged), updated, requested }, options);
}

export { runSidebarLayout };
