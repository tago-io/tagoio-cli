import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { Resources } from "@tago-io/sdk";

import { errorText, failWith } from "../../lib/command-helpers.js";
import { isPlainObject } from "../../lib/is-plain-object.js";
import { parseWholeNumber } from "../../lib/parse-whole-number.js";
import { readRunSettings, saveRunSettings } from "./run-settings-lib.js";

/**
 * The `type` values the Admin writes, read back from a profile with one button
 * of each action. The API stores any string, so this list is the only check.
 * The empty string is a disabled button.
 */
const SIDEBAR_BUTTON_TYPES = ["", "dashboard", "iframe", "html", "external", "wifi"] as const;
const SIDEBAR_PLATFORMS = ["all", "desktop", "mobile"] as const;
/**
 * The part of a Grid row a button takes, read from TagoRUN's own code: a row
 * holds 6 units, and these take 2, 3, 4 and 6. TagoRUN ignores any other value.
 */
const SIDEBAR_WIDTHS = ["third", "half", "two_thirds", "full"] as const;

type SidebarButtonType = (typeof SIDEBAR_BUTTON_TYPES)[number];
type SidebarPlatform = (typeof SIDEBAR_PLATFORMS)[number];

interface SidebarCondition {
  tag_key: string;
  tag_value: string;
}

/**
 * The stored shape, wider than the SDK's `RunInfo["sidebar_buttons"]`. The
 * index signature keeps fields this CLI does not know, such as the legacy
 * `href`, through a read and write.
 */
interface SidebarButton {
  id?: string;
  text: string;
  type: SidebarButtonType;
  value?: string;
  color?: string;
  iconUrl?: string;
  width?: string;
  isInNewLine?: boolean;
  platform_visibility?: SidebarPlatform;
  conditions?: SidebarCondition[];
  iconBackground?: string;
  /** Admin's "Starts hidden": the button sits under the expand arrow until the user pins it. Needs theme.sidebar_layout.allow_hide. */
  starts_hidden?: boolean;
  [field: string]: unknown;
}

/** What the CLI calls the disabled type, since `--type ""` is awkward to type. */
const DISABLED_TYPE_NAME = "disabled";

/** The type's name in the CLI: the stored "" is "disabled". */
function toCliType(type: string): string {
  return type === "" ? DISABLED_TYPE_NAME : type;
}

/** Maps the CLI's `--type` value to the stored one: "disabled" is stored as "". */
function toStoredType(cliType: string): string {
  return cliType === DISABLED_TYPE_NAME ? "" : cliType;
}

/** The --type values in CLI terms. */
const CLI_TYPES: readonly string[] = SIDEBAR_BUTTON_TYPES.map(toCliType);

/** Labels for the list table where the type name alone is unclear. */
const TYPE_LABELS: Partial<Record<SidebarButtonType, string>> = {
  html: "HTML file",
  external: "external link",
  wifi: "Wi-Fi setup",
};

const TYPES_NEEDING_VALUE = new Set<string>(["iframe", "html", "external"]);
const DASHBOARD_ID = /^[0-9a-f]{24}$/i;

function typeProblem(button: Record<string, unknown>): string | undefined {
  if ((SIDEBAR_BUTTON_TYPES as readonly unknown[]).includes(button.type)) {
    return undefined;
  }
  const accepted = SIDEBAR_BUTTON_TYPES.map((type) => type || `"" (${toCliType(type)})`).join(", ");
  return `type ${JSON.stringify(button.type)} is not one of: ${accepted}`;
}

function platformProblem(button: Record<string, unknown>): string | undefined {
  const platform = button.platform_visibility;
  if (platform === undefined || (SIDEBAR_PLATFORMS as readonly unknown[]).includes(platform)) {
    return undefined;
  }
  return `platform_visibility ${JSON.stringify(platform)} is not one of: ${SIDEBAR_PLATFORMS.join(", ")}`;
}

function valueProblem(button: Record<string, unknown>): string | undefined {
  const value = button.value;
  if (button.type === "dashboard" && !(typeof value === "string" && DASHBOARD_ID.test(value))) {
    return "a dashboard button needs value set to a 24-character dashboard ID";
  }
  if (TYPES_NEEDING_VALUE.has(button.type as string) && !(typeof value === "string" && value.trim())) {
    return `a ${button.type} button needs value set to its URL`;
  }
  if (value !== undefined && typeof value !== "string") {
    return "value must be a string";
  }
  return undefined;
}

