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

const { authorizationList } = await import("./authorization-list.js");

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

describe("authorizationList", () => {
  beforeEach(() => {
    sa().tokenList.mockResolvedValue([record(), record({ name: "MQTT", analysis: "an1", display_as: "full,hash_user_pass" })]);
  });

  test("passes the name filter and asks for the fields the API leaves out by default", async () => {
    await authorizationList({ name: "ttn*", amount: 10, page: 2 });

    expect(sa().tokenList).toHaveBeenCalledWith(expect.objectContaining({ amount: 10, page: 2, filter: { name: "ttn*" } }));
    expect(sa().tokenList.mock.calls[0][0].fields).toEqual(expect.arrayContaining(["verification_code", "created_at"]));
  });

  test("hides token and hash without --show-token, in the table and in --json", async () => {
    await authorizationList({});
    await authorizationList({ json: true });

    expect(everything()).not.toContain(TOKEN);
    expect(everything()).not.toContain(HASH);
  });

  test("marks an MQTT Endpoint credential", async () => {
    await authorizationList({});

    const rows = tableSpy.mock.calls[0][0] as Record<string, unknown>[];
    expect(rows[1]).toMatchObject({ format: "tagotip-mqtt", used_by: "MQTT Endpoint of Analysis an1" });
    expect(rows[0].used_by).toBe("");
  });

  test("--show-token includes the credentials", async () => {
    await authorizationList({ json: true, showToken: true });

    expect(JSON.parse(stdout())[0]).toMatchObject({ token: TOKEN, token_hash: HASH });
  });
});
