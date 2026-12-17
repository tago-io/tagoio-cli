import { beforeEach, describe, expect, test, vi } from "vitest";

import { makeAccount } from "../../test-utils/mock-sdk.js";

const errorHandlerMock = vi.fn((str: unknown) => {
  throw new Error(String(str));
});
const errorHandlerJSONMock = vi.fn((message: string, code?: string) => {
  throw new Error(`json:${code}:${message}`);
});

vi.mock("../../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: vi.fn(),
  infoMSG: vi.fn(),
}));

const DASHBOARD_ID = "6ae33b8810a1f8000c7eee2c";

function button(overrides: Record<string, unknown> = {}) {
  return { text: "Home", type: "dashboard", value: DASHBOARD_ID, ...overrides };
}

describe("findButtonProblem", () => {
  test.each(["", "dashboard", "iframe", "html", "external", "wifi"])("accepts the stored type %j", async (type) => {
    const { findButtonProblem } = await import("./sidebar-button.js");
    const value = type === "dashboard" ? DASHBOARD_ID : "https://tago.io";

    expect(findButtonProblem(button({ type, value }))).toBeUndefined();
  });

  /** The API stored "url" without complaint during the probe, so the CLI is the only check. */
  test("rejects a type the Admin does not write", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ type: "url" }))).toMatch(/type "url" is not one of/);
  });

  test("rejects a platform other than all, desktop or mobile", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ platform_visibility: "tablet" }))).toMatch(/platform_visibility "tablet"/);
    expect(findButtonProblem(button({ platform_visibility: "mobile" }))).toBeUndefined();
  });

  test("a dashboard button needs a 24-character id", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ value: "abc" }))).toMatch(/dashboard ID/);
    expect(findButtonProblem(button({ value: undefined }))).toMatch(/dashboard ID/);
  });

  test.each(["iframe", "html", "external"])("a %s button needs a URL", async (type) => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ type, value: " " }))).toMatch(/URL/);
  });

  test("wifi and disabled buttons accept an empty value", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ type: "wifi", value: "" }))).toBeUndefined();
    expect(findButtonProblem(button({ type: "", value: undefined }))).toBeUndefined();
  });

  test("rejects a non-object and a missing text", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem("x")).toMatch(/JSON object/);
    expect(findButtonProblem({ type: "wifi" })).toMatch(/text/);
  });

  test("conditions must be tag_key and tag_value pairs", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ conditions: [{ tag_key: "access", tag_value: "admin" }] }))).toBeUndefined();
    expect(findButtonProblem(button({ conditions: [{ key: "access" }] }))).toMatch(/conditions/);
    expect(findButtonProblem(button({ conditions: "access" }))).toMatch(/conditions/);
  });

  test("an id, when present, must be a non-empty string", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ id: 7 }))).toMatch(/id must be/);
    expect(findButtonProblem(button({ id: "" }))).toMatch(/id must be/);
    expect(findButtonProblem(button({ id: "abc" }))).toBeUndefined();
  });

  test("keeps unknown fields out of the check", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ href: "home", width: "third" }))).toBeUndefined();
  });

  test("width, when present, must be one TagoRUN reads or null", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ width: "quarter" }))).toMatch(/width "quarter" is not one of: third, half, two_thirds, full/);
    expect(findButtonProblem(button({ width: 2 }))).toMatch(/width 2 is not one of/);
    for (const width of ["third", "half", "two_thirds", "full", null]) {
      expect(findButtonProblem(button({ width }))).toBeUndefined();
    }
  });

  test("starts_hidden, when present, must be true or false", async () => {
    const { findButtonProblem } = await import("./sidebar-button.js");

    expect(findButtonProblem(button({ starts_hidden: "yes" }))).toMatch(/starts_hidden must be true or false/);
    expect(findButtonProblem(button({ starts_hidden: true, iconBackground: "#B58282" }))).toBeUndefined();
  });
});

