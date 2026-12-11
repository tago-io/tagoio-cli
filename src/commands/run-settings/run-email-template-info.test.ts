import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const successMSGMock = vi.fn();
const writeStatusMock = vi.fn();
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
vi.mock("../../lib/config-file.js", () => ({ getEnvironmentConfig: getEnvironmentConfigMock }));
vi.mock("../../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: successMSGMock,
  infoMSG: vi.fn(),
  writeStatus: writeStatusMock,
}));

const TEMPLATES = {
  password_recover: { subject: "Password Recovery", value: "<p>reset</p>" },
  welcome_actived: { subject: "Your account was activated!", value: "<p>hi</p>" },
};

describe("runEmailTemplateInfo", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    successMSGMock.mockClear();
    writeStatusMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ email_templates: structuredClone(TEMPLATES) });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("--body writes the body exactly as stored, with nothing added", async () => {
    const { runEmailTemplateInfo } = await import("./run-email-template-info.js");
    await runEmailTemplateInfo("password_recover", { body: true });

    expect(stdoutSpy.mock.calls.map((call: unknown[]) => String(call[0])).join("")).toBe("<p>reset</p>");
  });

  test("--json returns key, subject and value", async () => {
    const { runEmailTemplateInfo } = await import("./run-email-template-info.js");
    await runEmailTemplateInfo("password_recover", { json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ key: "password_recover", subject: "Password Recovery", value: "<p>reset</p>" });
  });

  test("an unknown key lists the existing ones", async () => {
    const { runEmailTemplateInfo } = await import("./run-email-template-info.js");

    await expect(runEmailTemplateInfo("password_recovr", {})).rejects.toThrow(/not_found: .*password_recover, welcome_actived/);
  });

  test("--body and --json together are refused", async () => {
    const { runEmailTemplateInfo } = await import("./run-email-template-info.js");

    await expect(runEmailTemplateInfo("password_recover", { body: true, json: true })).rejects.toThrow(/^json:conflicting_flags/);
  });

  test("the key is required", async () => {
    const { runEmailTemplateInfo } = await import("./run-email-template-info.js");

    await expect(runEmailTemplateInfo(undefined, {})).rejects.toThrow(/missing_input: .*key/);
  });
});
