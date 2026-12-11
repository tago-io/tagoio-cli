import prompts from "prompts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";
import { resetInjectedPrompts } from "../../test-utils/reset-prompts.js";

const getEnvironmentConfigMock = vi.fn();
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
  infoMSG: vi.fn(),
  writeStatus: vi.fn(),
}));

const CURRENT = [
  { id: "a1", text: "Home", type: "wifi" },
  { id: "b2", text: "Users", type: "wifi" },
  { text: "Legacy", type: "", href: "home" },
];

describe("runSidebarRemove", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: structuredClone(CURRENT) });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetInjectedPrompts();
  });

  test("the button is required", async () => {
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");

    await expect(runSidebarRemove(undefined, { json: true })).rejects.toThrow(/^json:missing_input:.*button/);
  });

  test("removes by id and keeps the rest untouched, legacy button included", async () => {
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("a1", { yes: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: [CURRENT[1], CURRENT[2]] });
    // No prompt, no wait: one read is enough.
    expect(resourcesInstance.run.info).toHaveBeenCalledTimes(1);
  });

  test("removes by position", async () => {
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("3", { silent: true, json: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: [CURRENT[0], CURRENT[1]] });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: null, text: "Legacy", removed: true });
  });

  test("an unknown button fails with not_found", async () => {
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");

    await expect(runSidebarRemove("9", { yes: true })).rejects.toThrow(/not_found/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("declining the confirmation saves nothing", async () => {
    prompts.inject([false]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("a1", {});

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("accepting the confirmation saves", async () => {
    prompts.inject([true]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("a1", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
  });

  /** A button added in Admin while the prompt was open must survive. */
  test("reads the sidebar again after the confirmation and removes by id", async () => {
    const addedMeanwhile = { id: "z9", text: "Added in Admin", type: "wifi" };
    resourcesInstance.run.info
      .mockResolvedValueOnce({ sidebar_buttons: structuredClone(CURRENT) })
      .mockResolvedValueOnce({ sidebar_buttons: [addedMeanwhile, ...structuredClone(CURRENT)] });
    prompts.inject([true]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("1", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: [addedMeanwhile, CURRENT[1], CURRENT[2]] });
  });

  /** A legacy button has no id; a position read again could point at another button. */
  test("a confirmed button without an id is found by content, not by position", async () => {
    const addedMeanwhile = { id: "z9", text: "Added in Admin", type: "wifi" };
    resourcesInstance.run.info
      .mockResolvedValueOnce({ sidebar_buttons: structuredClone(CURRENT) })
      .mockResolvedValueOnce({ sidebar_buttons: [addedMeanwhile, ...structuredClone(CURRENT)] });
    prompts.inject([true]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("3", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: [addedMeanwhile, CURRENT[0], CURRENT[1]] });
  });

  test("the confirmed button read back with its keys reordered is still removed", async () => {
    const [first, ...rest] = CURRENT;
    const reordered = Object.fromEntries(Object.entries(first).reverse());
    resourcesInstance.run.info
      .mockResolvedValueOnce({ sidebar_buttons: structuredClone(CURRENT) })
      .mockResolvedValueOnce({ sidebar_buttons: [reordered, ...rest] });
    prompts.inject([true]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("a1", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: rest });
  });

  test("a button changed while the prompt was open is not removed", async () => {
    resourcesInstance.run.info
      .mockResolvedValueOnce({ sidebar_buttons: structuredClone(CURRENT) })
      .mockResolvedValueOnce({ sidebar_buttons: [{ ...CURRENT[0], text: "Renamed" }, CURRENT[1], CURRENT[2]] });
    prompts.inject([true]);
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");

    await expect(runSidebarRemove("a1", {})).rejects.toThrow(/conflict: .*changed while the prompt was open/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--json without -y refuses to prompt", async () => {
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");

    await expect(runSidebarRemove("a1", { json: true })).rejects.toThrow(/^json:confirmation_required/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a null entry removed by position reports null id and text", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [null, ...CURRENT] });
    const { runSidebarRemove } = await import("./run-sidebar-remove.js");
    await runSidebarRemove("1", { yes: true, json: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ sidebar_buttons: CURRENT });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: null, text: null, removed: true });
  });

  test("the confirmation names the position and text", async () => {
    const { buildRemoveMessage } = await import("./run-sidebar-remove.js");

    expect(buildRemoveMessage(CURRENT[1] as never, 1)).toMatch(/#2 "Users"/);
  });
});