describe("validateSidebarButtons", () => {
  beforeEach(() => {
    errorHandlerMock.mockClear();
  });

  test("names the position and text of the bad button", async () => {
    const { validateSidebarButtons } = await import("./sidebar-button.js");

    expect(() => validateSidebarButtons([button(), button({ text: "Users", type: "url" })])).toThrow(/invalid_button: #2 "Users": type "url"/);
  });

  test("rejects an id used twice", async () => {
    const { validateSidebarButtons } = await import("./sidebar-button.js");

    expect(() => validateSidebarButtons([button({ id: "same" }), button({ id: "same" })])).toThrow(/same is used by more than one/);
  });

  test("skips the buttons stored exactly as they are", async () => {
    const { describeStored, validateSidebarButtons } = await import("./sidebar-button.js");
    const stored = { id: "x", type: "url" };

    expect(validateSidebarButtons([{ ...stored }, button()], false, describeStored([stored] as never))).toHaveLength(2);
  });

  /** Only as many copies as are stored count as unchanged; a pasted extra copy is a new entry. */
  test("an extra copy of a stored entry is validated", async () => {
    const { describeStored, validateSidebarButtons } = await import("./sidebar-button.js");
    const stored = describeStored([null, button()] as never);

    expect(validateSidebarButtons([null, button()], false, stored)).toHaveLength(2);
    expect(() => validateSidebarButtons([null, null, button()], false, stored)).toThrow(/#2 \(no text\): must be a JSON object/);
  });

  test("a button without text is named as such", async () => {
    const { validateSidebarButtons } = await import("./sidebar-button.js");

    expect(() => validateSidebarButtons([{ type: "wifi" }])).toThrow(/#1 \(no text\): text must be a string/);
  });

  test("reports through the JSON channel with --json", async () => {
    const { validateSidebarButtons } = await import("./sidebar-button.js");

    expect(() => validateSidebarButtons([{}], true)).toThrow(/^json:invalid_button:/);
  });
});

describe("assignMissingIds", () => {
  test("gives a 21-character URL-safe id only to buttons without one", async () => {
    const { assignMissingIds } = await import("./sidebar-button.js");

    const [kept, created] = assignMissingIds([button({ id: "keep-me" }), button()] as never);

    expect(kept.id).toBe("keep-me");
    expect(created.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
  });
});

describe("resolveButtonIndex", () => {
  const buttons = [button({ id: "aaa" }), button({ id: "123" }), button({ id: "ccc" })] as never[];

  test("finds a button by id", async () => {
    const { resolveButtonIndex } = await import("./sidebar-button.js");

    expect(resolveButtonIndex(buttons, "ccc")).toBe(2);
  });

  test("finds a button by 1-based position", async () => {
    const { resolveButtonIndex } = await import("./sidebar-button.js");

    expect(resolveButtonIndex(buttons, "1")).toBe(0);
  });

  /** An id made only of digits must not be read as a position. */
  test("prefers the id over the position", async () => {
    const { resolveButtonIndex } = await import("./sidebar-button.js");

    expect(resolveButtonIndex(buttons, "123")).toBe(1);
  });

  test("fails with not_found outside the list", async () => {
    const { resolveButtonIndex } = await import("./sidebar-button.js");

    expect(() => resolveButtonIndex(buttons, "4")).toThrow(/not_found: .*from 1 to 3/);
    expect(() => resolveButtonIndex(buttons, "zzz")).toThrow(/not_found/);
  });

  test.each(["0x2", "2e0", " 2 ", ""])("does not read %j as a position", async (reference) => {
    const { resolveButtonIndex } = await import("./sidebar-button.js");

    expect(() => resolveButtonIndex(buttons, reference)).toThrow(/not_found/);
  });
});

describe("toStoredType", () => {
  test("stores the disabled type as an empty string", async () => {
    const { toStoredType } = await import("./sidebar-button.js");

    expect(toStoredType("disabled")).toBe("");
    expect(toStoredType("iframe")).toBe("iframe");
  });
});

describe("assertDashboardsExist", () => {
  test("reads each distinct dashboard once", async () => {
    const resources = makeAccount();
    resources.dashboards.info.mockResolvedValue({ id: DASHBOARD_ID });
    const { assertDashboardsExist } = await import("./sidebar-button.js");

    await assertDashboardsExist(resources as never, [button(), button(), button({ type: "wifi", value: "" })] as never);

    expect(resources.dashboards.info).toHaveBeenCalledTimes(1);
  });

  test("fails naming the button when the dashboard cannot be read", async () => {
    const resources = makeAccount();
    resources.dashboards.info.mockRejectedValue(new Error("Dashboard not found"));
    const { assertDashboardsExist } = await import("./sidebar-button.js");

    await expect(assertDashboardsExist(resources as never, [button({ text: "Sensors" })] as never)).rejects.toThrow(
      /invalid_button: #1 "Sensors": dashboard .* Dashboard not found/,
    );
  });
});
