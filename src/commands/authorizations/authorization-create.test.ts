import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const statusMock = vi.fn();
const promptsMock = vi.fn();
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
  successMSG: statusMock,
  infoMSG: statusMock,
  writeStatus: statusMock,
}));
vi.mock("prompts", () => ({ default: promptsMock }));

const { authorizationCreate } = await import("./authorization-create.js");

const TOKEN = "authorization-token-secret";
const HASH = "authorization-hash-secret";

function record(overrides: Record<string, unknown> = {}) {
  return {
    name: "LoRaWAN TTN",
    token: TOKEN,
    token_hash: HASH,
    verification_code: "my-code",
    created_at: "2026-12-15T12:00:00.000Z",
    display_as: "full",
    analysis: null,
    ...overrides,
  };
}

let stdoutSpy: ReturnType<typeof vi.spyOn>;
let tableSpy: ReturnType<typeof vi.spyOn>;
const stdout = () => stdoutSpy.mock.calls.map(([chunk]: unknown[]) => String(chunk)).join("");
const everything = () => JSON.stringify([stdout(), statusMock.mock.calls, tableSpy.mock.calls]);
const sa = () => resourcesInstance.serviceAuthorization;

beforeEach(() => {
  resourcesInstance = makeAccount();
  getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
  statusMock.mockClear();
  promptsMock.mockReset();
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  tableSpy = vi.spyOn(console, "table").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("authorizationCreate", () => {
  beforeEach(() => {
    sa().tokenCreate.mockResolvedValue({ ...record(), profile: "p1" });
  });

  test.each([
    [undefined, "full"],
    ["tagotip", "full,hash"],
    ["TagoTiP-MQTT", "full,hash_user_pass"],
  ])("--format %s is sent as display_as %s", async (format, displayAs) => {
    await authorizationCreate("LoRaWAN TTN", { format, param: "my-code" });

    expect(sa().tokenCreate).toHaveBeenCalledWith({ name: "LoRaWAN TTN", display_as: displayAs, verification_code: "my-code" });
  });

  test("an unknown --format fails before any request", async () => {
    await expect(authorizationCreate("x", { format: "lorawan", json: true })).rejects.toThrow("json:invalid_format:");
    expect(sa().tokenCreate).not.toHaveBeenCalled();
  });

  test("keeps the token and hash out of every stream without --show-token", async () => {
    await authorizationCreate("LoRaWAN TTN", {});
    await authorizationCreate("LoRaWAN TTN", { json: true });

    expect(everything()).not.toContain(TOKEN);
    expect(everything()).not.toContain(HASH);
    expect(JSON.parse(stdout())).toMatchObject({ name: "LoRaWAN TTN", format: "standard" });
  });

  test("--json shows only known fields, so an unexpected credential field stays out", async () => {
    sa().tokenCreate.mockResolvedValue({ ...record(), profile: "p1", mqtt_password: "new-secret" });
    await authorizationCreate("LoRaWAN TTN", { json: true });

    expect(stdout()).not.toContain("new-secret");
  });

  test("--show-token writes the token alone to stdout", async () => {
    await authorizationCreate("LoRaWAN TTN", { showToken: true });

    expect(stdout()).toBe(`${TOKEN}\n`);
  });

  test("--json --show-token includes the token and hash", async () => {
    await authorizationCreate("LoRaWAN TTN", { json: true, showToken: true });

    expect(JSON.parse(stdout())).toMatchObject({ token: TOKEN, token_hash: HASH });
  });
});
