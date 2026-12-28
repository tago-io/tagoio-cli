import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
const successMSGMock = vi.fn();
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
  writeStatus: vi.fn(),
}));

/** The theme keys a profile carries besides the layout; the API drops any the save leaves out. */
const OTHER_THEME = {
  enable_legacy_ui: false,
  preset: "dark",
  auth_bg_opacity: 0.5,
  auth_bg_src: "https://example.com/bg.png",
  auth_bg_type: "image",
};

describe("runSidebarLayout", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    successMSGMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ theme: { ...OTHER_THEME, sidebar_layout: { button_style: "list", allow_hide: true } } });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("without arguments shows the layout and saves nothing", async () => {
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout(undefined, {});

    expect(infoMSGMock).toHaveBeenCalledWith("Sidebar: List layout; users can hide buttons; the Dashboards list has no search and the default title.");
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("a profile that never saved a layout shows Grid with hiding off", async () => {
    resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME });
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout(undefined, { json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      button_style: "grid",
      allow_hide: false,
      dashboard_search: false,
      dashboard_label: null,
      updated: false,
    });
  });

  /** Probed: PUT /run replaces theme as a whole, so a save without the other keys would reset them. */
  test("a change sends the whole theme back with only sidebar_layout changed", async () => {
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout("grid", { allowHide: false });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({
      theme: { ...OTHER_THEME, sidebar_layout: { button_style: "grid", allow_hide: false } },
    });
    expect(successMSGMock).toHaveBeenCalledWith(
      "Sidebar set to Grid layout; users cannot hide buttons; the Dashboards list has no search and the default title.",
    );
  });

  test("only the passed setting changes; the other stays as stored", async () => {
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout(undefined, { allowHide: false, json: true });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.theme.sidebar_layout).toEqual({ button_style: "list", allow_hide: false });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      button_style: "list",
      allow_hide: false,
      dashboard_search: false,
      dashboard_label: null,
      updated: true,
    });
  });

  test("asking for the layout already in place saves nothing", async () => {
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout("list", { allowHide: true });

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
    expect(infoMSGMock).toHaveBeenCalledWith(
      "Sidebar: List layout; users can hide buttons; the Dashboards list has no search and the default title. No changes made.",
    );
  });

  /** The default is a guess, so an explicit request must not be skipped as "already in place". */
  test("a profile that never stored a layout saves the layout asked for", async () => {
    resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME });
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout("grid", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ theme: { ...OTHER_THEME, sidebar_layout: { button_style: "grid" } } });
  });

  test("a profile with no theme gets one holding only the layout", async () => {
    resourcesInstance.run.info.mockResolvedValue({});
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout("list", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ theme: { sidebar_layout: { button_style: "list" } } });
  });

  test("keys inside sidebar_layout that the CLI does not know are kept", async () => {
    resourcesInstance.run.info.mockResolvedValue({ theme: { sidebar_layout: { button_style: "list", allow_hide: true, extra: 1 } } });
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout("grid", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ theme: { sidebar_layout: { button_style: "grid", allow_hide: true, extra: 1 } } });
  });

  test("the layout name is not case-sensitive, and an unknown stored value is shown as stored", async () => {
    resourcesInstance.run.info.mockResolvedValue({ theme: { sidebar_layout: { button_style: "tiles" } } });
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");
    await runSidebarLayout(undefined, {});
    expect(infoMSGMock).toHaveBeenCalledWith('Sidebar: "tiles" layout; users cannot hide buttons; the Dashboards list has no search and the default title.');

    await runSidebarLayout("List", {});
    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ theme: { sidebar_layout: { button_style: "list" } } });
  });

  test("a layout other than grid or list is refused before any API call", async () => {
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");

    await expect(runSidebarLayout("tiles", { json: true })).rejects.toThrow(/^json:invalid_layout:.*grid, list/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a failed save becomes edit_failed", async () => {
    resourcesInstance.run.edit.mockRejectedValue(new Error("boom"));
    const { runSidebarLayout } = await import("./run-sidebar-layout.js");

    await expect(runSidebarLayout("grid", { json: true })).rejects.toThrow(/^json:edit_failed:.*boom/);
  });

  describe("Dashboards list", () => {
    test("--no-dashboard-search and a label save only dashboard_list, keeping its other keys", async () => {
      resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME, dashboard_list: { enable_search: true, label: null, extra: 1 } });
      const { runSidebarLayout } = await import("./run-sidebar-layout.js");
      await runSidebarLayout(undefined, { dashboardSearch: false, dashboardLabel: "Sites", json: true });

      expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ dashboard_list: { enable_search: false, label: "Sites", extra: 1 } });
      expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toMatchObject({ dashboard_search: false, dashboard_label: "Sites", updated: true });
    });

    test("an empty label stores null, which TagoRUN shows as Dashboards", async () => {
      resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME, dashboard_list: { enable_search: false, label: "Sites" } });
      const { runSidebarLayout } = await import("./run-sidebar-layout.js");
      await runSidebarLayout(undefined, { dashboardLabel: "" });

      expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ dashboard_list: { enable_search: false, label: null } });
      expect(successMSGMock).toHaveBeenCalledWith(expect.stringContaining("the Dashboards list has no search and the default title"));
    });

    test("a profile that never saved the list (null) gets one with only the passed key", async () => {
      resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME, dashboard_list: null });
      const { runSidebarLayout } = await import("./run-sidebar-layout.js");
      await runSidebarLayout(undefined, { dashboardSearch: true });

      expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ dashboard_list: { enable_search: true } });
    });

    test("a layout and a list change go in one save", async () => {
      resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME, dashboard_list: null });
      const { runSidebarLayout } = await import("./run-sidebar-layout.js");
      await runSidebarLayout("list", { dashboardSearch: true });

      expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
      expect(resourcesInstance.run.edit).toHaveBeenCalledWith({
        theme: { ...OTHER_THEME, sidebar_layout: { button_style: "list" } },
        dashboard_list: { enable_search: true },
      });
    });

    test("asking for the stored list settings saves nothing", async () => {
      resourcesInstance.run.info.mockResolvedValue({ theme: OTHER_THEME, dashboard_list: { enable_search: true, label: "Sites" } });
      const { runSidebarLayout } = await import("./run-sidebar-layout.js");
      await runSidebarLayout(undefined, { dashboardSearch: true, dashboardLabel: "Sites" });

      expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
      expect(infoMSGMock).toHaveBeenCalledWith(expect.stringContaining('search and the title "Sites". No changes made.'));
    });
  });
});
