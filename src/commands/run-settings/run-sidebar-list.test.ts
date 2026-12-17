import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const writeStatusMock = vi.fn();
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
  writeStatus: writeStatusMock,
}));

const BUTTONS = [
  {
    id: "a1",
    text: "Home",
    type: "dashboard",
    value: "6ae33b8810a1f8000c7eee2c",
    platform_visibility: "all",
    conditions: [{ tag_key: "access", tag_value: "admin" }],
  },
  { href: "users", text: "Users", type: "", color: "red" },
];

describe("runSidebarList", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    writeStatusMock.mockClear();
    infoMSGMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: BUTTONS });
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("fails when the environment is missing", async () => {
    getEnvironmentConfigMock.mockReturnValue(undefined);

    const { runSidebarList } = await import("./run-sidebar-list.js");
    await expect(runSidebarList({})).rejects.toThrow(/env_not_found/);
  });

  test("--json prints the buttons exactly as stored, legacy fields included", async () => {
    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({ json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(BUTTONS);
  });

  test("the table goes to stderr and leaves stdout empty", async () => {
    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(lines[0]).toMatch(/^#\s+Text\s+Action\s+Target\s+Icon\s+Platform\s+Conditions\s+Width\s+New line\s+Hidden\s+ID$/);
    expect(lines[1]).toMatch(/^1\s+Home\s+dashboard\s+6ae33b8810a1f8000c7eee2c\s+all\s+1\s+no\s+no\s+a1$/);
    // A legacy button shows its href as the target and "disabled" for type "".
    expect(lines[2]).toMatch(/^2\s+Users\s+disabled\s+users\s+all\s+0\s+no\s+no$/);
  });

  test("once a button has a width, shows the layout TagoRUN draws", async () => {
    resourcesInstance.run.info.mockResolvedValue({
      sidebar_buttons: [
        { id: "w1", text: "Wide", type: "wifi", width: "two_thirds" },
        { id: "w2", text: "Old", type: "wifi", isInNewLine: true },
      ],
    });
    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines[1]).toMatch(/^1\s+Wide\s+Wi-Fi setup\s+all\s+0\s+two_thirds\s+-\s+no\s+w1$/);
    expect(lines[2]).toMatch(/^2\s+Old\s+Wi-Fi setup\s+all\s+0\s+third\s+-\s+no\s+w2$/);
  });

  /** Admin v2026.12.08: icons from the icon sets live on one host; anything else is a custom icon. */
  test("shows the icon name, custom icons and Starts hidden", async () => {
    resourcesInstance.run.info.mockResolvedValue({
      sidebar_buttons: [
        { text: "Set", type: "wifi", iconUrl: "https://svg.internal.tago.io/adn.svg", starts_hidden: true },
        { text: "Own", type: "wifi", iconUrl: "https://example.com/icons/adn.svg" },
        { text: "Host only", type: "wifi", iconUrl: "https://svg.internal.tago.io.evil.com/adn.svg" },
      ],
    });
    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines[1]).toMatch(/^1\s+Set\s+Wi-Fi setup\s+adn\s+all\s+0\s+no\s+yes$/);
    expect(lines[2]).toMatch(/^2\s+Own\s+Wi-Fi setup\s+custom\s/);
    expect(lines[3]).toMatch(/^3\s+Host only\s+Wi-Fi setup\s+custom\s/);
  });

  test("a null entry stored in the sidebar lists as an empty row", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [null, BUTTONS[0]] });
    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines[1]).toMatch(/^1\s+\?/);
    expect(lines[2]).toMatch(/^2\s+Home/);
  });

  /** The API stores buttons without text or type; those are the ones a user most needs to find. */
  test("lists stored buttons with missing or odd fields without crashing", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [{ type: "wifi" }, { text: "x", value: 42 }, { text: "y", type: "url", id: 7 }] });

    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines[1]).toMatch(/^1\s+Wi-Fi setup/);
    expect(lines[2]).toMatch(/^2\s+x\s+\?/);
    expect(lines[3]).toMatch(/^3\s+y\s+url/);
  });

  test("says so when the sidebar is empty", async () => {
    resourcesInstance.run.info.mockResolvedValue({ sidebar_buttons: [] });

    const { runSidebarList } = await import("./run-sidebar-list.js");
    await runSidebarList({});

    expect(infoMSGMock).toHaveBeenCalledWith("The sidebar has no buttons.");
  });

  test("a failed read becomes read_failed", async () => {
    resourcesInstance.run.info.mockRejectedValue(new Error("Authorization Denied"));

    const { runSidebarList } = await import("./run-sidebar-list.js");
    await expect(runSidebarList({ json: true })).rejects.toThrow(/^json:read_failed:.*Authorization Denied/);
  });
});
