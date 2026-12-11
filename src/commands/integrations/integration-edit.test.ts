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
const pickIntegrationIDMock = vi.fn();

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
}));

vi.mock("../../prompt/pick-integration-id-from-tagoio.js", () => ({
  pickIntegrationIDFromTagoIO: pickIntegrationIDMock,
}));

const { integrationEdit } = await import("./integration-edit.js");
const { CONNECTOR, NETWORK } = await import("./integration-kind.js");

const directory = mkdtempSync(join(tmpdir(), "integration-edit-"));
const CODE = "payload.push({ variable: 'a', value: 1 });\n";

describe("integrationEdit", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    pickIntegrationIDMock.mockReset();
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // A field left out of the PUT keeps its value, so only flags the user set are sent.
  test("sends only the decoder, in base64", async () => {
    const path = join(directory, "parser.js");
    writeFileSync(path, CODE);
    resourcesInstance.integration.networks.edit.mockResolvedValue("Network Successfully Updated");

    await integrationEdit(NETWORK, "n1", { payloadDecoder: path, json: true });

    expect(resourcesInstance.integration.networks.edit).toHaveBeenCalledWith("n1", { payload_decoder: Buffer.from(CODE).toString("base64") });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "n1", updated: true });
  });

  test("--remove-payload-decoder clears it", async () => {
    resourcesInstance.integration.connectors.edit.mockResolvedValue("Connector Successfully Updated");

    await integrationEdit(CONNECTOR, "c1", { removePayloadDecoder: true });

    expect(resourcesInstance.integration.connectors.edit).toHaveBeenCalledWith("c1", { payload_decoder: "" });
  });

  test("name, description and networks go in one patch", async () => {
    resourcesInstance.integration.connectors.edit.mockResolvedValue("Connector Successfully Updated");

    await integrationEdit(CONNECTOR, "c1", { name: "New", description: "d", network: ["n2"] });

    expect(resourcesInstance.integration.connectors.edit).toHaveBeenCalledWith("c1", { name: "New", description: "d", networks: ["n2"] });
  });

  // commander gives --network an empty array by default; that must not wipe the list.
  test("an empty --network list is not sent", async () => {
    await expect(integrationEdit(CONNECTOR, "c1", { network: [], json: true })).rejects.toThrow(/json:no_changes/);
    expect(resourcesInstance.integration.connectors.edit).not.toHaveBeenCalled();
  });

  test("conflicting decoder flags fail before the picker", async () => {
    await expect(integrationEdit(CONNECTOR, undefined, { payloadDecoder: "parser.js", removePayloadDecoder: true, json: true })).rejects.toThrow(
      /json:conflicting_flags/,
    );
    expect(pickIntegrationIDMock).not.toHaveBeenCalled();
  });

  // The picker draws on stdout, which --json keeps for the result.
  test("--json without an id fails instead of opening the picker", async () => {
    await expect(integrationEdit(NETWORK, undefined, { name: "LoRa", json: true })).rejects.toThrow(/json:missing_input/);
    expect(pickIntegrationIDMock).not.toHaveBeenCalled();
  });

  test("the API's refusal is reported as edit_failed", async () => {
    resourcesInstance.integration.connectors.edit.mockRejectedValue("Connector can't be found");

    await expect(integrationEdit(CONNECTOR, "c9", { name: "x", json: true })).rejects.toThrow(
      /json:edit_failed:Could not edit connector c9: Connector can't be found/,
    );
  });
});
