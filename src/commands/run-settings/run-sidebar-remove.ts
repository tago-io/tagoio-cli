import { successMSG } from "../../lib/messages.js";
import { type ConfirmOptions, confirmChange, connectProfile, failWith, requireInput, writeJSON } from "./run-settings-lib.js";
import { type SidebarButton, buttonName, loadSidebar, resolveButtonIndex, saveSidebar } from "./sidebar-button.js";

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
  const serialized = JSON.stringify(confirmed);
  const index = fresh.findIndex((button) => JSON.stringify(button) === serialized);
  if (index === -1) {
    failWith(`Sidebar button ${buttonName(confirmed)} changed while the prompt was open. Nothing was removed; run the command again.`, "conflict", useJSON);
  }
  return index;
}

async function runSidebarRemove(reference: string | undefined, options: IOptions): Promise<void> {
  const buttonReference = requireInput(reference, "button", options.json);
  const resources = connectProfile(options);
  const buttons = await loadSidebar(resources, options.json);
  const index = resolveButtonIndex(buttons, buttonReference, options.json);
  if (!(await confirmChange(buildRemoveMessage(buttons[index], index), options))) {
    return;
  }

  // Read again: the API replaces the whole list, so the copy read before the
  // prompt would undo any change made in Admin while the prompt was open.
  const fresh = await loadSidebar(resources, options.json);
  const freshIndex = findConfirmedButton(fresh, buttons[index], options.json);
  const [removed] = fresh.splice(freshIndex, 1);
  await saveSidebar(resources, fresh, options.json);

  if (options.json) {
    writeJSON({ id: removed.id ?? null, text: removed.text, removed: true });
    return;
  }
  successMSG(`Sidebar button ${buttonName(removed)} removed.`);
}

export { buildRemoveMessage, runSidebarRemove };
