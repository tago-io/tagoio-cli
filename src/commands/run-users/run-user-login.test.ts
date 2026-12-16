import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
const writeStatusMock = vi.fn();
const pickRunUserIDMock = vi.fn();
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
  infoMSG: infoMSGMock,
  writeStatus: writeStatusMock,
}));
vi.mock("../../prompt/pick-run-user-id-from-tagoio.js", () => ({
  pickRunUserIDFromTagoIO: pickRunUserIDMock,
}));

const { runUserLogin } = await import("./run-user-login.js");

const USER = "6b207edde58097000cd0598a";
const TOKEN = "run-user-session-token";
const SESSION = {
  token: TOKEN,
  name: "session-name",
  run_user: USER,
  expire_time: "2026-12-15T20:00:00.000Z",
  created_at: "2026-12-15T12:00:00.000Z",
};

describe("runUserLogin", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  const stdout = () => stdoutSpy.mock.calls.map(([chunk]: unknown[]) => String(chunk)).join("");
  const stderr = () => [...infoMSGMock.mock.calls, ...writeStatusMock.mock.calls].flat().join("\n");

  beforeEach(() => {
    resourcesInstance = makeAccount();
    resourcesInstance.run.loginAsUser.mockResolvedValue(SESSION);
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    writeStatusMock.mockClear();
    pickRunUserIDMock.mockReset().mockResolvedValue(USER);
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("opens an 8 hour session by default and keeps the token out of every stream", async () => {
    await runUserLogin(USER, {});

    expect(resourcesInstance.run.loginAsUser).toHaveBeenCalledWith(USER, { expire_time: "8 hours" });
    expect(stdout()).toBe("");
    expect(stderr()).not.toContain(TOKEN);
    expect(stderr()).toContain("--show-token");
  });

  test("--expire sets the session length", async () => {
    await runUserLogin(USER, { expire: "30 minutes" });

    expect(resourcesInstance.run.loginAsUser).toHaveBeenCalledWith(USER, { expire_time: "30 minutes" });
  });

  test("--show-token writes the token alone to stdout", async () => {
    await runUserLogin(USER, { showToken: true });

    expect(stdout()).toBe(`${TOKEN}\n`);
    expect(stderr()).not.toContain(TOKEN);
  });

  test("--json leaves the token out unless --show-token is given", async () => {
    await runUserLogin(USER, { json: true });
    const withoutFlag = JSON.parse(stdout());
    stdoutSpy.mockClear();
    await runUserLogin(USER, { json: true, showToken: true });
    const withFlag = JSON.parse(stdout());

    expect(withoutFlag).toEqual({ name: "session-name", run_user: USER, expire_time: SESSION.expire_time, created_at: SESSION.created_at });
    expect(withFlag.token).toBe(TOKEN);
  });

  test("opens the picker when no ID is given", async () => {
    await runUserLogin(undefined, {});

    expect(pickRunUserIDMock).toHaveBeenCalled();
    expect(resourcesInstance.run.loginAsUser).toHaveBeenCalledWith(USER, { expire_time: "8 hours" });
  });

  test.each([{ silent: true }, { json: true }])("fails with missing_input instead of prompting under %o", async (options) => {
    await expect(runUserLogin(undefined, options)).rejects.toThrow("missing_input");
    expect(pickRunUserIDMock).not.toHaveBeenCalled();
  });

  test("a refused sign-in fails with login_failed", async () => {
    resourcesInstance.run.loginAsUser.mockRejectedValue("Invalid relative time");

    await expect(runUserLogin(USER, { expire: "banana", json: true })).rejects.toThrow("json:login_failed:");
  });
});
