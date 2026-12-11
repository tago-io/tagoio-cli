import prompts from "prompts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const errorHandlerJSONMock = vi.fn((message: string, code?: string) => {
  throw new Error(`json:${code}:${message}`);
});
const writeStatusMock = vi.fn();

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

vi.mock("../../prompt/pick-integration-id-from-tagoio.js", () => ({
  pickIntegrationIDFromTagoIO: vi.fn(),
}));

const { integrationDelete } = await import("./integration-delete.js");
const { CONNECTOR, NETWORK } = await import("./integration-kind.js");

describe("integrationDelete", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    resourcesInstance.integration.connectors.list.mockResolvedValue([]);
    resourcesInstance.devices.list.mockResolvedValue([]);
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    writeStatusMock.mockClear();
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("declining the confirmation deletes nothing", async () => {
    resourcesInstance.integration.connectors.info.mockResolvedValue({ id: "c1", name: "Sensor" });
    prompts.inject([false]);

    await integrationDelete(CONNECTOR, "c1", {});

    expect(resourcesInstance.integration.connectors.delete).not.toHaveBeenCalled();
  });

  test("confirming deletes the item", async () => {
    resourcesInstance.integration.networks.info.mockResolvedValue({ id: "n1", name: "LoRa" });
    resourcesInstance.integration.networks.delete.mockResolvedValue("Successfully Removed");
    prompts.inject([true]);

    await integrationDelete(NETWORK, "n1", {});

    expect(resourcesInstance.integration.networks.delete).toHaveBeenCalledWith("n1");
  });

  // The prompt names the item when it can, but a failed read must not block the delete.
  test("a failed lookup still lets the delete go ahead", async () => {
    resourcesInstance.integration.connectors.info.mockRejectedValue("boom");
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");
    prompts.inject([true]);

    await integrationDelete(CONNECTOR, "c1", {});

    expect(resourcesInstance.integration.connectors.delete).toHaveBeenCalledWith("c1");
  });

  test("-y skips the prompt and --json acknowledges", async () => {
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(CONNECTOR, "c1", { yes: true, json: true });

    expect(resourcesInstance.integration.connectors.info).not.toHaveBeenCalled();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      id: "c1",
      deleted: true,
      still_used_by: { connectors: [], devices: [], truncated: false },
    });
  });

  test("the API's refusal is reported as delete_failed", async () => {
    resourcesInstance.integration.networks.delete.mockRejectedValue("Device/network can't be found");

    await expect(integrationDelete(NETWORK, "n9", { yes: true, json: true })).rejects.toThrow(/json:delete_failed:Could not delete network n9/);
  });

  // The prompt writes to stdout, which --json keeps for the result.
  test("--json without -y fails before any call", async () => {
    await expect(integrationDelete(NETWORK, "n1", { json: true })).rejects.toThrow(/json:confirmation_required/);
    expect(resourcesInstance.integration.networks.delete).not.toHaveBeenCalled();
  });

  // The API deletes a network that connectors still use; they keep its id.
  test("deleting a network names the connectors still using it", async () => {
    resourcesInstance.integration.connectors.list.mockResolvedValue([
      { id: "c1", name: "Sensor", networks: ["n1"] },
      { id: "c2", name: "Other", networks: ["n2"] },
    ]);
    resourcesInstance.integration.networks.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(NETWORK, "n1", { yes: true });

    const warning = writeStatusMock.mock.calls.map(([line]) => String(line)).join("\n");
    expect(warning).toContain('"Sensor" [c1]');
    expect(warning).not.toContain("c2");
    expect(resourcesInstance.integration.networks.delete).toHaveBeenCalledWith("n1");
  });

  // Devices keep the id of a deleted connector or network too.
  test("deleting a connector names the devices still using it", async () => {
    resourcesInstance.devices.list.mockResolvedValue([{ id: "d1", name: "Tank" }]);
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(CONNECTOR, "c1", { yes: true });

    expect(resourcesInstance.devices.list.mock.calls[0][0]).toMatchObject({ filter: { connector: "c1" } });
    expect(resourcesInstance.integration.connectors.list).not.toHaveBeenCalled();
    expect(String(writeStatusMock.mock.calls[0][0])).toContain('Devices still using it: "Tank" [d1]');
  });

  test("--json -y lists the network's dependents in the result", async () => {
    resourcesInstance.integration.connectors.list.mockResolvedValue([{ id: "c1", name: "Sensor", networks: ["n1"] }]);
    resourcesInstance.devices.list.mockResolvedValue([{ id: "d1", name: "Tank" }]);
    resourcesInstance.integration.networks.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(NETWORK, "n1", { yes: true, json: true });

    expect(resourcesInstance.devices.list.mock.calls[0][0]).toMatchObject({ filter: { network: "n1" } });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      id: "n1",
      deleted: true,
      still_used_by: { connectors: [{ id: "c1", name: "Sensor" }], devices: [{ id: "d1", name: "Tank" }], truncated: false },
    });
  });

  test("the warning names five dependents and counts the rest", async () => {
    const devices = Array.from({ length: 7 }, (_, index) => ({ id: `d${index}`, name: `Tank ${index}` }));
    resourcesInstance.devices.list.mockResolvedValue(devices);
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(CONNECTOR, "c1", { yes: true });

    const warning = String(writeStatusMock.mock.calls[0][0]);
    expect(warning).toContain('"Tank 4" [d4] and 2 more.');
    expect(warning).not.toContain("d5");
  });

  // A refused lookup is unknown, not "none": --json reports null so a script can tell the two apart.
  test("a refused dependents lookup is reported and does not block the delete", async () => {
    resourcesInstance.devices.list.mockRejectedValue("Authorization Denied");
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(CONNECTOR, "c1", { yes: true, json: true });

    expect(resourcesInstance.integration.connectors.delete).toHaveBeenCalledWith("c1");
    expect(String(writeStatusMock.mock.calls[0][0])).toContain("could not check which devices use it: Authorization Denied");
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0])).still_used_by).toEqual({ connectors: [], devices: null, truncated: false });
  });

  test("a lookup that reaches the limit is marked as truncated", async () => {
    const devices = Array.from({ length: 1000 }, (_, index) => ({ id: `d${index}`, name: `Tank ${index}` }));
    resourcesInstance.devices.list.mockResolvedValue(devices);
    resourcesInstance.integration.connectors.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(CONNECTOR, "c1", { yes: true, json: true });

    expect(String(writeStatusMock.mock.calls[0][0])).toContain("The check stopped at 1000 items, so there may be more.");
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0])).still_used_by.truncated).toBe(true);
  });

  // The connector scan filters here, so a full page may hide a match past it.
  test("a full connector scan marks the network's dependents as truncated", async () => {
    const connectors = Array.from({ length: 1000 }, (_, index) => ({ id: `c${index}`, name: `Sensor ${index}`, networks: [index === 0 ? "n1" : "n2"] }));
    resourcesInstance.integration.connectors.list.mockResolvedValue(connectors);
    resourcesInstance.integration.networks.delete.mockResolvedValue("Successfully Removed");

    await integrationDelete(NETWORK, "n1", { yes: true, json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0])).still_used_by).toEqual({
      connectors: [{ id: "c0", name: "Sensor 0" }],
      devices: [],
      truncated: true,
    });
  });

  test("the prompt reads only the item's id and name", async () => {
    resourcesInstance.integration.connectors.info.mockResolvedValue({ id: "c1", name: "Sensor" });
    prompts.inject([false]);

    await integrationDelete(CONNECTOR, "c1", {});

    expect(resourcesInstance.integration.connectors.info).toHaveBeenCalledWith("c1", ["id", "name"]);
  });
});
