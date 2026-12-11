import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import prompts from "prompts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";
import { resetInjectedPrompts } from "../../test-utils/reset-prompts.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
const errorHandlerMock = vi.fn((str: unknown) => {
  throw new Error(String(str));
});
const errorHandlerJSONMock = vi.fn((message: string, code?: string) => {
  throw new Error(`json:${code}:${message}`);
});

let resourcesInstance: ReturnType<typeof makeAccount>;

vi.mock("@tago-io/sdk", () => ({
  Resources: function Resources() {
    return resourcesInstance;
  },
}));
vi.mock("../../lib/config-file.js", () => ({ getEnvironmentConfig: getEnvironmentConfigMock }));
vi.mock("../../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: vi.fn(),
  infoMSG: infoMSGMock,
  writeStatus: vi.fn(),
}));

const CURRENT = [
  { id: "a1", text: "Home", type: "wifi" },
  { id: "b2", text: "Users", type: "external", value: "https://tago.io" },
];

const directory = mkdtempSync(join(tmpdir(), "run-sidebar-import-"));

function writeButtons(content: unknown): string {
  const path = join(directory, `buttons-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

describe("runSidebarImport", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: CURRENT });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "6ae33b8810a1f8000c7eee2c" });
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetInjectedPrompts();
  });

  test("--file is required", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ json: true })).rejects.toThrow(/^json:missing_input:.*--file/);
  });

  test("a missing file fails before any API call", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: join(directory, "nope.json"), yes: true })).rejects.toThrow(/file_not_found/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a root that is not an array is refused", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons({ text: "x" }), yes: true })).rejects.toThrow(/must be a JSON array/);
  });

  test("an invalid button is refused and nothing is saved", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");
    const path = writeButtons([{ text: "Users", type: "url", value: "x" }]);

    await expect(runSidebarImport({ file: path, yes: true })).rejects.toThrow(/invalid_button: #1 "Users"/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("a dashboard that cannot be read is refused and nothing is saved", async () => {
    resourcesInstance.dashboards.info.mockRejectedValue(new Error("Dashboard not found"));
    const { runSidebarImport } = await import("./run-sidebar-import.js");
    const path = writeButtons([{ text: "Sensors", type: "dashboard", value: "6ae33b8810a1f8000c7eee2c" }]);

    await expect(runSidebarImport({ file: path, yes: true })).rejects.toThrow(/Dashboard not found/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("saves only sidebar_buttons, keeping ids and giving new buttons one", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");
    const path = writeButtons([CURRENT[0], { text: "New", type: "iframe", value: "https://tago.io", href: "legacy" }]);

    await runSidebarImport({ file: path, yes: true, json: true });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(Object.keys(patch)).toEqual(["sidebar_buttons"]);
    expect(patch.sidebar_buttons[0]).toEqual(CURRENT[0]);
    expect(patch.sidebar_buttons[1]).toMatchObject({ text: "New", href: "legacy", id: expect.stringMatching(/^[A-Za-z0-9_-]{21}$/) });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ updated: true, buttons: 2, removed: [{ id: "b2", text: "Users" }] });
  });

  test("names the buttons the import removes", async () => {
    prompts.inject([true]);
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([CURRENT[0]]) });

    expect(infoMSGMock).toHaveBeenCalledWith(expect.stringContaining("Users"));
  });

  test("declining the confirmation saves nothing", async () => {
    prompts.inject([false]);
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons(CURRENT) });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("the confirmation states both counts and the file", async () => {
    const { buildImportMessage } = await import("./run-sidebar-import.js");

    expect(buildImportMessage({ before: 6, after: 7, removed: [] }, "sidebar.json")).toBe(
      "Replace the 6 sidebar buttons with the 7 sidebar buttons in sidebar.json?",
    );
    expect(buildImportMessage({ before: 1, after: 1, removed: [] }, "f.json")).toBe("Replace the 1 sidebar button with the 1 sidebar button in f.json?");
  });

  test("a legacy button without an id is never reported as removed", async () => {
    const { summarizeChange } = await import("./run-sidebar-import.js");

    const change = summarizeChange([{ text: "Legacy", type: "" }, CURRENT[1]] as never, [CURRENT[1]] as never);

    expect(change.removed).toEqual([]);
  });

  /** The API stores anything, so a bad button saved earlier must not block editing the others. */
  test("an invalid button already stored as-is does not block the import", async () => {
    const stored = [{ id: "x9", type: "url" }, ...CURRENT];
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: stored });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([...stored, { text: "New", type: "wifi" }]), yes: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  /** jq -S and hand-edited files reorder keys; that alone must not make a stored button "changed". */
  test("an invalid stored button with its keys reordered still counts as unchanged", async () => {
    const stored = [{ id: "x9", type: "url", text: "Old" }, ...CURRENT];
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: stored });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([{ text: "Old", type: "url", id: "x9" }, ...CURRENT, { text: "New", type: "wifi" }]), yes: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  test("a directory passed as --file fails as a CLI error", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: directory, yes: true })).rejects.toThrow(/file_not_found: Not a file/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  /** Giving it an id would make it "changed" on the next import of the same file. */
  test("an unchanged button without an id is saved as stored, with no id added", async () => {
    const legacy = { text: "Legacy", type: "", href: "home" };
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [legacy] });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([legacy, { text: "New", type: "wifi" }]), yes: true });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.sidebar_buttons[0]).toEqual(legacy);
    expect(patch.sidebar_buttons[1].id).toMatch(/^[A-Za-z0-9_-]{21}$/);
  });

  test("a duplicate id already stored does not block the import", async () => {
    const stored = [
      { id: "dup", text: "A", type: "wifi" },
      { id: "dup", text: "B", type: "wifi" },
    ];
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: stored });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([...stored, { text: "New", type: "wifi" }]), yes: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  /** Both copies match a stored button, so only the duplicate check catches them. */
  test("an unchanged button pasted twice is refused", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([...CURRENT, CURRENT[0]]), yes: true })).rejects.toThrow(/a1 is used by more than one/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--json without -y refuses to prompt", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons(CURRENT), json: true })).rejects.toThrow(/^json:confirmation_required/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("a new button reusing an id that is already duplicated is refused", async () => {
    const stored = [
      { id: "dup", text: "A", type: "wifi" },
      { id: "dup", text: "B", type: "wifi" },
    ];
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: stored });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([...stored, { id: "dup", text: "C", type: "wifi" }]), yes: true })).rejects.toThrow(
      /dup is used by more than one/,
    );
  });

  test("a new button reusing a stored id is refused", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([...CURRENT, { id: "a1", text: "Copy", type: "wifi" }]), yes: true })).rejects.toThrow(
      /a1 is used by more than one/,
    );
  });

  test("the dashboard error names the changed button, not an unchanged one on the same dashboard", async () => {
    const old = { id: "d1", text: "Old", type: "dashboard", value: "6ae33b8810a1f8000c7eee2c" };
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [old] });
    resourcesInstance.dashboards.info.mockRejectedValue(new Error("Dashboard not found"));
    const { runSidebarImport } = await import("./run-sidebar-import.js");
    const path = writeButtons([old, { text: "New", type: "dashboard", value: old.value }]);

    await expect(runSidebarImport({ file: path, yes: true })).rejects.toThrow(/#2 "New": dashboard/);
  });

  test("the same invalid button, once changed, is refused", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [{ id: "x9", type: "url" }] });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([{ id: "x9", type: "url", text: "now with text" }]), yes: true })).rejects.toThrow(
      /invalid_button: #1 "now with text": type "url"/,
    );
  });

  test("an unchanged dashboard button is not read again", async () => {
    const dashboardButton = { id: "d1", text: "Old", type: "dashboard", value: "6ae33b8810a1f8000c7eee2c" };
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [dashboardButton] });
    resourcesInstance.dashboards.info.mockRejectedValue(new Error("Dashboard not found"));
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([dashboardButton, { text: "New", type: "wifi" }]), yes: true });

    expect(resourcesInstance.dashboards.info).not.toHaveBeenCalled();
    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  test("--silent imports without prompting", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([...CURRENT].reverse()), silent: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  test("a failed save becomes edit_failed", async () => {
    resourcesInstance.run.edit.mockRejectedValue(new Error("boom"));
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([...CURRENT].reverse()), yes: true, json: true })).rejects.toThrow(/^json:edit_failed:.*boom/);
  });

  test("a file identical to the stored sidebar neither prompts nor saves", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons(CURRENT), json: true, yes: true });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
    expect(stdoutSpy).toHaveBeenCalledWith(`${JSON.stringify({ updated: false, buttons: 2, removed: [] })}\n`);
  });

  test("an unchanged file does not prompt: a yes waiting in the prompt is never used", async () => {
    prompts.inject([true]);
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons(CURRENT) });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--json without -y fails even for an unchanged file, before any API request", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons(CURRENT), json: true })).rejects.toThrow(/^json:confirmation_required/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("--json without -y fails before any API request", async () => {
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await expect(runSidebarImport({ file: writeButtons([]), json: true })).rejects.toThrow(/^json:confirmation_required/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  /** The API stores anything in the list; a null entry must not crash the import. */
  test("a null entry stored in the sidebar is kept and does not crash", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [null, ...CURRENT] });
    const { runSidebarImport } = await import("./run-sidebar-import.js");

    await runSidebarImport({ file: writeButtons([null, ...CURRENT, { text: "New", type: "wifi" }]), yes: true });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.sidebar_buttons[0]).toBeNull();
    expect(patch.sidebar_buttons).toHaveLength(4);
  });
});
