import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// oxlint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;]*m/g, "");

const accountInfoMock = vi.fn();
const accountParamListMock = vi.fn();
const accountTokenListMock = vi.fn();
const deviceInfoMock = vi.fn();
const pickDeviceIDFromTagoIOMock = vi.fn();

function makeDevicesNamespace() {
  return {
    devices: {
      info: accountInfoMock,
      paramList: accountParamListMock,
      tokenList: accountTokenListMock,
    },
  };
}

vi.mock("@tago-io/sdk", () => ({
  Resources: vi.fn(makeDevicesNamespace),
  Account: vi.fn(makeDevicesNamespace),
  Device: vi.fn(function Device() {
    return { info: deviceInfoMock };
  }),
}));

vi.mock("../../lib/config-file.js", () => ({
  getEnvironmentConfig: vi.fn(() => ({
    profileToken: "fake-token",
    profileRegion: "usa-1",
  })),
}));

vi.mock("../../prompt/pick-device-id-from-tagoio.js", () => ({
  pickDeviceIDFromTagoIO: (...args: unknown[]) => pickDeviceIDFromTagoIOMock(...args),
}));

describe("deviceInfo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    accountParamListMock.mockResolvedValue([]);
    accountTokenListMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("prints table when device is found via account.devices.info", async () => {
    accountInfoMock.mockResolvedValue({
      id: "dev-1",
      name: "Test Device",
      connector: "c",
      network: "n",
      active: true,
      visible: true,
      type: "mutable",
      tags: [],
      created_at: null,
      last_input: null,
      updated_at: null,
    });
    const tableSpy = vi.spyOn(console, "table").mockImplementation(() => undefined);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("dev-1", { environment: "dev", raw: false, json: false, tokens: false });
    expect(tableSpy).toHaveBeenCalled();
    tableSpy.mockRestore();
  });

  test("emits parseable JSON on stdout when options.json is true", async () => {
    accountInfoMock.mockResolvedValue({
      id: "dev-1",
      name: "Test",
      tags: [],
      created_at: null,
      last_input: null,
      updated_at: null,
    });
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("dev-1", { environment: "dev", raw: false, json: true, tokens: false });
    expect(stdoutSpy).toHaveBeenCalled();
    const output = String(stdoutSpy.mock.calls[0][0]);
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe("dev-1");
    expect(parsed.name).toBe("Test");
    stdoutSpy.mockRestore();
  });

  test("fetches token list when options.tokens is true", async () => {
    accountInfoMock.mockResolvedValue({
      id: "dev-1",
      name: "Test",
      tags: [],
      created_at: null,
      last_input: null,
      updated_at: null,
    });
    accountTokenListMock.mockResolvedValue([{ name: "t", token: "xxx" }]);
    vi.spyOn(console, "table").mockImplementation(() => undefined);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("dev-1", { environment: "dev", raw: false, json: false, tokens: true });
    expect(accountTokenListMock).toHaveBeenCalled();
  });

  test("prompts for device id when not provided", async () => {
    pickDeviceIDFromTagoIOMock.mockResolvedValue("picked-id");
    accountInfoMock.mockResolvedValue({
      id: "picked-id",
      name: "Picked",
      tags: [],
      created_at: null,
      last_input: null,
      updated_at: null,
    });
    vi.spyOn(console, "table").mockImplementation(() => undefined);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("", { environment: "dev", raw: false, json: false, tokens: false });
    expect(pickDeviceIDFromTagoIOMock).toHaveBeenCalled();
  });

  test("falls back to Device token lookup when account lookup fails", async () => {
    accountInfoMock.mockRejectedValue(new Error("not found"));
    deviceInfoMock.mockResolvedValue({
      id: "dev-from-device",
      name: "Device",
      tags: [],
      created_at: null,
      last_input: null,
      updated_at: null,
    });
    vi.spyOn(console, "table").mockImplementation(() => undefined);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("some-token", { environment: "dev", raw: false, json: false, tokens: false });
    expect(deviceInfoMock).toHaveBeenCalled();
  });

  // The picker draws on stdout, which `-` hands to the parser code.
  test("--payload-decoder-out - without an id fails instead of opening the picker", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("__exit");
    }) as never);

    const { deviceInfo } = await import("./device-info.js");
    await expect(deviceInfo("", { environment: "dev", raw: false, json: false, tokens: false, payloadDecoderOut: "-" })).rejects.toThrow("__exit");

    expect(pickDeviceIDFromTagoIOMock).not.toHaveBeenCalled();
    expect(String(stderrSpy.mock.calls[0][0])).toContain("Missing required input: ID/Token");
    exitSpy.mockRestore();
  });

  test("--payload-decoder-out - writes only the decoded parser, without the table", async () => {
    const code = "payload.push({ variable: 'a', value: 1 });\n";
    accountInfoMock.mockResolvedValue({ id: "dev-1", name: "Test", tags: [], payload_decoder: Buffer.from(code).toString("base64") });
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const tableSpy = vi.spyOn(console, "table").mockImplementation(() => undefined);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("dev-1", { environment: "dev", raw: false, json: false, tokens: false, payloadDecoderOut: "-" });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(stdoutSpy).toHaveBeenCalledWith(code);
    expect(tableSpy).not.toHaveBeenCalled();
    expect(accountParamListMock).not.toHaveBeenCalled();
  });

  // Device-token info returns payload_decoder too, so the token works where the id does.
  test("--payload-decoder-out - reads the parser of a device looked up by token", async () => {
    const code = "payload.push({ variable: 'b', value: 2 });\n";
    accountInfoMock.mockRejectedValue(new Error("not found"));
    deviceInfoMock.mockResolvedValue({ id: "dev-2", name: "By Token", tags: [], payload_decoder: Buffer.from(code).toString("base64") });
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const { deviceInfo } = await import("./device-info.js");
    await deviceInfo("some-token", { environment: "dev", raw: false, json: false, tokens: false, payloadDecoderOut: "-" });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(stdoutSpy).toHaveBeenCalledWith(code);
  });
});

describe("deviceInfo — not-found branch", () => {
  let stderrWrite: ReturnType<typeof vi.spyOn>;
  let exit: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    accountInfoMock.mockReset();
    deviceInfoMock.mockReset();
    stderrWrite = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`__exit:${code}`);
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("routes through errorHandler when both account and device lookups fail (exit 1, [ERROR] prefix, stderr)", async () => {
    accountInfoMock.mockRejectedValue(new Error("not found"));
    deviceInfoMock.mockRejectedValue(new Error("not found"));

    const { deviceInfo } = await import("./device-info.js");

    await expect(
      deviceInfo("missing-id", {
        environment: "dev",
        raw: false,
        json: false,
        tokens: false,
      }),
    ).rejects.toThrow("__exit:1");

    expect(exit).toHaveBeenCalledWith(1);
    expect(stderrWrite).toHaveBeenCalled();
    const errorCall = stderrWrite.mock.calls.find((c: unknown[]) => stripAnsi(String(c[0])).includes("[ERROR]"));
    expect(errorCall).toBeDefined();
    const output = stripAnsi(String(errorCall![0]));
    expect(output).toContain("[ERROR]");
    expect(output).toContain("missing-id");
  });
});
