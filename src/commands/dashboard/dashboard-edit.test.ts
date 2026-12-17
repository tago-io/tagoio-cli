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

vi.mock("../../lib/config-file.js", () => ({
  getEnvironmentConfig: getEnvironmentConfigMock,
}));

vi.mock("../../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: vi.fn(),
  infoMSG: vi.fn(),
}));

vi.mock("../../prompt/pick-dashboard-id-from-tagoio.js", () => ({
  pickDashboardIDFromTagoIO: vi.fn(),
}));

describe("dashboardEdit", () => {
  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    resourcesInstance.dashboards.edit.mockResolvedValue("Successfully Updated");
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", tags: [{ key: "team", value: "ops" }] });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("sends only the fields asked for, without reading the dashboard", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { label: "Fleet", tab: ["main=Main"], hidden: true });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { label: "Fleet", tabs: [{ key: "main", value: "Main" }], visible: false });
    expect(resourcesInstance.dashboards.info).not.toHaveBeenCalled();
  });

  test("--merge-tags reads the stored tags and keeps the ones not named", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { tagkey: ["env"], tagvalue: ["prod"], mergeTags: true });

    expect(resourcesInstance.dashboards.edit.mock.calls[0][1].tags).toEqual([
      { key: "team", value: "ops" },
      { key: "env", value: "prod" },
    ]);
  });

  test("--append-tags adds a second value to a key that already has one", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { appendTags: true, tagkey: ["team"], tagvalue: ["dev"] });

    expect(resourcesInstance.dashboards.edit.mock.calls[0][1].tags).toEqual([
      { key: "team", value: "ops" },
      { key: "team", value: "dev" },
    ]);
  });

  test("--merge-tags with --append-tags fails before any call", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await expect(dashboardEdit("d1", { mergeTags: true, appendTags: true, tagkey: ["x"], tagvalue: ["1"], json: true })).rejects.toThrow(/conflicting_flags/);

    expect(resourcesInstance.dashboards.info).not.toHaveBeenCalled();
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  /** Probed: the PUT replaces theme as a whole, so the other theme keys must go back too. */
  test("--header-autohide sends the stored theme back with only header_autohide changed", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", theme: { header_autohide: false, tabs_bar: "custom" } });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { headerAutohide: true });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { theme: { header_autohide: true, tabs_bar: "custom" } });
  });

  test("--no-header-autohide on a dashboard without a theme sends only that key", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", theme: null });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { headerAutohide: false });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { theme: { header_autohide: false } });
  });

  test("--background sets the color and keeps the stored background keys", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", background: { type: "color", size: "contain", color: "#000000" } });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { background: "#f5f7f8" });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", {
      background: { type: "color", size: "contain", attachment: "fixed", repeat: "no-repeat", color: "#F5F7F8" },
    });
  });

  test("--background default sends the background without a color, as the Admin's reset does", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", background: { type: "color", size: "cover", color: "#F5F7F8" } });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { background: "default" });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", {
      background: { type: "color", size: "cover", attachment: "fixed", repeat: "no-repeat" },
    });
  });

  test.each(["#F5F7F880", "#FFF", "transparent", "red"])("--background %s fails before any request", async (background) => {
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { background, json: true })).rejects.toThrow("invalid_background");
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("--icon-color alone keeps the stored icon", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", icon: { url: "https://svg.internal.tago.io/wifi.svg", color: "#000" } });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { iconColor: "#8a3120" });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { icon: { url: "https://svg.internal.tago.io/wifi.svg", color: "#8a3120" } });
  });

  test("--icon-color on a dashboard without an icon fails before the edit", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", icon: null });
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { iconColor: "#8a3120" })).rejects.toThrow(/missing_icon/);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("no flag fails with no_changes before any call", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", {})).rejects.toThrow(/no_changes/);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("--visible and --hidden together fail", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { visible: true, hidden: true })).rejects.toThrow(/conflicting_flags/);
  });

  /** Probed: the API stores slots on a Normal dashboard and keeps its type, so the CLI refuses. */
  test("Blueprint slots on a Normal dashboard fail before the edit", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", type: "dashboard" });
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { blueprintDevices: "[]" })).rejects.toThrow(/not_blueprint/);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("Blueprint slots on a Blueprint dashboard are sent", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", type: "blueprint" });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { blueprintDevices: '[{"id":"s1","name":"customer"}]' });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { blueprint_devices: [{ id: "s1", name: "customer" }] });
  });

  test("--blueprint-device-behavior on a Blueprint dashboard sends only that field", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", type: "blueprint" });
    const { dashboardEdit } = await import("./dashboard-edit.js");
    await dashboardEdit("d1", { blueprintDeviceBehavior: "always" });

    expect(resourcesInstance.dashboards.edit).toHaveBeenCalledWith("d1", { blueprint_device_behavior: "always" });
  });

  test("--blueprint-device-behavior on a Normal dashboard fails before the edit", async () => {
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", type: "dashboard" });
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { blueprintDeviceBehavior: "more_than_one" })).rejects.toThrow(/not_blueprint/);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("an unknown --blueprint-device-behavior fails before any call", async () => {
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { blueprintDeviceBehavior: "never", json: true })).rejects.toThrow(/invalid_value/);
    expect(resourcesInstance.dashboards.info).not.toHaveBeenCalled();
  });

  test("an API rejection keeps the API's own message", async () => {
    resourcesInstance.dashboards.edit.mockRejectedValue(new Error("Invalid label"));
    const { dashboardEdit } = await import("./dashboard-edit.js");

    await expect(dashboardEdit("d1", { label: "x" })).rejects.toThrow(/edit_failed.*Invalid label/);
  });
});
