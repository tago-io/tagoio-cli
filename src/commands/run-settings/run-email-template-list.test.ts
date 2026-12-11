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

describe("runEmailTemplateList", () => {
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

  test("--json prints key and subject only", async () => {
    const { runEmailTemplateList } = await import("./run-email-template-list.js");
    await runEmailTemplateList({ json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual([
      { key: "password_recover", subject: "Password Recovery" },
      { key: "welcome_actived", subject: "Your account was activated!" },
    ]);
  });

  test("the human view goes to stderr", async () => {
    const { runEmailTemplateList } = await import("./run-email-template-list.js");
    await runEmailTemplateList({});

    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(writeStatusMock).toHaveBeenCalledWith("  password_recover  Password Recovery");
  });

  test("TagoRUN without templates prints an empty list", async () => {
    resourcesInstance.run.info.mockResolvedValue({});
    const { runEmailTemplateList } = await import("./run-email-template-list.js");
    await runEmailTemplateList({ json: true });

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual([]);
  });

  test("fails when the environment is missing", async () => {
    getEnvironmentConfigMock.mockReturnValue(undefined);
    const { runEmailTemplateList } = await import("./run-email-template-list.js");

    await expect(runEmailTemplateList({ json: true })).rejects.toThrow(/^json:env_not_found/);
  });
});