function isCondition(item: unknown): boolean {
  return isPlainObject(item) && typeof item.tag_key === "string" && item.tag_key !== "" && typeof item.tag_value === "string";
}

function conditionsProblem(button: Record<string, unknown>): string | undefined {
  const conditions = button.conditions;
  if (conditions === undefined || (Array.isArray(conditions) && conditions.every(isCondition))) {
    return undefined;
  }
  return 'conditions must be an array of { "tag_key": "...", "tag_value": "..." }';
}

function widthProblem(button: Record<string, unknown>): string | undefined {
  const width = button.width;
  // The API may store null for a button without a width.
  if (width === undefined || width === null || (SIDEBAR_WIDTHS as readonly unknown[]).includes(width)) {
    return undefined;
  }
  return `width ${JSON.stringify(width)} is not one of: ${SIDEBAR_WIDTHS.join(", ")}`;
}

function startsHiddenProblem(button: Record<string, unknown>): string | undefined {
  const startsHidden = button.starts_hidden;
  return startsHidden === undefined || typeof startsHidden === "boolean" ? undefined : "starts_hidden must be true or false";
}

/** Returns what is wrong with one button, or undefined when it is valid. */
function findButtonProblem(item: unknown): string | undefined {
  if (!isPlainObject(item)) {
    return "must be a JSON object";
  }
  if (typeof item.text !== "string") {
    return "text must be a string";
  }
  if (item.id !== undefined && !(typeof item.id === "string" && item.id)) {
    return "id must be a non-empty string; leave it out to get a new one";
  }
  return typeProblem(item) ?? platformProblem(item) ?? valueProblem(item) ?? conditionsProblem(item) ?? widthProblem(item) ?? startsHiddenProblem(item);
}

/** The button's text for messages. Stored buttons may have none, since the API does not require it. */
function buttonName(button: unknown): string {
  return isPlainObject(button) && typeof button.text === "string" ? JSON.stringify(button.text) : "(no text)";
}

function describeButton(item: unknown, index: number): string {
  return `#${index + 1} ${buttonName(item)}`;
}

/**
 * The sidebar as stored now, which an import compares its file against. Bad
 * data the API accepted earlier is left alone, so it does not block editing
 * the other buttons.
 */
interface StoredSidebar {
  /** The stored list itself. */
  buttons: unknown[];
  /** True for a button the file carries exactly as it is stored. */
  isUnchanged: (item: unknown) => boolean;
  /** How many stored buttons carry each id. */
  idCounts: Map<string, number>;
}

const NOTHING_STORED: StoredSidebar = { buttons: [], isUnchanged: () => false, idCounts: new Map() };

/** The button's id, or undefined. The API may store entries that are not objects, such as null. */
function idOf(button: unknown): string | undefined {
  return isPlainObject(button) && typeof button.id === "string" && button.id ? button.id : undefined;
}

/** The id and text a --json result reports for a button, null when missing. */
function buttonSummary(button: unknown): { id: string | null; text: unknown } {
  return { id: idOf(button) ?? null, text: isPlainObject(button) ? (button.text ?? null) : null };
}

