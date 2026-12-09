import { infoMSG, writeStatus } from "../../lib/messages.js";
import { connectProfile, writeJSON } from "./run-settings-lib.js";
import { type SidebarButton, loadSidebar, typeLabel } from "./sidebar-button.js";

interface IOptions {
  environment?: string;
  json?: boolean;
}

const MAX_TARGET_WIDTH = 60;
const HEADERS = ["#", "Text", "Action", "Target", "Platform", "Conditions", "New line", "ID"];

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Where the button leads. Legacy buttons carry an `href` instead of a value. */
function describeTarget(button: SidebarButton): string {
  const target = asText(button.value) || asText(button.href);
  if (target.length <= MAX_TARGET_WIDTH) {
    return target;
  }
  return `${target.slice(0, MAX_TARGET_WIDTH - 3)}...`;
}

function toRow(button: SidebarButton, index: number): string[] {
  return [
    String(index + 1),
    // The API stores buttons without text or type, so every cell tolerates a missing field.
    asText(button.text),
    typeof button.type === "string" ? typeLabel(button.type) : "?",
    describeTarget(button),
    asText(button.platform_visibility) || "all",
    String(Array.isArray(button.conditions) ? button.conditions.length : 0),
    button.isInNewLine ? "yes" : "no",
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
  printTable(buttons.map(toRow));
}

export { runSidebarList };
