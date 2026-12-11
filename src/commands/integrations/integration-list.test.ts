import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const writeStatusMock = vi.fn();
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
  errorHandler: vi.fn((message: unknown) => {
    throw new Error(String(message));
  }),
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: vi.fn(),
  writeStatus: writeStatusMock,
}));

const { integrationList } = await import("./integration-list.js");
const { CONNECTOR, NETWORK } = await import("./integration-kind.js");

describe("integrationList", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let tableSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    tableSpy = vi.spyOn(console, "table").mockImplementation(() => undefined);
    writeStatusMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("fails when the environment is missing", async () => {
    getEnvironmentConfigMock.mockReturnValue(makeEnvironmentConfig({ profileToken: "" }));

    await expect(integrationList(CONNECTOR, { json: true })).rejects.toThrow(/json:env_not_found/);
  });

  // Without `public: false` the API returns the whole public catalog.
  test("asks only for the profile's own connectors", async () => {
    resourcesInstance.integration.connectors.list.mockResolvedValue([]);

    await integrationList(CONNECTOR, {});

    const query = resourcesInstance.integration.connectors.list.mock.calls[0][0];
    expect(query).toMatchObject({ amount: 100, filter: { public: false } });
    expect(query.fields).toContain("networks");
  });

  test("--name filters by a partial name and --amount sets the page size", async () => {
    resourcesInstance.integration.networks.list.mockResolvedValue([]);

    await integrationList(NETWORK, { name: "lora", amount: 5 });

    expect(resourcesInstance.integration.networks.list).toHaveBeenCalledWith(expect.objectContaining({ amount: 5, filter: { public: false, name: "*lora*" } }));
  });

  test("--json writes the list to stdout", async () => {
    const list = [{ id: "n1", name: "LoRa" }];
    resourcesInstance.integration.networks.list.mockResolvedValue(list);

    await integrationList(NETWORK, { json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(list);
    expect(tableSpy).not.toHaveBeenCalled();
  });

  test("a full page says there may be more", async () => {
    resourcesInstance.integration.networks.list.mockResolvedValue([{ id: "n1", name: "LoRa" }]);

    await integrationList(NETWORK, { amount: 1 });

    expect(String(writeStatusMock.mock.calls[0][0])).toContain("There may be more");
  });

  test("a short page has no hint", async () => {
    resourcesInstance.integration.networks.list.mockResolvedValue([{ id: "n1", name: "LoRa" }]);

    await integrationList(NETWORK, { amount: 2 });

    expect(writeStatusMock).not.toHaveBeenCalled();
  });

  test("the connector table counts networks", async () => {
    resourcesInstance.integration.connectors.list.mockResolvedValue([{ id: "c1", name: "Sensor", networks: ["n1", "n2"], updated_at: null }]);

    await integrationList(CONNECTOR, {});

    expect(tableSpy.mock.calls[0][0]).toEqual([expect.objectContaining({ id: "c1", networks: 2 })]);
  });

  // The SDK parses connector dates but hands network dates back as ISO strings.
  test("the network table renders string timestamps", async () => {
    const iso = "2026-01-02T03:04:05.000Z";
    resourcesInstance.integration.networks.list.mockResolvedValue([{ id: "n1", name: "LoRa", updated_at: iso }]);

    await integrationList(NETWORK, {});

    const row = tableSpy.mock.calls[0][0][0];
    expect(row.updated_at).toContain(new Date(iso).toLocaleDateString());
    expect(row).not.toHaveProperty("networks");
  });

  test("an API failure is reported as list_failed", async () => {
    resourcesInstance.integration.connectors.list.mockRejectedValue("Authorization Denied");

    await expect(integrationList(CONNECTOR, { json: true })).rejects.toThrow(/json:list_failed:Could not list connectors: Authorization Denied/);
  });

  test("--public drops the own-only filter and shows the public column", async () => {
    resourcesInstance.integration.networks.list.mockResolvedValue([{ id: "n1", name: "LoRaWAN TTN", public: true }]);

    await integrationList(NETWORK, { public: true, name: "ttn" });

    expect(resourcesInstance.integration.networks.list.mock.calls[0][0].filter).toEqual({ name: "*ttn*" });
    expect(tableSpy.mock.calls[0][0][0]).toMatchObject({ public: true });
  });
});
