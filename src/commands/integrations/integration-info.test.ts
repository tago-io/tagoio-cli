import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const errorHandlerJSONMock = vi.fn((message: string, code?: string) => {
  throw new Error(`json:${code}:${message}`);
});
const writeStatusMock = vi.fn();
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
  infoMSG: vi.fn(),
  successMSG: vi.fn(),
  writeStatus: writeStatusMock,
}));

vi.mock("../../prompt/pick-integration-id-from-tagoio.js", () => ({
  pickIntegrationIDFromTagoIO: pickIntegrationIDMock,
}));

const { integrationInfo } = await import("./integration-info.js");
const { CONNECTOR, NETWORK } = await import("./integration-kind.js");

const CODE = "payload.push({ variable: 'a', value: 1 });\n";
const connector = {
  id: "c1",
  name: "Sensor",
  description: null,
  networks: ["n1"],
  payload_decoder: Buffer.from(CODE).toString("base64"),
};

describe("integrationInfo", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    writeStatusMock.mockClear();
    pickIntegrationIDMock.mockReset();
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // `info` returns only id and name when no fields are named.
  test("asks the API for the fields it shows", async () => {
    resourcesInstance.integration.networks.info.mockResolvedValue({ id: "n1", name: "LoRa" });

    await integrationInfo(NETWORK, "n1", {});

    const fields = resourcesInstance.integration.networks.info.mock.calls[0][1];
    expect(fields).toEqual(expect.arrayContaining(["name", "description", "payload_decoder"]));
  });

  // Same as device-info --json: --payload-decoder-out is how the parser is read.
  test("--json writes the record without the payload decoder", async () => {
    resourcesInstance.integration.connectors.info.mockResolvedValue(connector);

    await integrationInfo(CONNECTOR, "c1", { json: true });

    const { payload_decoder: _decoder, ...withoutDecoder } = connector;
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(withoutDecoder);
  });

  test("the human view goes to stderr and summarizes the decoder", async () => {
    resourcesInstance.integration.connectors.info.mockResolvedValue(connector);

    await integrationInfo(CONNECTOR, "c1", {});

    expect(stdoutSpy).not.toHaveBeenCalled();
    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    expect(lines).toContainEqual(expect.stringMatching(/payload_decoder\s+set \(1 lines\)/));
    expect(lines).toContainEqual(expect.stringMatching(/networks\s+n1/));
  });

  test("--payload-decoder-out - writes only the decoded parser", async () => {
    resourcesInstance.integration.connectors.info.mockResolvedValue(connector);

    await integrationInfo(CONNECTOR, "c1", { payloadDecoderOut: "-" });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(stdoutSpy).toHaveBeenCalledWith(CODE);
  });

  test("--payload-decoder-out on an item without a parser fails", async () => {
    resourcesInstance.integration.networks.info.mockResolvedValue({ id: "n1", name: "LoRa", payload_decoder: null });

    await expect(integrationInfo(NETWORK, "n1", { payloadDecoderOut: "-", json: true })).rejects.toThrow(/json:no_payload_decoder/);
  });

  test("an unknown id is reported as not_found", async () => {
    resourcesInstance.integration.connectors.info.mockRejectedValue("Connector can't be found");

    await expect(integrationInfo(CONNECTOR, "c9", { json: true })).rejects.toThrow(/json:not_found:Could not read connector c9: Connector can't be found/);
  });

  // A script reading not_found as "missing" must not see a denied policy that way.
  test("any other failure is reported as info_failed", async () => {
    resourcesInstance.integration.networks.info.mockRejectedValue("Authorization Denied");

    await expect(integrationInfo(NETWORK, "n1", { json: true })).rejects.toThrow(/json:info_failed:Could not read network n1: Authorization Denied/);
  });

  // The SDK parses connector dates but hands network dates back as ISO strings.
  test("the network summary renders string timestamps", async () => {
    const iso = "2026-01-02T03:04:05.000Z";
    resourcesInstance.integration.networks.info.mockResolvedValue({ id: "n1", name: "LoRa", payload_decoder: null, created_at: iso, updated_at: iso });

    await integrationInfo(NETWORK, "n1", {});

    const lines = writeStatusMock.mock.calls.map(([line]) => String(line));
    const updatedLine = lines.find((line) => line.trim().startsWith("updated_at"));
    expect(updatedLine).toContain(new Date(iso).toLocaleDateString());
    expect(lines).toContainEqual(expect.stringMatching(/payload_decoder\s+not set/));
  });

  test("network --json keeps the timestamps as ISO strings", async () => {
    const iso = "2026-01-02T03:04:05.000Z";
    resourcesInstance.integration.networks.info.mockResolvedValue({ id: "n1", name: "LoRa", created_at: iso, updated_at: iso });

    await integrationInfo(NETWORK, "n1", { json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toMatchObject({ created_at: iso, updated_at: iso });
  });

  test("--silent without an id fails instead of prompting", async () => {
    await expect(integrationInfo(CONNECTOR, undefined, { silent: true, json: true })).rejects.toThrow(/json:missing_input/);
    expect(pickIntegrationIDMock).not.toHaveBeenCalled();
  });

  // The picker draws on stdout, which --json keeps for the result.
  test("--json without an id fails instead of prompting", async () => {
    await expect(integrationInfo(CONNECTOR, undefined, { json: true })).rejects.toThrow(/json:missing_input/);
    expect(pickIntegrationIDMock).not.toHaveBeenCalled();
  });

  test("without an id the picker chooses one", async () => {
    pickIntegrationIDMock.mockResolvedValue("c1");
    resourcesInstance.integration.connectors.info.mockResolvedValue(connector);

    await integrationInfo(CONNECTOR, undefined, {});

    expect(pickIntegrationIDMock.mock.calls[0][1]).toBe(CONNECTOR);
    expect(resourcesInstance.integration.connectors.info).toHaveBeenCalledWith("c1", expect.any(Array));
  });

  // The picker draws on stdout, which `-` hands to the parser code.
  test("--payload-decoder-out - without an id fails instead of opening the picker", async () => {
    await expect(integrationInfo(CONNECTOR, undefined, { payloadDecoderOut: "-" })).rejects.toThrow(/missing_input/);
    expect(pickIntegrationIDMock).not.toHaveBeenCalled();
  });
});
