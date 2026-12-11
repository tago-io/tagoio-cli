import { infoMSG, successMSG } from "../../lib/messages.js";
import { connectProfile, failWith, writeJSON } from "../../lib/command-helpers.js";
import { parseWholeNumber } from "../../lib/parse-whole-number.js";
import { requireInput } from "./run-settings-lib.js";
import { type SidebarButton, buttonName, buttonSummary, loadSidebar, resolveButtonIndex, saveSidebar } from "./sidebar-button.js";

interface IOptions {
  environment?: string;
  to?: string;
  json?: boolean;
}

/** Turns the 1-based --to into an index within the current list. */
function resolveTargetIndex(to: string | undefined, length: number, useJSON?: boolean): number {
  const target = parseWholeNumber(requireInput(to, "--to", useJSON));
  if (Number.isNaN(target) || target < 1 || target > length) {
    failWith(`--to must be a whole number from 1 to ${length}.`, "invalid_position", useJSON);
  }
  return target - 1;
}

async function runSidebarMove(reference: string | undefined, options: IOptions): Promise<void> {
  const buttonReference = requireInput(reference, "button", options.json);
  const resources = connectProfile(options);
  const buttons = await loadSidebar(resources, options.json);
  const from = resolveButtonIndex(buttons, buttonReference, options.json);
  const to = resolveTargetIndex(options.to, buttons.length, options.json);

  const [moved] = buttons.splice(from, 1);
  buttons.splice(to, 0, moved);
  if (from !== to) {
    await saveSidebar(resources, buttons, options.json);
  }
  reportMove({ moved, from, to }, options.json);
}

interface Move {
  moved: SidebarButton;
  from: number;
  to: number;
}

function reportMove({ moved, from, to }: Move, useJSON?: boolean): void {
  if (useJSON) {
    writeJSON({ ...buttonSummary(moved), from: from + 1, to: to + 1 });
    return;
  }
  if (from === to) {
    infoMSG(`Sidebar button ${buttonName(moved)} is already at position ${to + 1}. No changes made.`);
    return;
  }
  successMSG(`Sidebar button ${buttonName(moved)} moved from position ${from + 1} to ${to + 1}.`);
}

export { runSidebarMove };
