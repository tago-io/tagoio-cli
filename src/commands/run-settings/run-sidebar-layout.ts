import { infoMSG, successMSG } from "../../lib/messages.js";
import { connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { isPlainObject } from "../../lib/is-plain-object.js";
import { readRunSettings, saveRunSettings } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  allowHide?: boolean;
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

const STYLE_NAMES: Record<string, string> = { grid: "Grid", list: "List" };

function describeLayout(layout: SidebarLayout): string {
  // A value the Admin does not write is shown as stored, not passed off as Grid.
  const style = STYLE_NAMES[layout.button_style] ?? JSON.stringify(layout.button_style);
  return `${style} layout; users ${layout.allow_hide ? "can" : "cannot"} hide buttons`;
}

function reportLayout(layout: SidebarLayout, updated: boolean, options: IOptions & { requested: boolean }): void {
  if (options.json) {
    writeJSON({ ...layout, updated });
    return;
  }
  if (updated) {
    successMSG(`Sidebar set to ${describeLayout(layout)}.`);
    return;
  }
  infoMSG(`Sidebar: ${describeLayout(layout)}.${options.requested ? " No changes made." : ""}`);
}

/**
 * Shows or changes the layout. `PUT /run` replaces `theme` as a whole, so the
 * save sends the full theme read just before it, with only sidebar_layout changed.
 */
async function runSidebarLayout(style: string | undefined, options: IOptions): Promise<void> {
  const requestedStyle = resolveStyle(style, options.json);
  const changes = requestedChanges(requestedStyle, options.allowHide);
  const resources = connectProfile(options);
  const settings = await readRunSettings(resources, options.json);
  const theme = (settings.theme ?? {}) as Record<string, unknown>;
  const stored = isPlainObject(theme.sidebar_layout) ? theme.sidebar_layout : {};

  // Compared with what is stored, not with the defaults: a value the user asks
  // for is saved even when the profile never stored one.
  const updated = Object.entries(changes).some(([key, value]) => stored[key] !== value);
  const merged = { ...stored, ...changes };
  if (updated) {
    await saveRunSettings(resources, { theme: { ...theme, sidebar_layout: merged } }, options.json);
  }
  reportLayout(effectiveLayout(merged), updated, { ...options, requested: Object.keys(changes).length > 0 });
}

export { runSidebarLayout };
