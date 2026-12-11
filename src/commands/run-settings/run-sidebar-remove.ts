import type { Resources } from "@tago-io/sdk";

import { successMSG } from "../../lib/messages.js";
import { type ConfirmOptions, assertCanConfirm, confirmChange, connectProfile, failWith, willPrompt, writeJSON } from "../../lib/command-helpers.js";
import { requireInput } from "./run-settings-lib.js";
import { type SidebarButton, buttonName, buttonSummary, isSameButton, loadSidebar, resolveButtonIndex, saveSidebar } from "./sidebar-button.js";

interface IOptions extends ConfirmOptions {
  environment?: string;
  json?: boolean;
}

/** Exported so the wording is testable: a spy on `prompts.prompt` never sees a direct `prompts(...)` call. */
function buildRemoveMessage(button: SidebarButton, index: number): string {
  return `Remove sidebar button #${index + 1} ${buttonName(button)}? TagoRUN users stop seeing it right away.`;
}

/**
 * Finds the exact button the user confirmed in the list read after the prompt.
 * Never falls back to a position: if the list moved meanwhile, a position would
 * point at another button.
 */
function findConfirmedButton(fresh: SidebarButton[], confirmed: SidebarButton, useJSON?: boolean): number {
  const index = fresh.findIndex((button) => isSameButton(confirmed, button));
  if (index === -1) {
    failWith(`Sidebar button ${buttonName(confirmed)} changed while the prompt was open. Nothing was removed; run the command again.`, "conflict", useJSON);
  }
  return index;
}

interface ConfirmedRemoval {
  resources: Resources;
  buttons: SidebarButton[];
  index: number;
}

/**
 * The list to remove from. After a prompt it is read again: the API replaces
 * the whole list, so the copy read before the prompt would undo any change
 * made in Admin while the prompt was open. With -y there was no wait.
 */
async function listAfterConfirm(removal: ConfirmedRemoval, options: IOptions): Promise<{ list: SidebarButton[]; index: number }> {
  if (!willPrompt(options)) {
    return { list: removal.buttons, index: removal.index };
  }
  const fresh = await loadSidebar(removal.resources, options.json);
  return { list: fresh, index: findConfirmedButton(fresh, removal.buttons[removal.index], options.json) };
}

async function runSidebarRemove(reference: string | undefined, options: IOptions): Promise<void> {
  const buttonReference = requireInput(reference, "button", options.json);
  assertCanConfirm(options);
  const resources = connectProfile(options);
  const buttons = await loadSidebar(resources, options.json);
  const index = resolveButtonIndex(buttons, buttonReference, options.json);
  if (!(await confirmChange(buildRemoveMessage(buttons[index], index), options))) {
    return;
  }

  const { list, index: confirmedIndex } = await listAfterConfirm({ resources, buttons, index }, options);
  const [removed] = list.splice(confirmedIndex, 1);
  await saveSidebar(resources, list, options.json);

  if (options.json) {
    writeJSON({ ...buttonSummary(removed), removed: true });
    return;
  }
  successMSG(`Sidebar button ${buttonName(removed)} removed.`);
}

export { buildRemoveMessage, runSidebarRemove };
