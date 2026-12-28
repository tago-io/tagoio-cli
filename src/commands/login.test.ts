import prompts from "prompts";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { resetInjectedPrompts } from "../test-utils/reset-prompts.js";

const writeTokenMock = vi.fn();
const errorHandlerMock = vi.fn((str: unknown) => {
  throw new Error(String(str));
});
const successMSGMock = vi.fn();
const accountLoginMock = vi.fn();
const accountTokenCreateMock = vi.fn();
const accountRequestLoginPINCodeMock = vi.fn();
const getConfigFileMock = vi.fn();

const EU = { api: "https://api.eu-w1.tago.io", sse: "https://sse.eu-w1.tago.io/events" };

vi.mock("@tago-io/sdk", () => ({
  Account: Object.assign(
    function Account() {
      return {};
    },
    {
      login: (...args: unknown[]) => accountLoginMock(...args),
      tokenCreate: (...args: unknown[]) => accountTokenCreateMock(...args),
      requestLoginPINCode: (...args: unknown[]) => accountRequestLoginPINCodeMock(...args),
    },
  ),
  regionsDefinition: { "eu-w1": EU, "us-e1": { api: "https://api.tago.io", sse: "https://sse.tago.io/events" } },
}));

vi.mock("../lib/config-file.js", () => ({
  getConfigFile: () => getConfigFileMock(),
}));

vi.mock("../lib/token.js", () => ({
  writeToken: writeTokenMock,
}));

vi.mock("../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  highlightMSG: (s: string) => s,
  successMSG: successMSGMock,
}));

vi.mock("../lib/resolve-scope.js", () => ({
  resolveScope: () => ({
    scope: "local" as const,
    root: "/repo",
    configPath: "/repo/tagoconfig.json",
    envFilePath: "/repo/.tagoio/personal.env",
    configExists: true,
  }),
  setScopeOverride: vi.fn(),
  globalConfigDir: () => "/home/user/.config/tagoio",
}));

vi.mock("../lib/scope-notice.js", () => ({
  printScopeBanner: vi.fn(),
}));

vi.mock("../lib/add-https-to-url.js", () => ({
  addHttpsToUrl: (url: string) => url,
}));

