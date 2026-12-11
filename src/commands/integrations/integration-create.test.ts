import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const errorHandlerJSONMock = vi.fn((message: string, code?: string) => {
  throw new Error(`json:${code}:${message}`);
});
const requireOrFailMock = vi.fn();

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
  requireOrFail: requireOrFailMock,
  successMSG: vi.fn(),
}));

const { integrationCreate } = await import("./integration-create.js");
const { CONNECTOR, NETWORK } = await import("./integration-kind.js");

const directory = mkdtempSync(join(tmpdir(), "integration-create-"));
const CODE = "payload.push({ variable: 'a', value: 1 });\n";

/** Stands in for requireOrFail: returns the value, or fails as --silent does. */
function requireLikeSilent(value: string | undefined, name: string): Promise<string> {
  if (value) {
    return Promise.resolve(value);
  }
  return Promise.reject(new Error(`json:missing_input:Missing required input: ${name}`));
}

describe("integrationCreate", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    requireOrFailMock.mockReset().mockImplementation(requireLikeSilent);
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("creates a connector with its networks and the decoder in base64", async () => {
    const path = join(directory, "parser.js");
    writeFileSync(path, CODE);
    resourcesInstance.integration.connectors.create.mockResolvedValue({ connector: "c1" });

    await integrationCreate(CONNECTOR, "Sensor", { network: ["n1", "n2"], description: "d", payloadDecoder: path, json: true });

    expect(resourcesInstance.integration.connectors.create).toHaveBeenCalledWith({
      name: "Sensor",
      description: "d",
      networks: ["n1", "n2"],
      payload_decoder: Buffer.from(CODE).toString("base64"),
    });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "c1", name: "Sensor" });
  });

  test("a network is created without a networks field", async () => {
    resourcesInstance.integration.networks.create.mockResolvedValue({ network: "n1" });

    await integrationCreate(NETWORK, "LoRa", { json: true });

    const sent = resourcesInstance.integration.networks.create.mock.calls[0][0];
    expect(sent.name).toBe("LoRa");
    expect(sent.networks).toBeUndefined();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "n1", name: "LoRa" });
  });

  // The API refuses a connector without a network; asking first saves a round trip.
  test("a connector without --network asks for one, and --silent fails", async () => {
    await expect(integrationCreate(CONNECTOR, "Sensor", { silent: true, json: true })).rejects.toThrow(/missing_input:Missing required input: network/);
    expect(resourcesInstance.integration.connectors.create).not.toHaveBeenCalled();
  });

  // The name prompt draws on stdout, which --json keeps for the result.
  test("--json without a name fails instead of prompting", async () => {
    await expect(integrationCreate(NETWORK, undefined, { json: true })).rejects.toThrow(/json:missing_input:Missing required input: name/);
    expect(resourcesInstance.integration.networks.create).not.toHaveBeenCalled();
  });

  test("a connector under --json without --network fails instead of prompting", async () => {
    await expect(integrationCreate(CONNECTOR, "Sensor", { json: true })).rejects.toThrow(/json:missing_input:Missing required input: network/);
    expect(resourcesInstance.integration.connectors.create).not.toHaveBeenCalled();
  });

  test("a missing decoder file fails before anything is created", async () => {
    await expect(integrationCreate(NETWORK, "LoRa", { payloadDecoder: join(directory, "missing.js"), json: true })).rejects.toThrow(/json:file_not_found/);
    expect(resourcesInstance.integration.networks.create).not.toHaveBeenCalled();
  });

  test("the API's refusal is reported as create_failed", async () => {
    resourcesInstance.integration.connectors.create.mockRejectedValue("The network n9 isn't available to you");

    await expect(integrationCreate(CONNECTOR, "Sensor", { network: ["n9"], json: true })).rejects.toThrow(
      /json:create_failed:Could not create connector "Sensor": The network n9 isn't available to you/,
    );
  });
});
