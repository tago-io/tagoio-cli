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

const { authorizationDelete } = await import("./authorization-delete.js");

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
const stdout = () => stdoutSpy.mock.calls.map(([chunk]: unknown[]) => String(chunk)).join("");
const sa = () => resourcesInstance.serviceAuthorization;

beforeEach(() => {
  resourcesInstance = makeAccount();
  getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
  statusMock.mockClear();
  promptsMock.mockReset();
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("authorizationDelete", () => {
  test("deletes by the token of the one Authorization with that name", async () => {
    sa().tokenList.mockResolvedValue([record()]);
    sa().tokenDelete.mockResolvedValue("deleted");

    await authorizationDelete("LoRaWAN TTN", { yes: true, json: true });

    expect(sa().tokenList.mock.calls[0][0].filter).toEqual({ name: "LoRaWAN TTN" });
    expect(sa().tokenDelete).toHaveBeenCalledWith(TOKEN);
    expect(stdout()).not.toContain(TOKEN);
    expect(JSON.parse(stdout())).toMatchObject({ name: "LoRaWAN TTN", deleted: true });
  });

  test("a shared name fails with ambiguous and deletes nothing", async () => {
    sa().tokenList.mockResolvedValue([record(), record({ created_at: "2026-12-16T12:00:00.000Z" })]);

    await expect(authorizationDelete("LoRaWAN TTN", { yes: true, json: true })).rejects.toThrow("json:ambiguous:");
    expect(sa().tokenDelete).not.toHaveBeenCalled();
  });

  test("a * in the name is matched literally, not as a wildcard", async () => {
    sa().tokenList.mockResolvedValue([record({ name: "ttn-a" })]);

    await expect(authorizationDelete("ttn*", { yes: true, json: true })).rejects.toThrow("json:not_found:");
    expect(sa().tokenDelete).not.toHaveBeenCalled();
  });

  test("an unknown name fails with not_found", async () => {
    sa().tokenList.mockResolvedValue([]);

    await expect(authorizationDelete("nope", { yes: true, json: true })).rejects.toThrow("json:not_found:");
  });

  test("--json without -y fails before any request", async () => {
    await expect(authorizationDelete("LoRaWAN TTN", { json: true })).rejects.toThrow("json:confirmation_required:");
    expect(sa().tokenList).not.toHaveBeenCalled();
  });

  test("warns that an MQTT Endpoint credential disconnects its devices", async () => {
    sa().tokenList.mockResolvedValue([record({ analysis: "an1" })]);
    sa().tokenDelete.mockResolvedValue("deleted");

    await authorizationDelete("LoRaWAN TTN", { yes: true });

    expect(JSON.stringify(statusMock.mock.calls)).toContain("MQTT Endpoint credential of Analysis an1");
  });

  test("a declined prompt deletes nothing", async () => {
    sa().tokenList.mockResolvedValue([record()]);
    promptsMock.mockResolvedValue({ confirm: false });

    await authorizationDelete("LoRaWAN TTN", {});

    expect(sa().tokenDelete).not.toHaveBeenCalled();
  });

  test("without a name, opens the picker unless --silent", async () => {
    sa().tokenList.mockResolvedValue([record()]);
    sa().tokenDelete.mockResolvedValue("deleted");
    promptsMock.mockResolvedValueOnce({ picked: record() }).mockResolvedValueOnce({ confirm: true });

    await authorizationDelete(undefined, {});
    expect(sa().tokenDelete).toHaveBeenCalledWith(TOKEN);

    await expect(authorizationDelete(undefined, { silent: true })).rejects.toThrow("missing_input");
  });
});
