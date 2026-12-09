import { successMSG } from "../../lib/messages.js";
import { type ConfirmOptions, confirmChange, connectProfile, requireInput, writeJSON } from "./run-settings-lib.js";
import { type SidebarButton, buttonName, loadSidebar, resolveButtonIndex, saveSidebar } from "./sidebar-button.js";

interface IOptions extends ConfirmOptions {
  environment?: string;
  json?: boolean;
}

/** Exported so the wording is testable: a spy on `prompts.prompt` never sees a direct `prompts(...)` call. */
function buildRemoveMessage(button: SidebarButton, index: number): string {
  return `Remove sidebar button #${index + 1} ${buttonName(button)}? TagoRUN users stop seeing it right away.`;
}

async function runSidebarRemove(reference: string | undefined, options: IOptions) {
  const buttonReference = requireInput(reference, "button", options.json);
  const resources = connectProfile(options);
  const buttons = await loadSidebar(resources, options.json);
  const index = resolveButtonIndex(buttons, buttonReference, options.json);
  const [removed] = buttons.splice(index, 1);

  if (!(await confirmChange(buildRemoveMessage(removed, index), options))) {
    return;
  }
  await saveSidebar(resources, buttons, options.json);

  if (options.json) {
    writeJSON({ id: removed.id ?? null, text: removed.text, removed: true });
    return;
  }
  successMSG(`Sidebar button ${buttonName(removed)} removed.`);
}

export { buildRemoveMessage, runSidebarRemove };
