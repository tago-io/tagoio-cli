import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

const directory = mkdtempSync(join(tmpdir(), "run-email-template-"));

function writeBody(content: string): string {
  const path = join(directory, `body-${Math.random().toString(36).slice(2)}.md`);
  writeFileSync(path, content);
  return path;
}

describe("runEmailTemplateTest", () => {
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

  test("sends the saved subject and body", async () => {
    resourcesInstance.run.emailTest.mockResolvedValue("E-mail sent to owner@example.com");
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");
    await runEmailTemplateTest("password_recover", {});

    expect(resourcesInstance.run.emailTest).toHaveBeenCalledWith({ subject: "Password Recovery", body: "<p>reset</p>" });
    expect(successMSGMock).toHaveBeenCalledWith("E-mail sent to owner@example.com");
  });

  test("--subject and --file override the saved template, which is not changed", async () => {
    resourcesInstance.run.emailTest.mockResolvedValue("sent");
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");
    await runEmailTemplateTest("password_recover", { subject: "Draft", file: writeBody("<p>draft</p>"), json: true });

    expect(resourcesInstance.run.emailTest).toHaveBeenCalledWith({ subject: "Draft", body: "<p>draft</p>" });
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ sent: true, message: "sent" });
  });

  test("without a key, both flags are sent and no template is read", async () => {
    resourcesInstance.run.emailTest.mockResolvedValue("sent");
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");
    await runEmailTemplateTest(undefined, { subject: "Hello", file: writeBody("<p>hello</p>") });

    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
    expect(resourcesInstance.run.emailTest).toHaveBeenCalledWith({ subject: "Hello", body: "<p>hello</p>" });
  });

  test("without a key, a missing flag is refused", async () => {
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");

    await expect(runEmailTemplateTest(undefined, { subject: "Hello" })).rejects.toThrow(/missing_input/);
  });

  test("an empty --subject is refused before any API call, with or without a key", async () => {
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");

    await expect(runEmailTemplateTest(undefined, { subject: "", file: writeBody("b") })).rejects.toThrow(/invalid_subject: --subject cannot be empty/);
    await expect(runEmailTemplateTest("password_recover", { subject: " " })).rejects.toThrow(/invalid_subject/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a saved template with no subject asks for --subject", async () => {
    resourcesInstance.run.info.mockResolvedValue({ email_templates: { bare: { value: "<p>x</p>" } } });
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");

    await expect(runEmailTemplateTest("bare", {})).rejects.toThrow(/missing_input: .*--subject/);
  });

  test("an API refusal becomes send_failed", async () => {
    resourcesInstance.run.emailTest.mockRejectedValue(new Error("No email integration"));
    const { runEmailTemplateTest } = await import("./run-email-template-test.js");

    await expect(runEmailTemplateTest("password_recover", { json: true })).rejects.toThrow(/^json:send_failed:.*No email integration/);
  });
});
