import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
const successMSGMock = vi.fn();
const writeStatusMock = vi.fn();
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
  successMSG: successMSGMock,
  infoMSG: infoMSGMock,
  writeStatus: writeStatusMock,
}));

/** Theme keys other commands and the Admin own; the API drops any the save leaves out. */
const OTHER_THEME = {
  enable_legacy_ui: false,
  auth_bg_opacity: "100",
  auth_bg_src: "",
  auth_bg_type: "default",
  sidebar_layout: { button_style: "list" },
  variants: [{ id: "night", name: "Night", enabled: true, preset: "classic" }],
};

describe("runTheme", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    successMSGMock.mockClear();
    writeStatusMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ theme: { ...OTHER_THEME, preset: "default", dark: { primary: "#E4572E" } } });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("without flags shows the palette and saves nothing", async () => {
    const { runTheme } = await import("./run-theme.js");
    await runTheme({ json: true });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      preset: "default",
      default_mode: "system",
      light: {},
      dark: { primary: "#E4572E" },
      updated: false,
    });
  });

  /** Probed: PUT /run replaces theme as a whole, and the Admin writes these exact keys. */
  test("a change sends the whole theme back with only the named keys changed", async () => {
    const { runTheme } = await import("./run-theme.js");
    await runTheme({ preset: "classic", defaultMode: "dark", light: ["primary=#006DC2"], dark: ["sidebar=#0F0F0F"] });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({
      theme: {
        ...OTHER_THEME,
        preset: "classic",
        default_mode: "dark",
        light: { primary: "#006DC2" },
        dark: { primary: "#E4572E", sidebar: "#0F0F0F" },
      },
    });
    expect(successMSGMock).toHaveBeenCalledWith("TagoRUN theme saved: classic palette, opens in dark mode.");
  });

  test("an empty color drops the override, and an emptied mode is removed", async () => {
    const { runTheme } = await import("./run-theme.js");
    await runTheme({ dark: ["primary="] });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.theme).not.toHaveProperty("dark");
    expect(patch.theme.sidebar_layout).toEqual({ button_style: "list" });
  });

  test("a value already in place saves nothing", async () => {
    const { runTheme } = await import("./run-theme.js");
    await runTheme({ preset: "default", dark: ["primary=#E4572E"] });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
    expect(infoMSGMock).toHaveBeenCalledWith("TagoRUN theme: default palette, opens in system mode. No changes made.");
  });

  test.each([
    [{ preset: "dark" }, "invalid_value"],
    [{ defaultMode: "auto" }, "invalid_value"],
    [{ light: ["primary"] }, "invalid_value"],
    [{ light: ["accent=#fff"] }, "invalid_color_key"],
    [{ dark: ["primary=red"] }, "invalid_color"],
    [{ dark: ["primary=#fff"] }, "invalid_color"],
    [{ dark: ["primary=#E4572E80"] }, "invalid_color"],
  ])("%o fails with %s before any request", async (options, code) => {
    const { runTheme } = await import("./run-theme.js");

    await expect(runTheme({ ...options, json: true })).rejects.toThrow(`json:${code}:`);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });
});
