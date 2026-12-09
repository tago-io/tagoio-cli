import type { Resources } from "@tago-io/sdk";

import { type JSONFlagSource, readJSONFlagSource } from "../../lib/json-flag-source.js";
import { infoMSG, successMSG } from "../../lib/messages.js";
import { parseJSONFlag } from "../../lib/parse-json-flag.js";
import { confirmChange, connectProfile, requireInput, writeJSON } from "./run-settings-lib.js";
import {
  type SidebarButton,
  assertDashboardsExist,
  assignMissingIds,
  buttonName,
  describeStored,
  loadSidebar,
  saveSidebar,
  validateSidebarButtons,
} from "./sidebar-button.js";

interface IOptions {
  environment?: string;
  file?: string;
  yes?: boolean;
  silent?: boolean;
  json?: boolean;
}

interface SidebarChange {
  before: number;
  after: number;
  /**
   * Current buttons whose id is not in the file. A legacy button with no id
   * cannot be matched, so it is never listed here.
   */
  removed: SidebarButton[];
}

/** Reads and parses the file before anything touches the profile. */
function readButtonsFile(path: string, options: IOptions): unknown[] {
  // Always defined: readJSONFlagSource returns undefined only when no file is given.
  const source = readJSONFlagSource(undefined, path, "--file", options) as JSONFlagSource;
  return parseJSONFlag<unknown[]>(source.raw, source.label, "array", options);
}

interface ImportContext {
  resources: Resources;
  current: SidebarButton[];
  options: IOptions;
}

/** Validates and dashboard-checks only the buttons the file adds or changes. */
async function checkIncoming(items: unknown[], context: ImportContext): Promise<SidebarButton[]> {
  const { resources, current, options } = context;
  const stored = describeStored(current);
  const buttons = validateSidebarButtons(items, options.json, stored);
  await assertDashboardsExist(resources, buttons, { useJSON: options.json, stored });
  return assignMissingIds(buttons, stored);
}

function summarizeChange(current: SidebarButton[], incoming: SidebarButton[]): SidebarChange {
  const incomingIds = new Set(incoming.map((button) => button.id));
  const removed = current.filter((button) => button.id && !incomingIds.has(button.id));
  return { before: current.length, after: incoming.length, removed };
}

function countButtons(count: number): string {
  return `${count} sidebar ${count === 1 ? "button" : "buttons"}`;
}

/** Exported so the wording is testable: a spy on `prompts.prompt` never sees a direct `prompts(...)` call. */
function buildImportMessage(change: SidebarChange, path: string): string {
  return `Replace the ${countButtons(change.before)} with the ${countButtons(change.after)} in ${path}?`;
}

/** Names the buttons the import drops, then asks. */
async function confirmImport(change: SidebarChange, path: string, options: IOptions): Promise<boolean> {
  if (change.removed.length > 0 && !options.json) {
    infoMSG(`Buttons not in the file, which the import removes: ${change.removed.map(buttonName).join(", ")}`);
  }
  const message = buildImportMessage(change, path);
  return confirmChange(message, options);
}

function reportImport(change: SidebarChange, useJSON?: boolean): void {
  if (useJSON) {
    const removed = change.removed.map((button) => ({ id: button.id, text: button.text }));
    writeJSON({ updated: true, buttons: change.after, removed });
    return;
  }
  successMSG(`Sidebar updated: ${countButtons(change.after)}.`);
}

/**
 * The import replaces the whole list by design, so it does not re-read after
 * the prompt: the file, not the stored list, is what gets saved.
 */
async function runSidebarImport(options: IOptions): Promise<void> {
  const path = requireInput(options.file, "--file", options.json);
  const items = readButtonsFile(path, options);
  const resources = connectProfile(options);
  const current = await loadSidebar(resources, options.json);
  const incoming = await checkIncoming(items, { resources, current, options });

  const change = summarizeChange(current, incoming);
  if (!(await confirmImport(change, path, options))) {
    return;
  }
  await saveSidebar(resources, incoming, options.json);
  reportImport(change, options.json);
}

export { buildImportMessage, runSidebarImport, summarizeChange };
