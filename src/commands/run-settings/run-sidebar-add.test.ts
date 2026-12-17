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

const DASHBOARD_ID = "6ae33b8810a1f8000c7eee2c";
const CURRENT = [
  { id: "a1", text: "Home", type: "wifi" },
  { id: "b2", text: "Users", type: "wifi" },
];

function savedButtons() {
  return resourcesInstance.run.edit.mock.calls[0][0].sidebar_buttons;
}

describe("runSidebarAdd", () => {
  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: structuredClone(CURRENT) });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    resourcesInstance.dashboards.info.mockResolvedValue({ id: DASHBOARD_ID });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("--text and --type are required", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ type: "wifi" })).rejects.toThrow(/missing_input: .*--text/);
    await expect(runSidebarAdd({ text: "Home" })).rejects.toThrow(/missing_input: .*--type/);
  });

  test("appends a button with the Admin's defaults, a new id and full width (the Admin uses third)", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Sensors", type: "dashboard", value: DASHBOARD_ID });

    const buttons = savedButtons();
    expect(buttons).toHaveLength(3);
    expect(buttons[2]).toEqual({
      id: expect.stringMatching(/^[A-Za-z0-9_-]{21}$/),
      text: "Sensors",
      type: "dashboard",
      value: DASHBOARD_ID,
      width: "full",
      isInNewLine: false,
      platform_visibility: "all",
    });
  });

  test("--position 1 puts the button first", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Docs", type: "external", value: "https://docs.tago.io", position: "1" });

    expect(savedButtons().map((button: { text: string }) => button.text)).toEqual(["Docs", "Home", "Users"]);
  });

  test.each(["0", "4", "1.5", "first", "0x2", "2e0", " 2 "])("--position %j is refused", async (position) => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ text: "Wi-Fi", type: "wifi", position })).rejects.toThrow(/invalid_position: .*from 1 to 3/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--type disabled is stored as an empty string", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Soon", type: "disabled" });

    expect(savedButtons()[2].type).toBe("");
  });

  test("an unknown --type or --platform is refused before any API call", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ text: "x", type: "url", value: "https://tago.io" })).rejects.toThrow(
      /invalid_button: --type "url" is not one of: disabled, dashboard/,
    );
    await expect(runSidebarAdd({ text: "x", type: "wifi", platform: "tablet" })).rejects.toThrow(
      /invalid_button: --platform "tablet" is not one of: all, desktop, mobile/,
    );
    await expect(runSidebarAdd({ text: "x", type: "wifi", width: "quarter" })).rejects.toThrow(
      /invalid_button: --width "quarter" is not one of: third, half, two_thirds, full/,
    );
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test.each(["third", "half", "two_thirds", "full"])("--width %s is saved as given", async (width) => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Alerts", type: "wifi", width });

    expect(savedButtons()[2].width).toBe(width);
  });

  test("-k/-v pairs become visibility conditions", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Admin", type: "wifi", tagkey: ["access", "access"], tagvalue: ["admin", "org_admin"] });

    expect(savedButtons()[2].conditions).toEqual([
      { tag_key: "access", tag_value: "admin" },
      { tag_key: "access", tag_value: "org_admin" },
    ]);
  });

  test("-k and -v counts must match", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ text: "A", type: "wifi", tagkey: ["access", "role"], tagvalue: ["admin"] })).rejects.toThrow(/invalid_condition/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("optional flags map to the stored field names", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({
      text: "Map",
      type: "iframe",
      value: "https://tago.io",
      color: "#A6A6A6",
      icon: "https://svg/x.svg",
      platform: "mobile",
    });

    expect(savedButtons()[2]).toMatchObject({ color: "#A6A6A6", iconUrl: "https://svg/x.svg", platform_visibility: "mobile" });
  });

  /** Admin v2026.12.08 stores a set icon as <host>/<name>.svg, the tile color as iconBackground, and starts_hidden. */
  test("--icon takes an icon-set name, and --background and --starts-hidden map to the Admin fields", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Setup", type: "wifi", icon: "adn", color: "grey", background: "#B58282", startsHidden: true });

    expect(savedButtons()[2]).toMatchObject({
      iconUrl: "https://svg.internal.tago.io/adn.svg",
      color: "grey",
      iconBackground: "#B58282",
      starts_hidden: true,
    });
  });

  test("without --starts-hidden the field stays absent, as the Admin leaves it", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");
    await runSidebarAdd({ text: "Setup", type: "wifi" });

    expect(savedButtons()[2]).not.toHaveProperty("starts_hidden");
    expect(savedButtons()[2]).not.toHaveProperty("iconBackground");
  });

  test("an --icon that is neither a name nor an https URL is refused before any API call", async () => {
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ text: "Setup", type: "wifi", icon: "not an icon" })).rejects.toThrow(/invalid_icon/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a dashboard that cannot be read is refused", async () => {
    resourcesInstance.dashboards.info.mockRejectedValue(new Error("Dashboard not found"));
    const { runSidebarAdd } = await import("./run-sidebar-add.js");

    await expect(runSidebarAdd({ text: "Sensors", type: "dashboard", value: DASHBOARD_ID })).rejects.toThrow(/Dashboard not found/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });
});
