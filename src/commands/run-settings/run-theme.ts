import { connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { isPlainObject } from "../../lib/is-plain-object.js";
import { infoMSG, successMSG, writeStatus } from "../../lib/messages.js";
import { readRunSettings, saveRunSettings } from "./run-settings-lib.js";

interface IOptions {
  environment?: string;
  preset?: string;
  defaultMode?: string;
  light?: string[];
  dark?: string[];
  json?: boolean;
}

/** The base palettes the Admin offers, by the value it stores in `theme.preset`. */
const PRESETS: readonly string[] = ["default", "high-contrast", "eye-comfort", "classic"];

/** The mode TagoRUN opens in, `theme.default_mode`. Absent means system. */
const MODES: readonly string[] = ["light", "dark", "system"];

/** The color keys the Admin accepts in `theme.light` and `theme.dark`; it drops any other. */
const COLOR_KEYS: readonly string[] = [
  "background",
  "foreground",
  "primary",
  "primary-foreground",
  "ring",
  "border",
  "sidebar",
  "sidebar-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-hover",
  "sidebar-hover-foreground",
  "success",
  "success-foreground",
  "warning",
  "warning-foreground",
  "info",
  "info-foreground",
  "destructive",
  "destructive-foreground",
  "l-accent",
  "l-accent-fg",
  "l-text",
  "l-surface",
];

/** Six-digit hex, the only form the Admin's TagoRUN color picker saves. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

type Mode = "light" | "dark";

/** A color change: a hex value, or "" to drop the override and fall back to the base palette. */
type ColorChanges = Record<string, string>;

interface AllowedValue {
  flag: string;
  value: string | undefined;
  allowed: readonly string[];
  useJSON?: boolean;
}

function assertOneOf({ flag, value, allowed, useJSON }: AllowedValue): void {
  if (value !== undefined && !allowed.includes(value)) {
    failWith(`${flag} "${value}" is not one of: ${allowed.join(", ")}.`, "invalid_value", useJSON);
  }
}

function parseColor(entry: string, mode: Mode, useJSON?: boolean): [string, string] {
  const separator = entry.indexOf("=");
  const key = separator === -1 ? entry : entry.slice(0, separator);
  const color = separator === -1 ? undefined : entry.slice(separator + 1);
  if (color === undefined) {
    failWith(`--${mode} "${entry}" needs key=color, such as primary=#E4572E.`, "invalid_value", useJSON);
  }
  if (!COLOR_KEYS.includes(key)) {
    failWith(`--${mode} key "${key}" is not one of: ${COLOR_KEYS.join(", ")}.`, "invalid_color_key", useJSON);
  }
  if (color !== "" && !HEX_COLOR.test(color)) {
    failWith(`--${mode} ${key}: "${color}" is not a six-digit hex color such as #E4572E.`, "invalid_color", useJSON);
  }
  return [key, color];
}

function parseColors(entries: string[] | undefined, mode: Mode, useJSON?: boolean): ColorChanges {
  const pairs = (entries ?? []).map((entry) => parseColor(entry, mode, useJSON));
  return Object.fromEntries(pairs);
}

/** The stored overrides with the changes applied; an empty color removes its key. */
function applyColors(stored: unknown, changes: ColorChanges): Record<string, unknown> {
  const colors: Record<string, unknown> = isPlainObject(stored) ? { ...stored } : {};
  for (const [key, color] of Object.entries(changes)) {
    if (color === "") {
      delete colors[key];
    } else {
      colors[key] = color;
    }
  }
  return colors;
}

/** Sets or, for an empty map, removes a mode's overrides: the Admin stores no empty map either. */
function setColors(theme: Record<string, unknown>, mode: Mode, changes: ColorChanges): void {
  if (Object.keys(changes).length === 0) {
    return;
  }
  const colors = applyColors(theme[mode], changes);
  if (Object.keys(colors).length === 0) {
    delete theme[mode];
  } else {
    theme[mode] = colors;
  }
}

function changedTheme(stored: Record<string, unknown>, options: IOptions, colors: Record<Mode, ColorChanges>): Record<string, unknown> {
  const theme = { ...stored };
  if (options.preset !== undefined) {
    theme.preset = options.preset;
  }
  if (options.defaultMode !== undefined) {
    theme.default_mode = options.defaultMode;
  }
  setColors(theme, "light", colors.light);
  setColors(theme, "dark", colors.dark);
  return theme;
}

interface ThemeView {
  preset: string;
  default_mode: string;
  light: Record<string, unknown>;
  dark: Record<string, unknown>;
}

/** The palette in effect: what TagoRUN uses when a key was never saved. */
function themeView(theme: Record<string, unknown>): ThemeView {
  return {
    preset: typeof theme.preset === "string" ? theme.preset : "default",
    default_mode: typeof theme.default_mode === "string" ? theme.default_mode : "system",
    light: isPlainObject(theme.light) ? theme.light : {},
    dark: isPlainObject(theme.dark) ? theme.dark : {},
  };
}

function describeColors(colors: Record<string, unknown>): string {
  const entries = Object.entries(colors).map(([key, color]) => `${key} ${String(color)}`);
  return entries.length ? entries.join(", ") : "base palette";
}

function report(view: ThemeView, updated: boolean, options: IOptions & { requested: boolean }): void {
  if (options.json) {
    writeJSON({ ...view, updated });
    return;
  }
  const summary = `${view.preset} palette, opens in ${view.default_mode} mode.`;
  if (updated) {
    successMSG(`TagoRUN theme saved: ${summary}`);
  } else {
    infoMSG(`TagoRUN theme: ${summary}${options.requested ? " No changes made." : ""}`);
  }
  writeStatus(`  light  ${describeColors(view.light)}`);
  writeStatus(`  dark   ${describeColors(view.dark)}`);
}

/**
 * Shows or changes the TagoRUN palette. `PUT /run` replaces `theme` as a whole,
 * so the save sends the full theme read just before it, with only the named
 * keys changed: the sidebar layout, sign-in background and variants stay.
 */
async function runTheme(options: IOptions): Promise<void> {
  assertOneOf({ flag: "--preset", value: options.preset, allowed: PRESETS, useJSON: options.json });
  assertOneOf({ flag: "--default-mode", value: options.defaultMode, allowed: MODES, useJSON: options.json });
  const colors = { light: parseColors(options.light, "light", options.json), dark: parseColors(options.dark, "dark", options.json) };
  const requested = options.preset !== undefined || options.defaultMode !== undefined || Boolean(options.light?.length || options.dark?.length);

  const resources = connectProfile(options);
  const settings = await readRunSettings(resources, options.json);
  const stored = (settings.theme ?? {}) as Record<string, unknown>;
  const theme = changedTheme(stored, options, colors);
  const updated = JSON.stringify(theme) !== JSON.stringify(stored);
  if (updated) {
    await saveRunSettings(resources, { theme }, options.json);
  }
  const view = themeView(theme);
  report(view, updated, { ...options, requested });
}

export { COLOR_KEYS, runTheme };
