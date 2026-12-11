import prompts from "prompts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";
import { resetInjectedPrompts } from "../../test-utils/reset-prompts.js";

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

describe("runEmailTemplateDelete", () => {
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
    resetInjectedPrompts();
  });

  test("sends every other template back, since the API replaces them all", async () => {
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");
    await runEmailTemplateDelete("password_recover", { yes: true, json: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ email_templates: { welcome_actived: TEMPLATES.welcome_actived } });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ key: "password_recover", deleted: true });
  });

  test("--silent deletes without prompting", async () => {
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");
    await runEmailTemplateDelete("password_recover", { silent: true });

    expect(resourcesInstance.run.edit).toHaveBeenCalledTimes(1);
    // No prompt, no wait: one read is enough.
    expect(resourcesInstance.run.info).toHaveBeenCalledTimes(1);
  });

  test("--json without -y fails before any API request", async () => {
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");

    await expect(runEmailTemplateDelete("password_recover", { json: true })).rejects.toThrow(/^json:confirmation_required/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  /** A template edited in Admin while the prompt was open must keep that edit. */
  test("reads the templates again after the confirmation", async () => {
    const editedMeanwhile = { ...TEMPLATES, welcome_actived: { subject: "Edited in Admin", value: "<p>new</p>" } };
    resourcesInstance.run.info
      .mockResolvedValueOnce({ email_templates: structuredClone(TEMPLATES) })
      .mockResolvedValueOnce({ email_templates: structuredClone(editedMeanwhile) });
    prompts.inject([true]);
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");
    await runEmailTemplateDelete("password_recover", {});

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ email_templates: { welcome_actived: editedMeanwhile.welcome_actived } });
  });

  test("an unknown key fails before the confirmation", async () => {
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");

    await expect(runEmailTemplateDelete("nope", {})).rejects.toThrow(/not_found/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("declining the confirmation saves nothing", async () => {
    prompts.inject([false]);
    const { runEmailTemplateDelete } = await import("./run-email-template-delete.js");
    await runEmailTemplateDelete("password_recover", {});

    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  /** --json output cannot be restored by any command; the body file can, with edit --create. */
  test("the confirmation shows the subject and how to keep a restorable copy", async () => {
    const { buildDeleteMessage } = await import("./run-email-template-delete.js");

    const message = buildDeleteMessage("battery_alert", { subject: "Low battery", value: "..." });
    expect(message).toContain('(subject: "Low battery")');
    expect(message).toContain("run-email-template-info battery_alert --body > battery_alert.md");
    expect(message).toContain("--create");
  });
});
