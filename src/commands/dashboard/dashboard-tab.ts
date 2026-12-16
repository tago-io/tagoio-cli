import type { DashboardInfo, Resources } from "@tago-io/sdk";

import { cannotPrompt, connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, successMSG, writeStatus } from "../../lib/messages.js";
import { pickDashboardIDFromTagoIO } from "../../prompt/pick-dashboard-id-from-tagoio.js";
import type { DashboardTab } from "./dashboard-payload.js";

interface IOptions {
  environment?: string;
  type?: string;
  label?: string;
  link?: string;
  create?: boolean;
  silent?: boolean;
  json?: boolean;
}

/** The CLI's tab type names, by the value the API stores in `type`. Probed against the Admin. */
const TAB_TYPES: Record<string, string> = { dashboard: "", link: "link", hidden: "hidden", single_widget: "single_widget" };

interface TabView {
  key: string;
  label: string;
  type: string;
  link?: string;
}

/** Older dashboards mark a hidden tab with `hidden: true` and an empty type, as dashboard-info reads it. */
function typeName(tab: DashboardTab): string {
  const stored = tab.type || (tab.hidden === true ? "hidden" : "");
  const match = Object.entries(TAB_TYPES).find(([, value]) => value === stored);
  return match ? match[0] : String(stored);
}

function viewTab(tab: DashboardTab): TabView {
  const view: TabView = { key: tab.key, label: tab.value, type: typeName(tab) };
  if (typeof tab.link === "string") {
    view.link = tab.link;
  }
  return view;
}

function parseType(type: string | undefined, useJSON?: boolean): string | undefined {
  if (type !== undefined && !(type in TAB_TYPES)) {
    failWith(`--type "${type}" is not one of: ${Object.keys(TAB_TYPES).join(", ")}.`, "invalid_type", useJSON);
  }
  return type === undefined ? undefined : TAB_TYPES[type];
}

/** TagoRUN users open this URL, so a typo or a `javascript:` link is refused, as `--icon` refuses one. */
function isHttpsURL(text: string): boolean {
  return URL.canParse(text) && new URL(text).protocol === "https:";
}

function hasChanges(options: IOptions): boolean {
  return options.type !== undefined || options.label !== undefined || options.link !== undefined;
}

/** Checks the flags against each other before any request. */
function validateFlags(key: string | undefined, options: IOptions): void {
  if (!key && (hasChanges(options) || options.create)) {
    failWith("Missing required input: tab key", "missing_input", options.json);
  }
  if (key && !hasChanges(options) && !options.create) {
    failWith("Nothing to change: pass --type, --label or --link.", "no_changes", options.json);
  }
  if (options.label !== undefined && !options.label.trim()) {
    failWith("--label cannot be empty.", "invalid_value", options.json);
  }
  if (options.link !== undefined && !isHttpsURL(options.link)) {
    failWith(`--link "${options.link}" is not an https:// URL.`, "invalid_link", options.json);
  }
  parseType(options.type, options.json);
}

/**
 * The tab with the flags applied. A new type replaces the older `hidden` flag,
 * which would otherwise keep the tab hidden. A link tab needs a URL; any other
 * type drops it.
 */
function changeTab(tab: DashboardTab, options: IOptions): DashboardTab {
  const changed: DashboardTab = { ...tab };
  const type = parseType(options.type, options.json);
  if (type !== undefined) {
    changed.type = type;
    delete changed.hidden;
  }
  if (options.label !== undefined) {
    changed.value = options.label;
  }
  if (options.link !== undefined) {
    changed.link = options.link;
  }
  return withValidLink(changed, options);
}

/** A link tab must carry its URL, and no other type may: the Admin only writes `link` on link tabs. */
function withValidLink(tab: DashboardTab, options: IOptions): DashboardTab {
  if (tab.type === "link") {
    if (!tab.link) {
      failWith(`Tab "${tab.key}" is a link tab and needs --link <url>.`, "missing_link", options.json);
    }
    return tab;
  }
  if (options.link !== undefined) {
    failWith("--link applies only to a link tab; add --type link.", "invalid_flag", options.json);
  }
  const { link: _dropped, ...rest } = tab;
  return rest as DashboardTab;
}

async function resolveDashboardID(resources: Resources, idArg: string | undefined, options: IOptions): Promise<string> {
  if (idArg) {
    return idArg;
  }
  if (cannotPrompt(options)) {
    failWith("Missing required input: dashboard", "missing_input", options.json);
  }
  return pickDashboardIDFromTagoIO(resources);
}

async function readTabs(resources: Resources, id: string, useJSON?: boolean): Promise<DashboardTab[]> {
  const dashboard = await resources.dashboards.info(id).catch((error: unknown) => {
    failWith(`Dashboard with id ${id} not found: ${errorText(error)}`, "not_found", useJSON);
  });
  return (dashboard.tabs ?? []) as DashboardTab[];
}

function listTabs(tabs: DashboardTab[], options: IOptions): void {
  const views = tabs.map(viewTab);
  if (options.json) {
    writeJSON(views);
    return;
  }
  infoMSG(`${views.length} tab(s):`);
  for (const view of views) {
    writeStatus(`  ${view.key} = ${view.label} (${view.type}${view.link ? `: ${view.link}` : ""})`);
  }
}

/** The tab list with the one tab replaced, or appended under --create. */
function updatedTabs(tabs: DashboardTab[], key: string, options: IOptions): { tabs: DashboardTab[]; tab: DashboardTab } {
  const index = tabs.findIndex((tab) => tab.key === key);
  if (index === -1 && !options.create) {
    const keys = tabs.map((tab) => tab.key).join(", ") || "none";
    failWith(`Tab "${key}" not found. Tabs: ${keys}. Pass --create to add it.`, "not_found", options.json);
  }
  if (index !== -1 && options.create) {
    failWith(`Tab "${key}" already exists; leave out --create to change it.`, "already_exists", options.json);
  }
  const base: DashboardTab = index === -1 ? { key, value: key, type: "", conditions: [] } : tabs[index];
  const tab = changeTab(base, options);
  const list = index === -1 ? [...tabs, tab] : tabs.map((item, position) => (position === index ? tab : item));
  return { tabs: list, tab };
}

interface SaveTabParams {
  resources: Resources;
  id: string;
  tabs: DashboardTab[];
  key: string;
  options: IOptions;
}

async function saveTab({ resources, id, tabs, key, options }: SaveTabParams): Promise<void> {
  const result = updatedTabs(tabs, key, options);
  await resources.dashboards.edit(id, { tabs: result.tabs } as unknown as Partial<DashboardInfo>).catch((error: unknown) => {
    failWith(`Failed to edit dashboard ${id}: ${errorText(error)}`, "edit_failed", options.json);
  });
  const view = viewTab(result.tab);
  if (options.json) {
    writeJSON({ id, tab: view, updated: true });
    return;
  }
  successMSG(`Tab "${view.key}" saved as ${view.label} (${view.type}) on dashboard ${id}.`);
}

/**
 * Lists a dashboard's tabs, or changes one: its type, label or link. The
 * dashboard PUT replaces `tabs` as a whole, so the save sends every tab back.
 */
async function dashboardTab(idArg: string | undefined, key: string | undefined, options: IOptions): Promise<void> {
  validateFlags(key, options);
  const resources = connectProfile(options);
  const id = await resolveDashboardID(resources, idArg, options);
  const tabs = await readTabs(resources, id, options.json);
  if (key) {
    await saveTab({ resources, id, tabs, key, options });
  } else {
    listTabs(tabs, options);
  }
}

export { dashboardTab };
