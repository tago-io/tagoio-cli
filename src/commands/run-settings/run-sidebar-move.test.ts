import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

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
  { id: "a1", text: "One", type: "wifi" },
  { id: "b2", text: "Two", type: "wifi" },
  { id: "c3", text: "Three", type: "wifi" },
];

function savedTexts() {
  return resourcesInstance.run.edit.mock.calls[0][0].sidebar_buttons.map((button: { text: string }) => button.text);
}

describe("runSidebarMove", () => {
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
  });

  test("moves the last button to the top", async () => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");
    await runSidebarMove("3", { to: "1" });

    expect(savedTexts()).toEqual(["Three", "One", "Two"]);
  });

  test("moves by id down the list", async () => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");
    await runSidebarMove("a1", { to: "3", json: true });

    expect(savedTexts()).toEqual(["Two", "Three", "One"]);
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "a1", text: "One", from: 1, to: 3 });
  });

  test("the same position saves nothing", async () => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");
    await runSidebarMove("2", { to: "2" });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--to is required", async () => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");

    await expect(runSidebarMove("1", {})).rejects.toThrow(/missing_input: .*--to/);
  });

  test.each(["0", "4", "x", "0x2", "2e0", " 2 "])("--to %j is refused", async (to) => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");

    await expect(runSidebarMove("1", { to })).rejects.toThrow(/invalid_position: .*from 1 to 3/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("an unknown button fails with not_found", async () => {
    const { runSidebarMove } = await import("./run-sidebar-move.js");

    await expect(runSidebarMove("zzz", { to: "1", json: true })).rejects.toThrow(/^json:not_found:/);
  });
});
