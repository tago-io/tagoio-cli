import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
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
  successMSG: vi.fn(),
  infoMSG: vi.fn(),
  writeStatus: vi.fn(),
}));

const { runEdit } = await import("./run-edit.js");

const UPLOADED = "https://api.us-e1.tago.io/file/p1/run/logo.png";

describe("runEdit", () => {
  let folder: string;
  let logoFile: string;
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "run-edit-"));
    logoFile = join(folder, "logo.png");
    writeFileSync(logoFile, "png-bytes");
    resourcesInstance = makeAccount();
    resourcesInstance.files.uploadFile.mockResolvedValue({ file: UPLOADED });
    resourcesInstance.run.edit.mockResolvedValue("updated");
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  test("sends only the name when only --name is given", async () => {
    await runEdit({ name: "Acme Monitoring" });

    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ name: "Acme Monitoring" });
    expect(resourcesInstance.files.uploadFile).not.toHaveBeenCalled();
  });

  test("uploads a local image to run/ in Files and stores the URL Files returns", async () => {
    await runEdit({ logo: logoFile, json: true });

    const [content, remotePath, uploadOptions] = resourcesInstance.files.uploadFile.mock.calls[0];
    expect(content).toEqual(Buffer.from("png-bytes"));
    expect(remotePath).toMatch(/^run\/logo-[0-9a-f]{8}\.png$/);
    expect(uploadOptions).toEqual({ isPublic: false, contentType: "image/png" });
    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ logo: UPLOADED });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ logo: UPLOADED });
  });

  test("stores a URL as is, writes --signin-logo to signup_logo and clears with an empty value", async () => {
    await runEdit({ signinLogo: "https://acme.com/logo.svg", favicon: "", json: true });

    expect(resourcesInstance.files.uploadFile).not.toHaveBeenCalled();
    expect(resourcesInstance.run.edit).toHaveBeenCalledWith({ signup_logo: "https://acme.com/logo.svg", favicon: "" });
    // Named as run-info names it, so one command's output feeds the other.
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({ signin_logo: "https://acme.com/logo.svg", favicon: "" });
  });

  test("two files of the same name in different folders get different upload paths", async () => {
    const other = join(folder, "other");
    mkdirSync(other);
    writeFileSync(join(other, "logo.png"), "other-bytes");

    await runEdit({ logo: logoFile, signinLogo: join(other, "logo.png") });

    const paths = resourcesInstance.files.uploadFile.mock.calls.map((call: unknown[]) => call[1]);
    expect(new Set(paths).size).toBe(2);
  });

  test("fails with no_changes when no flag is given", async () => {
    await expect(runEdit({ json: true })).rejects.toThrow("json:no_changes:");
  });

  test.each([
    ["a missing file", () => join(folder, "missing.png"), "file_not_found"],
    ["a format TagoRUN does not show", () => join(folder, "logo.bmp"), "invalid_image"],
    ["text in place of an image", () => "Acme Monitoring", "invalid_image"],
  ])("%s fails before anything is uploaded or saved", async (_label, source, code) => {
    writeFileSync(join(folder, "logo.bmp"), "bmp");

    await expect(runEdit({ logo: logoFile, favicon: source(), json: true })).rejects.toThrow(`json:${code}:`);
    expect(resourcesInstance.files.uploadFile).not.toHaveBeenCalled();
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });

  test("says text is not accepted only for a source with no extension", async () => {
    writeFileSync(join(folder, "logo.bmp"), "bmp");

    await expect(runEdit({ logo: "Acme Monitoring", json: true })).rejects.toThrow(/Text is not accepted/);
    await expect(runEdit({ logo: join(folder, "logo.bmp"), json: true })).rejects.not.toThrow(/Text is not accepted/);
  });

  test("a failed upload fails with upload_failed and saves nothing", async () => {
    resourcesInstance.files.uploadFile.mockRejectedValue("Authorization Denied");

    await expect(runEdit({ logo: logoFile, json: true })).rejects.toThrow("json:upload_failed:");
    expect(resourcesInstance.run.edit).not.toHaveBeenCalled();
  });
});
