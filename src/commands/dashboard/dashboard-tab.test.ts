import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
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
  infoMSG: vi.fn(),
  writeStatus: writeStatusMock,
}));
vi.mock("../../prompt/pick-dashboard-id-from-tagoio.js", () => ({ pickDashboardIDFromTagoIO: vi.fn() }));

/** The tab shapes the Admin saved, one of each type. */
const TABS = [
  { key: "main", value: "Main", type: "", conditions: [] },
  { key: "two", value: "Two", type: "link", conditions: [], link: "https://example.com" },
  { key: "h1", value: "Hidden one", type: "hidden", conditions: [] },
  { key: "s1", value: "Single one", type: "single_widget", conditions: [{ resource: "user", key: "role", value: "admin" }] },
];

describe("dashboardTab", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    successMSGMock.mockClear();
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", tabs: TABS });
    resourcesInstance.dashboards.edit.mockResolvedValue("Successfully Updated");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const savedTabs = () => resourcesInstance.dashboards.edit.mock.calls[0][1].tabs;

  test("without a tab key lists every tab with its CLI type name", async () => {
    const { dashboardTab } = await import("./dashboard-tab.js");
    await dashboardTab("d1", undefined, { json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual([
      { key: "main", label: "Main", type: "dashboard" },
      { key: "two", label: "Two", type: "link", link: "https://example.com" },
      { key: "h1", label: "Hidden one", type: "hidden" },
      { key: "s1", label: "Single one", type: "single_widget" },
    ]);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test("changing one tab sends every tab back, the others untouched", async () => {
    const { dashboardTab } = await import("./dashboard-tab.js");
    await dashboardTab("d1", "main", { type: "hidden", label: "Admin" });

    expect(savedTabs()).toEqual([{ ...TABS[0], type: "hidden", value: "Admin" }, TABS[1], TABS[2], TABS[3]]);
  });

  test("a link tab gets its URL, and leaving the link type drops it", async () => {
    const { dashboardTab } = await import("./dashboard-tab.js");
    await dashboardTab("d1", "h1", { type: "link", link: "https://docs.tago.io" });
    expect(savedTabs()[2]).toEqual({ ...TABS[2], type: "link", link: "https://docs.tago.io" });

    resourcesInstance.dashboards.edit.mockClear();
    await dashboardTab("d1", "two", { type: "dashboard" });
    expect(savedTabs()[1]).toEqual({ key: "two", value: "Two", type: "", conditions: [] });
  });

  test("an older tab hidden by its flag lists as hidden, and a new type unhides it", async () => {
    const legacy = { key: "old", value: "Old", type: "", hidden: true, conditions: [] };
    resourcesInstance.dashboards.info.mockResolvedValue({ id: "d1", tabs: [legacy] });
    const { dashboardTab } = await import("./dashboard-tab.js");

    await dashboardTab("d1", undefined, { json: true });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual([{ key: "old", label: "Old", type: "hidden" }]);

    await dashboardTab("d1", "old", { type: "dashboard" });
    expect(savedTabs()).toEqual([{ key: "old", value: "Old", type: "", conditions: [] }]);
  });

  test("the conditions of a changed tab are kept", async () => {
    const { dashboardTab } = await import("./dashboard-tab.js");
    await dashboardTab("d1", "s1", { type: "dashboard" });

    expect(savedTabs()[3].conditions).toEqual(TABS[3].conditions);
  });

  test("--create appends a tab, labelled with its key unless --label is given", async () => {
    const { dashboardTab } = await import("./dashboard-tab.js");
    await dashboardTab("d1", "map", { create: true, type: "single_widget", json: true });

    expect(savedTabs()[4]).toEqual({ key: "map", value: "map", type: "single_widget", conditions: [] });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "d1", tab: { key: "map", label: "map", type: "single_widget" }, updated: true });
  });

  test.each([
    ["an unknown key", "zz", { type: "hidden" }, "not_found"],
    ["--create on an existing key", "main", { create: true }, "already_exists"],
    ["a link tab without a URL", "main", { type: "link" }, "missing_link"],
    ["--link on another type", "main", { link: "https://x.io" }, "invalid_flag"],
  ])("%s fails without saving", async (_label, key, options, code) => {
    const { dashboardTab } = await import("./dashboard-tab.js");

    await expect(dashboardTab("d1", key, { ...options, json: true })).rejects.toThrow(`json:${code}:`);
    expect(resourcesInstance.dashboards.edit).not.toHaveBeenCalled();
  });

  test.each([
    ["an unknown type", "main", { type: "page" }, "invalid_type"],
    ["a key with no change", "main", {}, "no_changes"],
    ["an empty label", "main", { label: " " }, "invalid_value"],
    ["a javascript: link", "two", { link: "javascript:alert(1)" }, "invalid_link"],
    ["an http link", "two", { link: "http://docs.tago.io" }, "invalid_link"],
    ["a link that is not a URL", "two", { link: "docs.tago.io" }, "invalid_link"],
    ["a change with no key", undefined, { type: "hidden" }, "missing_input"],
  ])("%s fails before any request", async (_label, key, options, code) => {
    const { dashboardTab } = await import("./dashboard-tab.js");

    await expect(dashboardTab("d1", key, { ...options, json: true })).rejects.toThrow(`json:${code}:`);
    expect(resourcesInstance.dashboards.info).not.toHaveBeenCalled();
  });
});
