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
// Mirrors the real requireOrFail silent path: missing input routes through the
// JSON/plain error handlers with the "missing_input" code.
const requireOrFailMock = vi.fn(async (value: string | undefined, name: string, opts: { silent?: boolean; json?: boolean } = {}) => {
  if (value) {
    return value;
  }
  const message = `Missing required input: ${name}`;
  if (opts.json) {
    errorHandlerJSONMock(message, "missing_input");
  }
  errorHandlerMock(message);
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
  requireOrFail: requireOrFailMock,
  successMSG: vi.fn(),
  infoMSG: vi.fn(),
}));

describe("deviceCreate", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    errorHandlerMock.mockClear();
    errorHandlerJSONMock.mockClear();
    requireOrFailMock.mockClear();
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("creates a mutable device with network and connector", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-1", token: "tok-1" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Sensor A", {
      type: "mutable",
      network: "net-1",
      connector: "con-1",
    } as never);

    expect(resourcesInstance.devices.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Sensor A", type: "mutable", network: "net-1", connector: "con-1" }),
    );
  });

  test("immutable without chunk-period/retention errors with validation code", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("Imm", { type: "immutable", network: "net-1", connector: "con-1", json: true } as never),
    ).rejects.toThrow(/json:/);
    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("chunk"), "missing_chunk_config");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("immutable with chunk-period and chunk-retention is created", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-imm" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Imm", {
      type: "immutable",
      network: "net-1",
      connector: "con-1",
      chunkPeriod: "month",
      chunkRetention: 3,
    } as never);

    expect(resourcesInstance.devices.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "immutable", chunk_period: "month", chunk_retention: 3 }),
    );
  });

  test("immutable payload carries no mutable_variable_regex", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-imm" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Imm", { type: "immutable", network: "net-1", connector: "con-1", chunkPeriod: "day", chunkRetention: 7 } as never);

    expect(resourcesInstance.devices.create.mock.calls[0][0]).not.toHaveProperty("mutable_variable_regex");
  });

  test("hybrid with chunk policy and regex is created with all three fields", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-hyb" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Hyb", {
      type: "hybrid",
      network: "net-1",
      connector: "con-1",
      chunkPeriod: "month",
      chunkRetention: 12,
      mutableRegex: "^calc_",
    } as never);

    expect(resourcesInstance.devices.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "hybrid", chunk_period: "month", chunk_retention: 12, mutable_variable_regex: "^calc_" }),
    );
  });

  test("hybrid without --mutable-regex errors with missing_mutable_regex, no SDK call", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("Hyb", { type: "hybrid", network: "net-1", connector: "con-1", chunkPeriod: "month", chunkRetention: 12, json: true } as never),
    ).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("--mutable-regex"), "missing_mutable_regex");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("hybrid without chunk policy errors with missing_chunk_config, no SDK call", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate("Hyb", { type: "hybrid", network: "net-1", connector: "con-1", mutableRegex: "^calc_", json: true } as never)).rejects.toThrow(
      /json:/,
    );

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("chunk"), "missing_chunk_config");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("--mutable-regex on a non-hybrid type errors with invalid_flag, no SDK call", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate("Mut", { type: "mutable", network: "net-1", connector: "con-1", mutableRegex: "x", json: true } as never)).rejects.toThrow(
      /json:/,
    );

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("--mutable-regex"), "invalid_flag");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("storage flags are checked before any prompt", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate(undefined, { type: "foo" } as never)).rejects.toThrow(/Invalid --type/);

    expect(requireOrFailMock).not.toHaveBeenCalled();
  });

  test("--type legacy is refused with invalid_type", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate("Old", { type: "legacy", network: "net-1", connector: "con-1", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("legacy"), "invalid_type");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("--chunk-retention 0 alone on the default mutable type errors with invalid_flag before any prompt", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate(undefined, { chunkRetention: 0, json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("--chunk-retention"), "invalid_flag");
    expect(requireOrFailMock).not.toHaveBeenCalled();
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("--chunk-period alone on a mutable device errors with invalid_flag", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate("Mut", { type: "mutable", network: "net-1", connector: "con-1", chunkPeriod: "month", json: true } as never)).rejects.toThrow(
      /json:/,
    );

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("--chunk-period"), "invalid_flag");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("an empty --mutable-regex on hybrid counts as missing", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("Hyb", {
        type: "hybrid",
        network: "net-1",
        connector: "con-1",
        chunkPeriod: "month",
        chunkRetention: 12,
        mutableRegex: "",
        json: true,
      } as never),
    ).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.any(String), "missing_mutable_regex");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("chunk-retention above the period max errors on hybrid too", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("Hyb", {
        type: "hybrid",
        network: "net-1",
        connector: "con-1",
        chunkPeriod: "week",
        chunkRetention: 27,
        mutableRegex: "^calc_",
        json: true,
      } as never),
    ).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("chunk-retention"), "invalid_chunk_retention");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("unknown --type errors with invalid_type, no SDK call", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(deviceCreate("Bad", { type: "foo", network: "net-1", connector: "con-1", json: true } as never)).rejects.toThrow(/json:/);

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("foo"), "invalid_type");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("chunk-retention above the period max errors with validation code, no SDK call", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("Imm", {
        type: "immutable",
        network: "net-1",
        connector: "con-1",
        chunkPeriod: "week",
        chunkRetention: 30,
        json: true,
      } as never),
    ).rejects.toThrow();

    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("chunk-retention"), "invalid_chunk_retention");
    expect(resourcesInstance.devices.create).not.toHaveBeenCalled();
  });

  test("zips tag keys and values by index", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-t" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Tagged", {
      type: "mutable",
      network: "net-1",
      connector: "con-1",
      tagkey: ["type", "site"],
      tagvalue: ["sensor", "hq"],
    } as never);

    expect(resourcesInstance.devices.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tags: [{ key: "type", value: "sensor" }, { key: "site", value: "hq" }],
      }),
    );
  });

  test("--inactive creates the device inactive", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "dev-i" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("Off", {
      type: "mutable",
      network: "net-1",
      connector: "con-1",
      inactive: true,
    } as never);

    expect(resourcesInstance.devices.create).toHaveBeenCalledWith(
      expect.objectContaining({ active: false }),
    );
  });

  test("--json emits compact {id, name} from device_id", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "json-dev", token: "t" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("JC", {
      type: "mutable",
      network: "net-1",
      connector: "con-1",
      json: true,
    } as never);

    expect(stdoutSpy).toHaveBeenCalledOnce();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "json-dev", name: "JC", token: "t" });
  });

  test("--no-token leaves the device token out of --json", async () => {
    resourcesInstance.devices.create.mockResolvedValue({ device_id: "json-dev", token: "t" });

    const { deviceCreate } = await import("./device-create.js");
    await deviceCreate("JC", { type: "mutable", network: "net-1", connector: "con-1", json: true, token: false } as never);

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ id: "json-dev", name: "JC" });
  });

  test("--silent with missing network errors with missing_input", async () => {
    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("NoNet", { type: "mutable", connector: "con-1", silent: true, json: true } as never),
    ).rejects.toThrow(/json:/);
    expect(errorHandlerJSONMock).toHaveBeenCalledWith(expect.stringContaining("network"), "missing_input");
  });

  test("SDK failure routes through errorHandler", async () => {
    resourcesInstance.devices.create.mockRejectedValue(new Error("boom"));

    const { deviceCreate } = await import("./device-create.js");
    await expect(
      deviceCreate("X", { type: "mutable", network: "net-1", connector: "con-1" } as never),
    ).rejects.toThrow(/Failed to create device: boom/);
  });
});
