import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { makeEnvironmentConfig } from "../../test-utils/mock-config.js";
import { makeAccount } from "../../test-utils/mock-sdk.js";

const getEnvironmentConfigMock = vi.fn();
const infoMSGMock = vi.fn();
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
vi.mock("../../lib/config-file.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/config-file.js")>()),
  getEnvironmentConfig: getEnvironmentConfigMock,
}));
vi.mock("../../lib/messages.js", () => ({
  errorHandler: errorHandlerMock,
  errorHandlerJSON: errorHandlerJSONMock,
  successMSG: vi.fn(),
  infoMSG: infoMSGMock,
  writeStatus: vi.fn(),
}));

const A = "62151835435d540010b768c4";
const PROFILE_TOKEN = "profile-token-secret";
const RUN_USER_TOKEN = "run-user-token-secret";

describe("analysisEndpointCall", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let fetchMock: ReturnType<typeof vi.fn>;

  const sentRequest = () => fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
  const written = () => stdoutSpy.mock.calls.map(([chunk]: unknown[]) => String(chunk)).join("");

  beforeEach(() => {
    resourcesInstance = makeAccount();
    getEnvironmentConfigMock.mockReset().mockReturnValue(makeEnvironmentConfig({ profileToken: PROFILE_TOKEN }));
    infoMSGMock.mockClear();
    resourcesInstance.run.loginAsUser.mockResolvedValue({ token: RUN_USER_TOKEN, run_user: "u1" });
    fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200, headers: { "x-trace": "abc" } }));
    vi.stubGlobal("fetch", fetchMock);
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  test("calls the route with the profile token and prints the body to stdout", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "orders/list", { query: ["page=2", "tag=a", "tag=b"] });

    const [url, init] = sentRequest();
    expect(url).toBe(`https://api.us-e1.tago.io/endpoint/${A}/orders/list?page=2&tag=a&tag=b`);
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ token: PROFILE_TOKEN });
    expect(written()).toBe('{"ok":true}\n');
    expect(infoMSGMock).toHaveBeenCalledWith("HTTP 200");
  });

  test("a JSON body goes out as application/json", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "/orders", { method: "post", body: '{"qty":3}' });

    const [, init] = sentRequest();
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"qty":3}');
    expect(init.headers["content-type"]).toBe("application/json");
  });

  test("--as signs in as the Run user for a short session and sends that token", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, undefined, { as: "u1" });

    expect(resourcesInstance.run.loginAsUser).toHaveBeenCalledWith("u1", { expire_time: "5 minutes" });
    const [url, init] = sentRequest();
    expect(url).toBe(`https://api.us-e1.tago.io/endpoint/${A}`);
    expect(init.headers.token).toBe(RUN_USER_TOKEN);
  });

  test("--json returns status, headers and the parsed body, and no token", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "x", { json: true, as: "u1" });

    expect(JSON.parse(written())).toEqual({ status: 200, headers: expect.objectContaining({ "x-trace": "abc" }), body: { ok: true } });
    expect(written()).not.toContain(RUN_USER_TOKEN);
    expect(written()).not.toContain(PROFILE_TOKEN);
  });

  /** Probed: a Run user without call_endpoint gets 404, and no token gets 401. */
  test("an error status still prints the body and exits 1", async () => {
    fetchMock.mockResolvedValue(new Response('{"message":"Endpoint can\'t be found"}', { status: 404 }));
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "x", {});

    expect(written()).toContain("Endpoint can't be found");
    expect(infoMSGMock).toHaveBeenCalledWith("HTTP 404");
    expect(process.exitCode).toBe(1);
  });

  test("a query string in the path is kept and --query adds to it", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "/orders?page=2", { query: ["tag=a"] });

    expect(sentRequest()[0]).toBe(`https://api.us-e1.tago.io/endpoint/${A}/orders?page=2&tag=a`);
  });

  test("a response body that cannot be read fails with request_failed", async () => {
    const broken = new Response("x", { status: 200 });
    vi.spyOn(broken, "text").mockRejectedValue(new Error("connection reset"));
    fetchMock.mockResolvedValue(broken);
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");

    await expect(analysisEndpointCall(A, "x", { json: true })).rejects.toThrow("json:request_failed:Failed to read the Endpoint response: connection reset");
  });

  test.each(["/../../device/62151835435d540010b768c4", "%2e%2e/%2e%2e/account", "a/../../.."])(
    "a path that leaves the Endpoint (%s) fails before any request or sign-in",
    async (path) => {
      const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
      await expect(analysisEndpointCall(A, path, { json: true, as: "u1", method: "DELETE" })).rejects.toThrow("json:invalid_path:");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(resourcesInstance.run.loginAsUser).not.toHaveBeenCalled();
    },
  );

  test("a dot segment that stays inside the Endpoint is allowed", async () => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");
    await analysisEndpointCall(A, "orders/../items", {});

    expect(sentRequest()[0]).toBe(`https://api.us-e1.tago.io/endpoint/${A}/items`);
  });

  test("a refused Run user sign-in fails with login_failed", async () => {
    resourcesInstance.run.loginAsUser.mockRejectedValue("Authorization denied");
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");

    await expect(analysisEndpointCall(A, "x", { as: "u1", json: true })).rejects.toThrow("json:login_failed:");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ["no analysis", undefined, {}, "missing_input"],
    ["an analysis that is not an ID", "../device", {}, "invalid_id"],
    ["an unknown method", A, { method: "TRACE" }, "invalid_method"],
    ["a query without =", A, { query: ["page"] }, "invalid_query"],
    ["a GET with a body", A, { body: "x" }, "invalid_flag"],
    ["--body with --body-file", A, { body: "x", bodyFile: "/tmp/x", method: "POST" }, "conflicting_flags"],
  ])("%s fails before any request", async (_label, analysis, options, code) => {
    const { analysisEndpointCall } = await import("./analysis-endpoint-call.js");

    await expect(analysisEndpointCall(analysis, undefined, { ...options, json: true })).rejects.toThrow(`json:${code}:`);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(resourcesInstance.run.loginAsUser).not.toHaveBeenCalled();
  });
});
