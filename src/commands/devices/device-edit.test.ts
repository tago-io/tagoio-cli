import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const errorHandlerMock = vi.fn((str: unknown) => {
  throw new Error(String(str));
});
const errorHandlerJSONMock = vi.fn((message: string, _code?: string) => {
  throw new Error(`json:${message}`);
});
const pickDeviceIDMock = vi.fn();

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
}));

vi.mock("../../prompt/pick-device-id-from-tagoio.js", () => ({
  pickDeviceIDFromTagoIO: pickDeviceIDMock,
}));

describe("deviceEdit", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    errorHandlerMock.mockClear();
    errorHandlerJSONMock.mockClear();
    pickDeviceIDMock.mockReset();
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("edits the device name", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { name: "Renamed" } as never);

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-1", expect.objectContaining({ name: "Renamed" }));
  });

  test("no edit fields → no_changes error, no SDK call", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-1", { json: true } as never)).rejects.toThrow(/json:/);
    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.any(String), "no_changes");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--active and --inactive set the active flag", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { inactive: true } as never);

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-1", expect.objectContaining({ active: false }));
  });

  test("--active and --inactive together errors with conflicting_flags before the picker or any request", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit(undefined, { active: true, inactive: true, json: true } as never)).rejects.toThrow();

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.any(String), "conflicting_flags");
    expect(pickDeviceIDMock).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("default tag behavior replaces the whole tag set", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { tagkey: ["type"], tagvalue: ["sensor"] } as never);

    expect(resourcesInstance.devices.info).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith(
      "dev-1",
      expect.objectContaining({ tags: [{ key: "type", value: "sensor" }] }),
    );
  });

  test("--merge-tags merges new tags into existing ones, overriding matching keys", async () => {
    resourcesInstance.devices.info.mockResolvedValue({
      tags: [{ key: "type", value: "old" }, { key: "site", value: "hq" }],
    });
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { tagkey: ["type", "zone"], tagvalue: ["sensor", "a"], mergeTags: true } as never);

    expect(resourcesInstance.devices.info).toHaveBeenCalledWith("dev-1");
    const sentTags = resourcesInstance.devices.edit.mock.calls[0][1].tags;
    expect(sentTags).toEqual(
      expect.arrayContaining([
        { key: "type", value: "sensor" },
        { key: "site", value: "hq" },
        { key: "zone", value: "a" },
      ]),
    );
    expect(sentTags).toHaveLength(3);
  });

  test("--merge-tags keeps every value of a repeated key it was not given", async () => {
    resourcesInstance.devices.info.mockResolvedValue({
      tags: [
        { key: "site", value: "hq" },
        { key: "type", value: "old" },
        { key: "site", value: "lab" },
      ],
    });
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { tagkey: ["type"], tagvalue: ["sensor"], mergeTags: true } as never);

    expect(resourcesInstance.devices.edit.mock.calls[0][1].tags).toEqual([
      { key: "site", value: "hq" },
      { key: "type", value: "sensor" },
      { key: "site", value: "lab" },
    ]);
  });

  test("--append-tags adds a second value to a key that already has one", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ tags: [{ key: "site", value: "hq" }] });
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { tagkey: ["site"], tagvalue: ["lab"], appendTags: true } as never);

    expect(resourcesInstance.devices.edit.mock.calls[0][1].tags).toEqual([
      { key: "site", value: "hq" },
      { key: "site", value: "lab" },
    ]);
  });

  test("--merge-tags with --append-tags fails before any call", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-1", { tagkey: ["x"], tagvalue: ["1"], mergeTags: true, appendTags: true, json: true } as never)).rejects.toThrow(
      /cannot be used together/,
    );

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.any(String), "conflicting_flags");

    expect(resourcesInstance.devices.info).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--mutable-regex on a hybrid device sends mutable_variable_regex", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ type: "hybrid" });
    resourcesInstance.devices.edit.mockResolvedValue("ok");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { mutableRegex: "^calc_" } as never);

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-1", { mutable_variable_regex: "^calc_" });
  });

  test("--mutable-regex on a non-hybrid device errors with invalid_flag, no edit", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ type: "mutable" });

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-1", { mutableRegex: "x", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("is mutable"), "invalid_flag");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--mutable-regex with --merge-tags reads the device once", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ type: "hybrid", tags: [{ key: "site", value: "hq" }] });
    resourcesInstance.devices.edit.mockResolvedValue("ok");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { mutableRegex: "^calc_", tagkey: ["zone"], tagvalue: ["a"], mergeTags: true } as never);

    expect(resourcesInstance.devices.info).toHaveBeenCalledOnce();
    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-1", {
      mutable_variable_regex: "^calc_",
      tags: [
        { key: "site", value: "hq" },
        { key: "zone", value: "a" },
      ],
    });
  });

  test("an empty --mutable-regex errors with missing_mutable_regex before the picker or any request", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit(undefined, { mutableRegex: "", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("non-empty"), "missing_mutable_regex");
    expect(pickDeviceIDMock).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.info).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--chunk-retention on a mutable device errors with invalid_flag, no edit", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ type: "mutable" });

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-1", { chunkRetention: 5, json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("is mutable"), "invalid_flag");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test.each(["immutable", "hybrid"])("--chunk-retention within the period range on a %s device is sent", async (type) => {
    resourcesInstance.devices.info.mockResolvedValue({ type, chunk_period: "week" });
    resourcesInstance.devices.edit.mockResolvedValue("ok");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-1", { chunkRetention: 26 } as never);

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-1", { chunk_retention: 26 });
  });

  test("--chunk-retention above the device's period range errors with invalid_chunk_retention, no edit", async () => {
    resourcesInstance.devices.info.mockResolvedValue({ type: "immutable", chunk_period: "week" });

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-1", { chunkRetention: 27, json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("week"), "invalid_chunk_retention");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--merge-tags lookup failure errors with not_found, no edit", async () => {
    resourcesInstance.devices.info.mockRejectedValue(new Error("Device can't be found"));

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-x", { tagkey: ["zone"], tagvalue: ["a"], mergeTags: true, json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("dev-x"), "not_found");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("device lookup failure errors with not_found, no edit", async () => {
    resourcesInstance.devices.info.mockRejectedValue(new Error("Device not found"));

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-x", { mutableRegex: "x", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("dev-x"), "not_found");
    expect(resourcesInstance.devices.edit).not.toHaveBeenCalled();
  });

  test("--json emits {id, updated:true}", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-j", { name: "N", json: true } as never);

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "dev-j", updated: true });
  });

  test("--silent with no id errors with missing_input", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit(undefined, { name: "x", silent: true, json: true } as never)).rejects.toThrow(/json:/);
    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("id"), "missing_input");
  });

  test("SDK failure routes through errorHandler", async () => {
    resourcesInstance.devices.edit.mockRejectedValue(new Error("boom"));

    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit("dev-x", { name: "x" } as never)).rejects.toThrow(/Failed to edit device dev-x: boom/);
  });

  test("applyDeviceEdit is exported and performs the edit + json output", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { applyDeviceEdit } = await import("./device-edit.js");
    await applyDeviceEdit(resourcesInstance as never, "dev-h", { network: "n", connector: "c" }, { json: true });

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-h", { network: "n", connector: "c" });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "dev-h", updated: true });
  });

  // The API ignores `parse_function` without an error; `payload_decoder` in base64 is what it stores.
  test("--payload-decoder sends the file as payload_decoder in base64", async () => {
    const directory = mkdtempSync(join(tmpdir(), "device-edit-"));
    const path = join(directory, "parser.js");
    writeFileSync(path, "payload.push({ variable: 'a', value: 1 });\n");
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-p", { payloadDecoder: path } as never);

    const encoded = Buffer.from("payload.push({ variable: 'a', value: 1 });\n").toString("base64");
    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-p", { payload_decoder: encoded });
  });

  test("--remove-payload-decoder clears it", async () => {
    resourcesInstance.devices.edit.mockResolvedValue("updated");

    const { deviceEdit } = await import("./device-edit.js");
    await deviceEdit("dev-p", { removePayloadDecoder: true } as never);

    expect(resourcesInstance.devices.edit).toHaveBeenCalledWith("dev-p", { payload_decoder: "" });
  });

  test("a missing decoder file fails before the device picker", async () => {
    const { deviceEdit } = await import("./device-edit.js");
    await expect(deviceEdit(undefined, { payloadDecoder: "/no/such/parser.js", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("/no/such/parser.js"), "file_not_found");
    expect(pickDeviceIDMock).not.toHaveBeenCalled();
  });
});
