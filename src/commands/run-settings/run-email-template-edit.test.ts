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

describe("runEmailTemplateEdit", () => {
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

  test("changing the subject sends every template back, the others unchanged", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");
    await runEmailTemplateEdit("password_recover", { subject: "Reset your password" });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({
      email_templates: {
        password_recover: { subject: "Reset your password", value: "<p>reset</p>" },
        welcome_actived: TEMPLATES.welcome_actived,
      },
    });
  });

  test("--file replaces the body and keeps the subject", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");
    await runEmailTemplateEdit("password_recover", { file: writeBody("<h1>new</h1>") });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.email_templates.password_recover).toEqual({ subject: "Password Recovery", value: "<h1>new</h1>" });
  });

  /** A typo must not add a template nobody uses. */
  test("an unknown key without --create fails and lists the existing keys", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("password_recovr", { subject: "x" })).rejects.toThrow(/not_found: .*password_recover, welcome_actived/);
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("--create adds a new key next to the existing ones", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");
    await runEmailTemplateEdit("battery_alert", { create: true, subject: "Low battery", file: writeBody("<p>low</p>"), json: true });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(Object.keys(patch.email_templates)).toEqual(["password_recover", "welcome_actived", "battery_alert"]);
    expect(patch.email_templates.battery_alert).toEqual({ subject: "Low battery", value: "<p>low</p>" });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ key: "battery_alert", created: true });
  });

  test("fields this CLI does not know survive an edit", async () => {
    resourcesInstance.run.info.mockResolvedValue({ email_templates: { password_recover: { subject: "s", value: "v", locale: "en" } } });
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");
    await runEmailTemplateEdit("password_recover", { subject: "new" });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(patch.email_templates.password_recover).toEqual({ subject: "new", value: "v", locale: "en" });
  });

  /** A plain assignment to "__proto__" would set the prototype, and the template would never be sent. */
  test("a __proto__ key is sent as a template", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");
    await runEmailTemplateEdit("__proto__", { create: true, subject: "s", file: writeBody("b") });

    const [patch] = resourcesInstance.run.edit.mock.calls[0];
    expect(JSON.parse(JSON.stringify(patch)).email_templates.__proto__).toEqual({ subject: "s", value: "b" });
  });

  test("an empty --subject is refused", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("password_recover", { subject: "  " })).rejects.toThrow(/invalid_subject/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("--create on an existing key fails with already_exists", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("password_recover", { create: true, subject: "x", file: writeBody("<p>x</p>") })).rejects.toThrow(/already_exists/);
  });

  test("--create needs both --subject and --file", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("battery_alert", { create: true, subject: "x" })).rejects.toThrow(/missing_input: --create needs/);
  });

  test("nothing to change fails before any API call", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("password_recover", { json: true })).rejects.toThrow(/^json:no_changes/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });

  test("a missing or empty file fails before any API call", async () => {
    const { runEmailTemplateEdit } = await import("./run-email-template-edit.js");

    await expect(runEmailTemplateEdit("password_recover", { file: join(directory, "nope.md") })).rejects.toThrow(/file_not_found/);
    await expect(runEmailTemplateEdit("password_recover", { file: writeBody("  \n") })).rejects.toThrow(/empty_file/);
    expect(resourcesInstance.run.info).not.toHaveBeenCalled();
  });
});
