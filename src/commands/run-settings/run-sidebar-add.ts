import { successMSG } from "../../lib/messages.js";
import { buildTagPairs } from "../devices/device-edit.js";
import { connectProfile, failWith, requireInput, writeJSON } from "./run-settings-lib.js";
import {
  type SidebarButton,
  type SidebarCondition,
  assertDashboardsExist,
  findButtonProblem,
  generateButtonId,
  DISABLED_TYPE_NAME,
  SIDEBAR_BUTTON_TYPES,
  SIDEBAR_PLATFORMS,
  loadSidebar,
  parsePosition,
  saveSidebar,
  toStoredType,
} from "./sidebar-button.js";

interface IOptions {
  environment?: string;
  text?: string;
  type?: string;
  value?: string;
  color?: string;
  icon?: string;
  platform?: string;
  newLine?: boolean;
  position?: string;
  tagkey?: string[];
  tagvalue?: string[];
  json?: boolean;
}

/** The --type values in CLI terms: "disabled" stands for the stored "". */
const CLI_TYPES: readonly string[] = SIDEBAR_BUTTON_TYPES.map((type) => type || DISABLED_TYPE_NAME);

/** Checks --platform here, so the error names the flag and not the stored field. */
function resolvePlatform(platform: string | undefined, useJSON?: boolean): string {
  if (platform === undefined) {
    return "all";
  }
  if (!(SIDEBAR_PLATFORMS as readonly string[]).includes(platform)) {
    failWith(`--platform "${platform}" is not one of: ${SIDEBAR_PLATFORMS.join(", ")}.`, "invalid_button", useJSON);
  }
  return platform;
}

/** Checks --type in the terms the user typed it, before mapping it to the stored value. */
function resolveType(cliType: string | undefined, useJSON?: boolean): string {
  const type = requireInput(cliType, "--type", useJSON);
  if (!CLI_TYPES.includes(type)) {
    failWith(`--type "${type}" is not one of: ${CLI_TYPES.join(", ")}.`, "invalid_button", useJSON);
  }
  return toStoredType(type);
}

/** Pairs -k and -v by position. A missing half would save a condition no user matches. */
function toConditions(options: IOptions): SidebarCondition[] {
  const keys = options.tagkey ?? [];
  const values = options.tagvalue ?? [];
  if (keys.length !== values.length) {
    failWith("Each -k/--tagkey needs a matching -v/--tagvalue.", "invalid_condition", options.json);
  }
  return buildTagPairs(keys, values).map(({ key, value }) => ({ tag_key: key, tag_value: value }));
}

/** The flags the user may leave out. Absent flags stay absent, as the Admin leaves them. */
function optionalFields(options: IOptions): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (options.value !== undefined) {
    fields.value = options.value;
  }
  if (options.color) {
    fields.color = options.color;
  }
  if (options.icon) {
    fields.iconUrl = options.icon;
  }
  const conditions = toConditions(options);
  if (conditions.length > 0) {
    fields.conditions = conditions;
  }
  return fields;
}

/** Builds the button with the Admin's defaults for a new one, and checks it. */
function buildButton(options: IOptions): SidebarButton {
  const button = {
    id: generateButtonId(),
    text: requireInput(options.text, "--text", options.json),
    type: resolveType(options.type, options.json),
    width: "third",
    isInNewLine: Boolean(options.newLine),
    platform_visibility: resolvePlatform(options.platform, options.json),
    ...optionalFields(options),
  };
  const problem = findButtonProblem(button);
  if (problem) {
    failWith(`${problem}.`, "invalid_button", options.json);
  }
  return button as SidebarButton;
}

/** Turns the 1-based --position into an index. Leaving it out appends. */
function resolveInsertIndex(position: string | undefined, length: number, useJSON?: boolean): number {
  if (position === undefined) {
    return length;
  }
  const parsed = parsePosition(position);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > length + 1) {
    failWith(`--position must be a whole number from 1 to ${length + 1}.`, "invalid_position", useJSON);
  }
  return parsed - 1;
}

async function runSidebarAdd(options: IOptions): Promise<void> {
  const button = buildButton(options);
  const resources = connectProfile(options);
  await assertDashboardsExist(resources, [button], { useJSON: options.json });

  const buttons = await loadSidebar(resources, options.json);
  const index = resolveInsertIndex(options.position, buttons.length, options.json);
  buttons.splice(index, 0, button);
  await saveSidebar(resources, buttons, options.json);

  if (options.json) {
    writeJSON({ position: index + 1, button });
    return;
  }
  successMSG(`Sidebar button "${button.text}" added at position ${index + 1} [${button.id}].`);
}

export { runSidebarAdd };
