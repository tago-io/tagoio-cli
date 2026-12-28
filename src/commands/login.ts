import { mkdirSync } from "node:fs";
import { Account, type GenericModuleParams, OTPType } from "@tago-io/sdk";
import prompts from "prompts";

import { addHttpsToUrl } from "../lib/add-https-to-url.js";
import { getConfigFile, type IEnvironment } from "../lib/config-file.js";
import { errorHandler, highlightMSG, successMSG } from "../lib/messages.js";
import { type Endpoints, isSameAPI, regionEndpoints } from "../lib/region-flag.js";
import { globalConfigDir, resolveScope, setScopeOverride } from "../lib/resolve-scope.js";
import { printScopeBanner } from "../lib/scope-notice.js";
import { writeToken } from "../lib/token.js";

/**
 * @description Set the TagoIO deploy URL.
 */
async function getTagoDeployURL(): Promise<Endpoints | undefined> {
  const { tagoDeployUrl } = await prompts({
    message: "Do you have a TagoIO Deploy customized API Endpoint?",
    type: "confirm",
    name: "tagoDeployUrl",
  });
  if (!tagoDeployUrl) {
    return;
  }

  let { urlAPI } = await prompts({ type: "text", name: "urlAPI", message: "Set the URL for the API service: ", hint: "https://api.tago.io" });
  if (!urlAPI) {
    return;
  }

  urlAPI = addHttpsToUrl(urlAPI);

  const sanitizedUrlAPI = new URL(urlAPI).origin;

  let { urlSSE } = await prompts({ type: "text", name: "urlSSE", message: "Set the URL for the SSE service: ", hint: "https://sse.tago.io" });

  urlSSE = addHttpsToUrl(urlSSE);

  if (!urlSSE) {
    urlSSE = sanitizedUrlAPI.replace("https://api.", "https://sse.");
  }

  if (urlSSE) {
    urlSSE = urlSSE.replace("api.", "sse.");

    const sseUrl = new URL(urlSSE);
    sseUrl.pathname = "/events";
    urlSSE = sseUrl.toString();
  }

  return { urlAPI: sanitizedUrlAPI, urlSSE };
}

function writeCustomToken(environment: string, token: string) {
  writeToken(token, environment);
  successMSG(`Token successfully written to the environment ${highlightMSG(environment)}.`);
}

interface LoginOptions {
  email?: string;
  password?: string;
  token?: string;
  /** --region: `us` or `eu`. When set, the TagoDeploy question is skipped. */
  region?: string;
  /** Endpoints to log in to, when the caller already has them; also set on return with the ones used. */
  tagoDeployUrl?: string;
  tagoDeploySse?: string;
  scope?: "local" | "global";
}

interface Credentials {
  email: string;
  password: string;
  /** Undefined leaves the SDK default: us-e1, or TAGOIO_API when it is exported. */
  region: GenericModuleParams["region"] | undefined;
}

/**
 * Handles the OTP login process.
 * @param {Object} options - The OTP login options.
 * @param {OTPType} options.otp_autosend - The OTP type to use for login.
 * @param {Object} credentials - The user's email and password, and the region to log in to.
 * @returns {Promise<Object>} - The login result.
 */
async function handleOTPLogin({ otp_autosend }: { otp_autosend: OTPType }, { email, password, region }: Credentials) {
  if (otp_autosend !== "authenticator") {
    await Account.requestLoginPINCode({ email, password }, otp_autosend, region).catch(errorHandler);
  }

  const pinCode = await prompts({ type: "text", message: `Enter your PIN CODE [${otp_autosend}]: `, name: "value" });

  const loginResult = await Account.login({ email, password, otp_type: otp_autosend, pin_code: pinCode.value } as any, region).catch(errorHandler);
  if (!loginResult) {
    errorHandler("Login failed");
  }

  return { ...loginResult, otp_type: otp_autosend, pin_code: pinCode.value };
}

function _parseOTPError(error: unknown): { otp_enabled?: boolean; otp_autosend: OTPType } | undefined {
  if (error && typeof error === "object" && "otp_enabled" in error) {
    return error as { otp_enabled?: boolean; otp_autosend: OTPType };
  }

  if (typeof error === "string") {
    try {
      return JSON.parse(error);
    } catch {
      return undefined;
    }
  }

  return undefined;
}

/**
 * Logs in a user with email and password, in the region given.
 * @returns A promise that resolves to the login result.
 */
async function loginWithEmailPassword(credentials: Credentials) {
  const { email, password, region } = credentials;
  try {
    // @ts-expect-error ts don't know what kind of otp_enabled we are using
    const loginResult = await Account.login({ email, password }, region);
    return loginResult;
  } catch (error: unknown) {
    const otpPayload = _parseOTPError(error);
    if (otpPayload?.otp_enabled) {
      return handleOTPLogin(otpPayload, credentials);
    }

    errorHandler(error);
  }
}

