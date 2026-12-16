import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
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
  successMSG: vi.fn(),
  infoMSG: infoMSGMock,
  writeStatus: writeStatusMock,
}));

/** Probed: `url` comes without a scheme, `profile` names the profile, and an unset sign-in logo is null. */
const RUN = {
  profile: "p1",
  logo: "https://api.us-e1.tago.io/file/p1/run/logo.svg",
  signup_logo: null,
  favicon: "",
  url: "p1.us-e1.tago.run",
  name: "My TagoRUN",
  sub_title: "It runs on TagoIO",
  signup_method: "default",
  active: true,
  anonymous_token: "secret",
};

describe("runInfo", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig());
    infoMSGMock.mockClear();
    writeStatusMock.mockClear();
    resourcesInstance.run.info.mockResolvedValue(RUN);
    resourcesInstance.run.getCustomDomain.mockRejectedValue("Custom Domain not configured yet");
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("--json gives the URL with https and no custom domain when none is set", async () => {
    const { runInfo } = await import("./run-info.js");
    await runInfo({ json: true });

    expect(resourcesInstance.run.getCustomDomain).toHaveBeenCalledWith("p1");
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      name: "My TagoRUN",
      sub_title: "It runs on TagoIO",
      url: "https://p1.us-e1.tago.run",
      custom_domain: null,
      active: true,
      signup_method: "default",
      logo: "https://api.us-e1.tago.io/file/p1/run/logo.svg",
      signin_logo: "",
      favicon: "",
    });
  });

  test("a reworded not-configured message still means no custom domain, without a warning", async () => {
    resourcesInstance.run.getCustomDomain.mockRejectedValue("Custom domain is not configured");
    const { runInfo } = await import("./run-info.js");
    await runInfo({ json: true });

    expect(writeStatusMock).not.toHaveBeenCalled();
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toMatchObject({ custom_domain: null });
  });

  test("a custom domain is joined from subdomain and domain", async () => {
    resourcesInstance.run.getCustomDomain.mockResolvedValue({ subdomain: "portal", domain: "acme.com", active: false });
    const { runInfo } = await import("./run-info.js");
    await runInfo({});

    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(writeStatusMock).toHaveBeenCalledWith("  custom domain  https://portal.acme.com (DNS not verified yet)");
  });

  test("another custom domain error is reported on stderr and the rest still prints", async () => {
    resourcesInstance.run.getCustomDomain.mockRejectedValue("Authorization denied");
    const { runInfo } = await import("./run-info.js");
    await runInfo({ json: true });

    expect(writeStatusMock).toHaveBeenCalledWith("Could not read the TagoRUN custom domain: Authorization denied");
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toMatchObject({ name: expect.any(String), custom_domain: null });
  });
});
