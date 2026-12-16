import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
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
  successMSG: vi.fn(),
  infoMSG: infoMSGMock,
  writeStatus: writeStatusMock,
}));

/** Shapes as the API returned them for a live profile. */
const PROFILE = {
  info: { id: "p1", name: "Third Profile" },
  account_plan: "max",
  allocation: { run_users: 4 },
};
const SUMMARY = {
  amount: { device: 2, dashboard: 10 },
  limit: { run_users: 4, file_storage: 60, sms: 0 },
  limit_used: { run_users: 3, file_storage: 10.39, ai_requests: 5 },
  tago_run: "p1.us-e1.tago.run",
  addons: { mobile: true, custom_dns: false, control_tower: false, profile: "p1", updated_at: "2026-12-14T21:46:00.725Z" },
};

describe("profileInfo", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    writeStatusMock.mockClear();
    resourcesInstance.profiles.info.mockResolvedValue(PROFILE);
    resourcesInstance.profiles.summary.mockResolvedValue(SUMMARY);
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("--json pairs each limit with its usage and gives the full TagoRUN URL", async () => {
    const { profileInfo } = await import("./profile-info.js");
    await profileInfo({ json: true });

    expect(resourcesInstance.profiles.summary).toHaveBeenCalledWith("p1");
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      id: "p1",
      name: "Third Profile",
      plan: "max",
      run_url: "https://p1.us-e1.tago.run",
      addons: { mobile: true, custom_dns: false, control_tower: false },
      usage: {
        run_users: { used: 3, limit: 4 },
        file_storage: { used: 10.39, limit: 60 },
        sms: { used: 0, limit: 0 },
      },
      resources: { device: 2, dashboard: 10 },
    });
  });

  test("the human view goes to stderr with a percentage per limit", async () => {
    const { profileInfo } = await import("./profile-info.js");
    await profileInfo({});

    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(infoMSGMock).toHaveBeenCalledWith("Profile: Third Profile [p1]");
    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines.find((line) => line.trimStart().startsWith("run_users"))).toMatch(/3\s+4\s+75%$/);
    expect(lines.find((line) => line.trimStart().startsWith("sms"))).toMatch(/-$/);
    expect(lines).toContain("  TagoRUN    https://p1.us-e1.tago.run");
  });

  test("a failed read exits with read_failed", async () => {
    resourcesInstance.profiles.summary.mockRejectedValue("Authorization denied");
    const { profileInfo } = await import("./profile-info.js");

    await expect(profileInfo({ json: true })).rejects.toThrow("json:read_failed:Failed to read the profile: Authorization denied");
  });
});
