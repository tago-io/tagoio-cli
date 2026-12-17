import { infoMSG, writeStatus } from "../../lib/messages.js";
import { ICON_HOST } from "../dashboard/dashboard-payload.js";
import { connectProfile, writeJSON } from "../../lib/command-helpers.js";
import { isPlainObject } from "../../lib/is-plain-object.js";
import { SIDEBAR_WIDTHS, type SidebarButton, loadSidebar, typeLabel } from "./sidebar-button.js";

interface IOptions {
  environment?: string;
  json?: boolean;
}

const MAX_TARGET_WIDTH = 60;
const HEADERS = ["#", "Text", "Action", "Target", "Icon", "Platform", "Conditions", "Width", "New line", "Hidden", "ID"];

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Where the button leads. Legacy buttons carry an `href` instead of a value. */
function describeTarget(button: Record<string, unknown>): string {
  const target = asText(button.value) || asText(button.href);
  if (target.length <= MAX_TARGET_WIDTH) {
    return target;
  }
  return `${target.slice(0, MAX_TARGET_WIDTH - 3)}...`;
}

/** The icon's name for an icon from the Admin's sets (`<ICON_HOST>/<name>.svg`), "custom" for any other URL. */
function describeIcon(button: Record<string, unknown>): string {
  const url = asText(button.iconUrl);
  if (!url) {
    return "";
  }
  const setIcon = url.match(/^(.+)\/([^/]+)\.svg$/);
  return setIcon && setIcon[1] === ICON_HOST ? setIcon[2] : "custom";
}

function hasWidth(entry: unknown): boolean {
  return isPlainObject(entry) && (SIDEBAR_WIDTHS as readonly unknown[]).includes(entry.width);
}

/**
 * Width and New line as TagoRUN lays them out. Once any button has a width,
 * a button without one is drawn as a third and isInNewLine is ignored.
 */
function layoutCells(button: Record<string, unknown>, usesWidths: boolean): string[] {
  if (!usesWidths) {
    return ["", button.isInNewLine ? "yes" : "no"];
  }
  return [hasWidth(button) ? String(button.width) : "third", "-"];
}

function toRow(entry: SidebarButton, index: number, usesWidths: boolean): string[] {
  // The API stores anything in the list, even null; such an entry shows as an empty row.
  const button: Record<string, unknown> = isPlainObject(entry) ? entry : {};
  return [
    String(index + 1),
    // The API stores buttons without text or type, so every cell tolerates a missing field.
    asText(button.text),
    typeof button.type === "string" ? typeLabel(button.type) : "?",
    describeTarget(button),
    describeIcon(button),
    asText(button.platform_visibility) || "all",
    String(Array.isArray(button.conditions) ? button.conditions.length : 0),
    ...layoutCells(button, usesWidths),
    button.starts_hidden === true ? "yes" : "no",
    asText(button.id),
  ];
}

/** Prints an aligned table on stderr. stdout is kept for --json. */
function printTable(rows: string[][]) {
  const widths = HEADERS.map((header, column) => Math.max(header.length, ...rows.map((row) => row[column].length)));
  const format = (cells: string[]) =>
    cells
      .map((cell, column) => cell.padEnd(widths[column]))
      .join("  ")
      .trimEnd();
  writeStatus(format(HEADERS));
  for (const row of rows) {
    writeStatus(format(row));
  }
}

async function runSidebarList(options: IOptions): Promise<void> {
  const resources = connectProfile(options);
  const buttons = await loadSidebar(resources, options.json);

  if (options.json) {
    // As stored, so the output can be edited and sent back with run-sidebar-import.
    writeJSON(buttons);
    return;
  }

  if (buttons.length === 0) {
    infoMSG("The sidebar has no buttons.");
    return;
  }

  infoMSG(`Sidebar buttons: ${buttons.length}`);
  const usesWidths = buttons.some(hasWidth);
  printTable(buttons.map((button, index) => toRow(button, index, usesWidths)));
}

export { runSidebarList };