async function tagoLogin(environment: string, options: LoginOptions) {
  // --scope <scope> forces the resolver. 'global' targets the user's global
  // config dir; 'local' targets cwd.
  if (options.scope && options.scope !== "local" && options.scope !== "global") {
    errorHandler(`Invalid --scope value: '${options.scope}'. Use 'local' or 'global'.`);
  }
  if (options.scope === "global") {
    mkdirSync(globalConfigDir(), { recursive: true, mode: 0o700 });
    setScopeOverride("global");
  }

  // Login attaches a token to a profile that must already exist. Without a
  // tagoconfig.json at the resolved scope, there is nothing to attach to —
  // point the user at init.
  const scope = resolveScope();
  if (!scope.configExists) {
    if (options.scope === "global") {
      errorHandler("No global tagoconfig.json found. Run `tagoio init --scope global` to create one first.");
    }
    if (scope.scope === "global") {
      errorHandler("No tagoconfig.json found. Run `tagoio init` to create one first.");
    }
  }
  printScopeBanner(scope);

  const stored = scope.configExists ? getConfigFile()?.[environment] : undefined;
  await loginToEnvironment(environment, withStoredEndpoints(environment, options, stored));
}

/**
 * `login` keeps the endpoints `init` stored for the environment: without
 * --region it logs in there. A --region the environment is not set up for
 * fails, including one with no environment in tagoconfig.json yet, because
 * login writes only the token and would leave it next to other URLs.
 */
function withStoredEndpoints(environment: string, options: LoginOptions, stored: IEnvironment | undefined): LoginOptions {
  if (options.region === undefined) {
    return stored?.tagoAPIURL ? { ...options, tagoDeployUrl: stored.tagoAPIURL, tagoDeploySse: stored.tagoSSEURL } : options;
  }
  const requested = regionEndpoints(options.region)?.urlAPI;
  if (!isSameAPI(requested, stored?.tagoAPIURL)) {
    const current = stored ? `set up for ${stored.tagoAPIURL ?? "the us region"}` : "not in tagoconfig.json yet";
    errorHandler(`Environment ${environment} is ${current}. To use --region ${options.region}, run: tagoio init ${environment} --region ${options.region}`);
  }
  return options;
}

/** Where to log in: --region, then the endpoints the caller passed, then the TagoDeploy question. */
async function chooseEndpoints(options: LoginOptions): Promise<Endpoints | undefined> {
  if (options.region !== undefined) {
    return regionEndpoints(options.region);
  }
  if (options.tagoDeployUrl) {
    return { urlAPI: options.tagoDeployUrl, urlSSE: options.tagoDeploySse ?? "" };
  }
  return getTagoDeployURL();
}

async function askCredentials(options: LoginOptions): Promise<{ email: string; password: string } | undefined> {
  let { email, password } = options;
  if (!email) {
    ({ email } = await prompts({ type: "text", name: "email", message: "Enter your TagoIO email: " }));
  }
  if (!email) {
    return;
  }
  if (!password) {
    ({ password } = await prompts({ type: "password", name: "password", message: "Enter your password: " }));
  }
  return password ? { email, password } : undefined;
}

/**
 * Logs in where the options point and writes a profile token for the
 * environment. Shared by `login` and `init`; the endpoints used and the token
 * are set back on `options` for `init` to store.
 */
async function loginToEnvironment(environment: string, options: LoginOptions) {
  const endpoints = await chooseEndpoints(options);
  options.tagoDeployUrl = endpoints?.urlAPI;
  options.tagoDeploySse = endpoints?.urlSSE;

  if (options.token) {
    return writeCustomToken(environment, options.token);
  }

  const login = await askCredentials(options);
  if (!login) {
    return;
  }
  const token = await createProfileToken({ ...login, region: sdkRegion(endpoints, options.region) });
  if (!token) {
    return;
  }

  writeToken(token, environment);
  successMSG(`Token successfully written to the environment ${highlightMSG(environment)}.`);
  options.token = token;
}

/**
 * The region every login call gets. Without endpoints, `--region us` is
 * us-e1, and no flag at all leaves the SDK default, which still honors an
 * exported TAGOIO_API as before.
 */
function sdkRegion(endpoints: Endpoints | undefined, regionFlag: string | undefined): GenericModuleParams["region"] | undefined {
  if (endpoints) {
    return { api: endpoints.urlAPI, sse: endpoints.urlSSE };
  }
  return regionFlag === undefined ? undefined : "us-e1";
}

/** Logs in, asks which profile, and creates a token for it in the same region. */
async function createProfileToken(credentials: Credentials): Promise<string | undefined> {
  const loginResult = await loginWithEmailPassword(credentials);
  if (!loginResult) {
    return;
  }

  const formatProfileName = (x: { name: string }) => `${x.name}${highlightMSG((x as any).from_share ? " [Shared with you]" : "")}`;

  const choices = loginResult.profiles.map((x) => ({ title: formatProfileName(x), value: x.id }));
  const profileQuestion = await prompts({ type: "autocomplete", choices, name: "id", message: "Which profile you want to choose? " });

  const { email, password, region } = credentials;
  const result = await Account.tokenCreate(
    {
      email,
      password,
      expire_time: "3 month",
      otp_type: (loginResult as any)?.otp_type || undefined,
      name: "Generated by TagoIO CLI",
      pin_code: (loginResult as any)?.pin_code || undefined,
      profile_id: profileQuestion.id,
    } as any,
    region,
  ).catch(errorHandler);

  return result?.token;
}

export { tagoLogin, getTagoDeployURL, loginToEnvironment };