function countIds(buttons: SidebarButton[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const button of buttons) {
    const id = idOf(button);
    if (id) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * An id the file uses more often than the stored list does. A duplicate that
 * is already stored passes as long as no new button adds to it.
 */
function findNewDuplicateId(buttons: SidebarButton[], stored: StoredSidebar): string | undefined {
  for (const [id, count] of countIds(buttons)) {
    if (count > 1 && count > (stored.idCounts.get(id) ?? 0)) {
      return id;
    }
  }
  return undefined;
}

/** Same fields and values, whatever the key order: a tool that sorts keys does not turn a button into a changed one. */
function isSameButton(item: unknown, button: SidebarButton): boolean {
  return isDeepStrictEqual(item, button);
}

function describeStored(current: SidebarButton[]): StoredSidebar {
  return {
    buttons: current,
    isUnchanged: (item) => current.some((button) => isSameButton(item, button)),
    idCounts: countIds(current),
  };
}

/**
 * Positions in the file that hold an entry exactly as stored, counted no more
 * often than it is stored: a second copy of a stored entry is a new one.
 */
function unchangedPositions(items: unknown[], stored: unknown[]): Set<number> {
  const unused = [...stored];
  const positions = new Set<number>();
  for (const [index, item] of items.entries()) {
    const match = unused.findIndex((button) => isDeepStrictEqual(item, button));
    if (match !== -1) {
      unused.splice(match, 1);
      positions.add(index);
    }
  }
  return positions;
}

/**
 * Checks the buttons and fails on the first problem, naming its position and
 * text. Buttons stored exactly as they are, and ids that were already
 * duplicated, are skipped.
 */
function validateSidebarButtons(items: unknown[], useJSON?: boolean, stored: StoredSidebar = NOTHING_STORED): SidebarButton[] {
  const unchanged = unchangedPositions(items, stored.buttons);
  for (const [index, item] of items.entries()) {
    if (unchanged.has(index)) {
      continue;
    }
    const problem = findButtonProblem(item);
    if (problem) {
      failWith(`${describeButton(item, index)}: ${problem}.`, "invalid_button", useJSON);
    }
  }
  const buttons = items as SidebarButton[];
  const duplicate = findNewDuplicateId(buttons, stored);
  if (duplicate) {
    failWith(`The id ${duplicate} is used by more than one button. Remove it from one of them to get a new id.`, "invalid_button", useJSON);
  }
  return buttons;
}

/** A 21-character URL-safe id, the same shape the Admin gives its buttons. */
function generateButtonId(): string {
  return randomBytes(16).toString("base64url").slice(0, 21);
}

/** Gives an id to new or changed buttons without one. Unchanged buttons stay exactly as stored. */
function assignMissingIds(buttons: SidebarButton[], stored: StoredSidebar = NOTHING_STORED): SidebarButton[] {
  return buttons.map((button) => (idOf(button) || stored.isUnchanged(button) ? button : { ...button, id: generateButtonId() }));
}

function typeLabel(type: string): string {
  return TYPE_LABELS[type as SidebarButtonType] ?? toCliType(type);
}

/**
 * The API stores a dashboard button whatever its value, and the portal then
 * shows a button that opens nothing. One read per distinct dashboard catches
 * that before the save. Unchanged buttons are skipped, like in validation, so a
 * dashboard deleted earlier does not block editing the other buttons.
 */
interface DashboardCheckOptions {
  useJSON?: boolean;
  stored?: StoredSidebar;
}

async function assertDashboardsExist(resources: Resources, buttons: SidebarButton[], options: DashboardCheckOptions = {}): Promise<void> {
  const { useJSON, stored = NOTHING_STORED } = options;
  const isUnchanged = stored.isUnchanged;
  const toCheck = buttons.filter((button) => isPlainObject(button) && button.type === "dashboard" && !isUnchanged(button));
  const dashboardIDs = new Set(toCheck.map((button) => button.value as string));
  for (const dashboardID of dashboardIDs) {
    const failure = await resources.dashboards.info(dashboardID).then(
      () => undefined,
      (error: unknown) => errorText(error),
    );
    if (failure !== undefined) {
      const index = buttons.findIndex((button) => toCheck.includes(button) && button.value === dashboardID);
      failWith(`${describeButton(buttons[index], index)}: dashboard ${dashboardID} could not be read: ${failure}`, "invalid_button", useJSON);
    }
  }
}

/**
 * Finds a button by id, or by its 1-based position in `run-sidebar-list`.
 * The id is tried first, so an id made only of digits still resolves.
 */
function resolveButtonIndex(buttons: SidebarButton[], reference: string, useJSON?: boolean): number {
  const byId = buttons.findIndex((button) => idOf(button) === reference);
  if (byId !== -1) {
    return byId;
  }
  const position = parseWholeNumber(reference);
  if (position >= 1 && position <= buttons.length) {
    return position - 1;
  }
  return failWith(`No sidebar button matches "${reference}". Pass its id or a position from 1 to ${buttons.length}.`, "not_found", useJSON);
}

async function loadSidebar(resources: Resources, useJSON?: boolean): Promise<SidebarButton[]> {
  const settings = await readRunSettings(resources, useJSON);
  return (settings.sidebar_buttons ?? []) as SidebarButton[];
}

async function saveSidebar(resources: Resources, buttons: SidebarButton[], useJSON?: boolean): Promise<void> {
  await saveRunSettings(resources, { sidebar_buttons: buttons }, useJSON);
}

export {
  CLI_TYPES,
  SIDEBAR_PLATFORMS,
  SIDEBAR_WIDTHS,
  assertDashboardsExist,
  assignMissingIds,
  buttonName,
  buttonSummary,
  describeStored,
  findButtonProblem,
  generateButtonId,
  idOf,
  isSameButton,
  loadSidebar,
  resolveButtonIndex,
  saveSidebar,
  toStoredType,
  typeLabel,
  validateSidebarButtons,
};
export type { SidebarButton, SidebarCondition };
