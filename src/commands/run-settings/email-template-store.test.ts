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

describe("email template store", () => {
  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    successMSGMock.mockClear();
    writeStatusMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue({ email_templates: structuredClone(TEMPLATES) });
    resourcesInstance.run.edit.mockResolvedValue("TagoIO Run Successfully Updated");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("loadTemplates returns an empty object when TagoRUN has none", async () => {
    resourcesInstance.run.info.mockResolvedValue({});
    const { loadTemplates } = await import("./email-template-store.js");

    await expect(loadTemplates(resourcesInstance as never)).resolves.toEqual({});
  });

  test("saveTemplates writes only email_templates", async () => {
    const { saveTemplates } = await import("./email-template-store.js");
    await saveTemplates(resourcesInstance as never, TEMPLATES);

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ email_templates: TEMPLATES });
  });

  test("requireTemplate does not treat inherited names as templates", async () => {
    const { requireTemplate } = await import("./email-template-store.js");

    expect(() => requireTemplate({}, "toString")).toThrow(/not_found: .*Existing templates: none/);
  });

  test("readBodyFile refuses a directory instead of crashing", async () => {
    const { readBodyFile } = await import("./email-template-store.js");

    expect(() => readBodyFile(directory)).toThrow(/file_not_found: Not a file/);
  });

  test("readBodyFile returns the file unchanged", async () => {
    const { readBodyFile } = await import("./email-template-store.js");

    expect(readBodyFile(writeBody("<p>$name$</p>\n"))).toBe("<p>$name$</p>\n");
  });
});