describe("tagoLogin", () => {
  beforeEach(() => {
    writeTokenMock.mockReset();
    errorHandlerMock.mockClear();
    successMSGMock.mockClear();
    accountLoginMock.mockReset();
    accountTokenCreateMock.mockReset();
    accountRequestLoginPINCodeMock.mockReset();
    getConfigFileMock.mockReset().mockReturnValue({});
    resetInjectedPrompts();
  });

  test("writes the provided token directly without prompting for credentials", async () => {
    prompts.inject([false]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { token: "custom-token" });

    expect(writeTokenMock).toHaveBeenCalledWith("custom-token", "prod");
    expect(successMSGMock).toHaveBeenCalled();
    expect(accountLoginMock).not.toHaveBeenCalled();
  });

  test("returns early when the user cancels the email prompt", async () => {
    prompts.inject([false, ""]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", {});

    expect(accountLoginMock).not.toHaveBeenCalled();
    expect(writeTokenMock).not.toHaveBeenCalled();
  });

  test("returns early when the user cancels the password prompt", async () => {
    prompts.inject([false, ""]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { email: "user@example.com" });

    expect(accountLoginMock).not.toHaveBeenCalled();
    expect(writeTokenMock).not.toHaveBeenCalled();
  });

  test("logs in with email/password and writes the generated token", async () => {
    accountLoginMock.mockResolvedValue({
      profiles: [{ id: "p-1", name: "Primary" }],
    });
    accountTokenCreateMock.mockResolvedValue({ token: "new-token" });
    prompts.inject([false, "p-1"]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { email: "user@example.com", password: "pw" });

    // No --region and no TagoDeploy endpoint: the SDK default, which honors an exported TAGOIO_API.
    expect(accountLoginMock).toHaveBeenCalledWith({ email: "user@example.com", password: "pw" }, undefined);
    expect(accountTokenCreateMock).toHaveBeenCalled();
    expect(writeTokenMock).toHaveBeenCalledWith("new-token", "prod");
    expect(successMSGMock).toHaveBeenCalled();
  });

  test("returns silently when tokenCreate fails", async () => {
    accountLoginMock.mockResolvedValue({
      profiles: [{ id: "p-1", name: "Primary" }],
    });
    accountTokenCreateMock.mockResolvedValue(undefined);
    prompts.inject([false, "p-1"]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { email: "user@example.com", password: "pw" });

    expect(writeTokenMock).not.toHaveBeenCalled();
  });

  test("falls back to the OTP flow when login throws with otp_enabled", async () => {
    // First Account.login throws a JSON string with otp_enabled; handleOTPLogin re-calls with pin
    const otpErr = JSON.stringify({ otp_enabled: true, otp_autosend: "sms" });
    accountLoginMock
      .mockImplementationOnce(async () => {
        throw otpErr;
      })
      .mockResolvedValueOnce({ profiles: [{ id: "p-otp", name: "OTP" }] });
    accountRequestLoginPINCodeMock.mockResolvedValue(undefined);
    accountTokenCreateMock.mockResolvedValue({ token: "otp-token" });
    // Prompts injected in order: getTagoDeployURL(confirm=false), pin code text, profile choice
    prompts.inject([false, "123456", "p-otp"]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { email: "user@example.com", password: "pw" });

    expect(accountRequestLoginPINCodeMock).toHaveBeenCalled();
    expect(writeTokenMock).toHaveBeenCalledWith("otp-token", "prod");
  });

  test("handleOTPLogin skips the PIN request when using the authenticator app", async () => {
    const otpErr = JSON.stringify({ otp_enabled: true, otp_autosend: "authenticator" });
    accountLoginMock
      .mockImplementationOnce(async () => {
        throw otpErr;
      })
      .mockResolvedValueOnce({ profiles: [{ id: "p-auth", name: "Auth" }] });
    accountTokenCreateMock.mockResolvedValue({ token: "auth-token" });
    // authenticator path does not call requestLoginPINCode
    prompts.inject([false, "654321", "p-auth"]);

    const { tagoLogin } = await import("./login.js");
    await tagoLogin("prod", { email: "user@example.com", password: "pw" });

    expect(accountRequestLoginPINCodeMock).not.toHaveBeenCalled();
    expect(writeTokenMock).toHaveBeenCalledWith("auth-token", "prod");
  });

  describe("--region", () => {
    const authenticatorLogin = (profileID: string) => {
      const otpErr = JSON.stringify({ otp_enabled: true, otp_autosend: "authenticator" });
      accountLoginMock
        .mockImplementationOnce(async () => {
          throw otpErr;
        })
        .mockResolvedValueOnce({ profiles: [{ id: profileID, name: "Shared" }] });
      accountTokenCreateMock.mockResolvedValue({ token: "eu-token" });
    };

    test("eu sends the login, the authenticator PIN and the token request to Europe, without the TagoDeploy question", async () => {
      getConfigFileMock.mockReturnValue({ devEU: { tagoAPIURL: EU.api, tagoSSEURL: EU.sse } });
      authenticatorLogin("p-eu");
      // Only the PIN and the profile: a TagoDeploy question would take "123456" as its answer.
      prompts.inject(["123456", "p-eu"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("devEU", { email: "user@example.com", password: "pw", region: "eu" });

      expect(accountLoginMock).toHaveBeenNthCalledWith(1, { email: "user@example.com", password: "pw" }, EU);
      expect(accountLoginMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ otp_type: "authenticator", pin_code: "123456" }), EU);
      expect(accountTokenCreateMock).toHaveBeenCalledWith(expect.objectContaining({ profile_id: "p-eu", pin_code: "123456" }), EU);
      expect(writeTokenMock).toHaveBeenCalledWith("eu-token", "devEU");
    });

    test("eu sends the emailed PIN request to Europe too", async () => {
      getConfigFileMock.mockReturnValue({ devEU: { tagoAPIURL: EU.api, tagoSSEURL: EU.sse } });
      const otpErr = JSON.stringify({ otp_enabled: true, otp_autosend: "email" });
      accountLoginMock
        .mockImplementationOnce(async () => {
          throw otpErr;
        })
        .mockResolvedValueOnce({ profiles: [{ id: "p-eu", name: "Shared" }] });
      accountTokenCreateMock.mockResolvedValue({ token: "eu-token" });
      accountRequestLoginPINCodeMock.mockResolvedValue(undefined);
      prompts.inject(["123456", "p-eu"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("devEU", { email: "user@example.com", password: "pw", region: "eu" });

      expect(accountRequestLoginPINCodeMock).toHaveBeenCalledWith({ email: "user@example.com", password: "pw" }, "email", EU);
    });

    test("us logs in to us-e1 without the TagoDeploy question", async () => {
      accountLoginMock.mockResolvedValue({ profiles: [{ id: "p-1", name: "Primary" }] });
      accountTokenCreateMock.mockResolvedValue({ token: "us-token" });
      prompts.inject(["p-1"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("prod", { email: "user@example.com", password: "pw", region: "us" });

      expect(accountLoginMock).toHaveBeenCalledWith({ email: "user@example.com", password: "pw" }, "us-e1");
      expect(accountTokenCreateMock).toHaveBeenCalledWith(expect.objectContaining({ profile_id: "p-1" }), "us-e1");
    });

    test("an unknown region fails before any question or request", async () => {
      const { tagoLogin } = await import("./login.js");

      await expect(tagoLogin("prod", { email: "user@example.com", password: "pw", region: "br" })).rejects.toThrow(
        'Invalid --region "br". Use one of: us, eu.',
      );
      expect(accountLoginMock).not.toHaveBeenCalled();
    });

    test("an environment set up for Europe logs in there with no flag and no question", async () => {
      getConfigFileMock.mockReturnValue({ devEU: { tagoAPIURL: EU.api, tagoSSEURL: EU.sse } });
      authenticatorLogin("p-eu");
      prompts.inject(["123456", "p-eu"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("devEU", { email: "user@example.com", password: "pw" });

      expect(accountLoginMock).toHaveBeenNthCalledWith(1, { email: "user@example.com", password: "pw" }, EU);
      expect(accountTokenCreateMock).toHaveBeenCalledWith(expect.anything(), EU);
    });

    test("a region other than the environment's fails and names the init command", async () => {
      getConfigFileMock.mockReturnValue({ devEU: { tagoAPIURL: `${EU.api}/`, tagoSSEURL: EU.sse } });
      const { tagoLogin } = await import("./login.js");

      await expect(tagoLogin("devEU", { email: "user@example.com", password: "pw", region: "us" })).rejects.toThrow(
        "Environment devEU is set up for https://api.eu-w1.tago.io/. To use --region us, run: tagoio init devEU --region us",
      );
      expect(accountLoginMock).not.toHaveBeenCalled();
    });

    test("a region with no environment in tagoconfig.json yet fails and names the init command", async () => {
      const { tagoLogin } = await import("./login.js");

      await expect(tagoLogin("devEU", { email: "user@example.com", password: "pw", region: "eu" })).rejects.toThrow(
        "Environment devEU is not in tagoconfig.json yet. To use --region eu, run: tagoio init devEU --region eu",
      );
      expect(accountLoginMock).not.toHaveBeenCalled();
    });

    test("us passes for an environment that stores api.tago.io explicitly", async () => {
      getConfigFileMock.mockReturnValue({ dev: { tagoAPIURL: "https://api.tago.io", tagoSSEURL: "https://sse.tago.io" } });
      accountLoginMock.mockResolvedValue({ profiles: [{ id: "p-1", name: "Primary" }] });
      accountTokenCreateMock.mockResolvedValue({ token: "us-token" });
      prompts.inject(["p-1"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("dev", { email: "user@example.com", password: "pw", region: "us" });

      expect(writeTokenMock).toHaveBeenCalledWith("us-token", "dev");
    });

    test("a TagoDeploy endpoint typed at the question reaches every call", async () => {
      authenticatorLogin("p-td");
      const deploy = { api: "https://api.acme.tagoio.net", sse: "https://sse.acme.tagoio.net/events" };
      prompts.inject([true, deploy.api, "https://sse.acme.tagoio.net", "123456", "p-td"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("prod", { email: "user@example.com", password: "pw" });

      expect(accountLoginMock).toHaveBeenNthCalledWith(1, expect.anything(), deploy);
      expect(accountLoginMock).toHaveBeenNthCalledWith(2, expect.anything(), deploy);
      expect(accountTokenCreateMock).toHaveBeenCalledWith(expect.anything(), deploy);
    });

    test("the environment's own region passes, even with a trailing slash stored", async () => {
      getConfigFileMock.mockReturnValue({ devEU: { tagoAPIURL: `${EU.api}/`, tagoSSEURL: EU.sse } });
      authenticatorLogin("p-eu");
      prompts.inject(["123456", "p-eu"]);

      const { tagoLogin } = await import("./login.js");
      await tagoLogin("devEU", { email: "user@example.com", password: "pw", region: "eu" });

      expect(writeTokenMock).toHaveBeenCalledWith("eu-token", "devEU");
    });
  });

  test("routes through errorHandler when login throws a non-otp error", async () => {
    accountLoginMock.mockImplementationOnce(async () => {
      throw new Error("bad credentials");
    });
    prompts.inject([false]);

    const { tagoLogin } = await import("./login.js");
    await expect(tagoLogin("prod", { email: "user@example.com", password: "pw" })).rejects.toThrow(/bad credentials/);
  });
});

describe("getTagoDeployURL", () => {
  beforeEach(() => {
    resetInjectedPrompts();
  });

  test("returns undefined when the user declines the deploy URL question", async () => {
    prompts.inject([false]);

    const { getTagoDeployURL } = await import("./login.js");
    const result = await getTagoDeployURL();
    expect(result).toBeUndefined();
  });

  test("returns the deploy URLs when provided", async () => {
    prompts.inject([true, "https://api.custom.tago.io", "https://sse.custom.tago.io"]);

    const { getTagoDeployURL } = await import("./login.js");
    const result = await getTagoDeployURL();
    expect(result?.urlAPI).toBe("https://api.custom.tago.io");
    expect(result?.urlSSE).toContain("sse.custom.tago.io");
  });

  /** The login passes the region to each call; a process-wide variable would also redirect later SDK calls. */
  test("leaves TAGOIO_API and TAGOIO_SSE unset", async () => {
    delete process.env.TAGOIO_API;
    delete process.env.TAGOIO_SSE;
    prompts.inject([true, "https://api.custom.tago.io", "https://sse.custom.tago.io"]);

    const { getTagoDeployURL } = await import("./login.js");
    await getTagoDeployURL();
    expect(process.env.TAGOIO_API).toBeUndefined();
    expect(process.env.TAGOIO_SSE).toBeUndefined();
  });

  test("returns undefined when the API URL prompt is cancelled", async () => {
    prompts.inject([true, ""]);

    const { getTagoDeployURL } = await import("./login.js");
    const result = await getTagoDeployURL();
    expect(result).toBeUndefined();
  });

  test("derives the SSE URL from the API URL when SSE is not provided", async () => {
    prompts.inject([true, "https://api.custom.tago.io", ""]);

    const { getTagoDeployURL } = await import("./login.js");
    const result = await getTagoDeployURL();
    expect(result?.urlAPI).toBe("https://api.custom.tago.io");
    expect(result?.urlSSE).toContain("sse.custom.tago.io");
  });
});
