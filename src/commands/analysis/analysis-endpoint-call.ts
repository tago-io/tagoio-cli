import { Resources } from "@tago-io/sdk";

import { errorText, failWith, requireProfileConfig, writeJSON } from "../../lib/command-helpers.js";
import { getApiURL } from "../../lib/config-file.js";
import { infoMSG } from "../../lib/messages.js";
import { readInputFile } from "../../lib/read-input-file.js";

interface IOptions {
  environment?: string;
  method?: string;
  query?: string[];
  body?: string;
  bodyFile?: string;
  contentType?: string;
  as?: string;
  json?: boolean;
}

interface RequestBody {
  text: string;
  contentType: string;
}

interface EndpointResponse {
  status: number;
  headers: Record<string, string>;
  text: string;
}

const METHODS: readonly string[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

const ANALYSIS_ID = /^[0-9a-f]{24}$/i;

/** The API cuts an Endpoint run at 30 seconds; this leaves room for the round trip. */
const REQUEST_TIMEOUT_MS = 45_000;

/** Long enough for one call, short enough that the Run user session it opens soon expires. */
const RUN_USER_SESSION = "5 minutes";

function parseMethod(method: string | undefined, useJSON?: boolean): string {
  const upper = (method ?? "GET").toUpperCase();
  if (!METHODS.includes(upper)) {
    failWith(`--method "${method}" is not one of: ${METHODS.join(", ")}.`, "invalid_method", useJSON);
  }
  return upper;
}

function parseQuery(entries: string[] | undefined, useJSON?: boolean): URLSearchParams {
  const query = new URLSearchParams();
  for (const entry of entries ?? []) {
    const separator = entry.indexOf("=");
    if (separator < 1) {
      failWith(`--query "${entry}" needs key=value.`, "invalid_query", useJSON);
    }
    query.append(entry.slice(0, separator), entry.slice(separator + 1));
  }
  return query;
}

function isJSON(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** --content-type when given; otherwise JSON when the body parses as JSON and plain text when it does not. */
function contentTypeFor(text: string, options: IOptions): string {
  if (options.contentType === undefined) {
    return isJSON(text) ? "application/json" : "text/plain";
  }
  if (!options.contentType.trim()) {
    failWith("--content-type cannot be empty.", "invalid_value", options.json);
  }
  return options.contentType;
}

/** The body from --body or --body-file. */
function readBody(options: IOptions, method: string): RequestBody | undefined {
  if (options.body !== undefined && options.bodyFile !== undefined) {
    failWith("--body and --body-file cannot be used together.", "conflicting_flags", options.json);
  }
  const text = options.bodyFile !== undefined ? readInputFile(options.bodyFile, options) : options.body;
  if (text === undefined) {
    if (options.contentType !== undefined) {
      failWith("--content-type needs --body or --body-file.", "invalid_flag", options.json);
    }
    return undefined;
  }
  if (method === "GET") {
    failWith("A GET request has no body; pass --method POST, PUT, PATCH or DELETE.", "invalid_flag", options.json);
  }
  return { text, contentType: contentTypeFor(text, options) };
}

/** The route under the Endpoint's base URL. A query string in the path is kept and --query adds to it. */
function endpointURL(baseURL: string, path: string | undefined, query: URLSearchParams): string {
  const route = !path ? "" : path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${baseURL}${route}`);
  for (const [key, value] of query) {
    url.searchParams.append(key, value);
  }
  return url.toString();
}

/**
 * Fails when the path climbs out of the Endpoint, such as "/../../device/<id>":
 * URL parsing resolves the dots, and the profile token would then reach any
 * API route with any method.
 */
function assertInsideEndpoint(url: string, baseURL: string, useJSON?: boolean): void {
  const base = new URL(baseURL).pathname;
  const { pathname } = new URL(url);
  if (pathname !== base && !pathname.startsWith(`${base}/`)) {
    failWith("The path must stay inside the analysis' Endpoint; remove the '..' segments.", "invalid_path", useJSON);
  }
}

/** The token the call goes out with: the profile's, or a short Run user session under --as. */
async function callerToken(resources: Resources, profileToken: string, options: IOptions): Promise<string> {
  if (!options.as) {
    return profileToken;
  }
  const session = await resources.run.loginAsUser(options.as, { expire_time: RUN_USER_SESSION }).catch((error: unknown) => {
    failWith(`Failed to sign in as Run user ${options.as}: ${errorText(error)}`, "login_failed", options.json);
  });
  return session.token;
}

/** A redirect comes back as the response itself, so the request never leaves the URL checked above. */
async function sendRequest(url: string, init: RequestInit, useJSON?: boolean): Promise<EndpointResponse> {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(url, { ...init, signal, redirect: "manual" }).catch((error: unknown) => {
    failWith(`Request to the Endpoint failed: ${errorText(error)}`, "request_failed", useJSON);
  });
  const text = await response.text().catch((error: unknown) => {
    failWith(`Failed to read the Endpoint response: ${errorText(error)}`, "request_failed", useJSON);
  });
  return { status: response.status, headers: Object.fromEntries(response.headers.entries()), text };
}

function statusLine(response: EndpointResponse): string {
  if (response.status < 300 || response.status >= 400) {
    return `HTTP ${response.status}`;
  }
  return `HTTP ${response.status}: redirect to ${response.headers.location ?? "(no Location header)"}, not followed`;
}

function report(response: EndpointResponse, useJSON?: boolean): void {
  if (useJSON) {
    const body = isJSON(response.text) ? JSON.parse(response.text) : response.text;
    writeJSON({ status: response.status, headers: response.headers, body });
  } else {
    infoMSG(statusLine(response));
    process.stdout.write(response.text.endsWith("\n") || response.text === "" ? response.text : `${response.text}\n`);
  }
  if (response.status >= 400) {
    process.exitCode = 1;
  }
}

/**
 * Calls a route of an analysis' HTTP Endpoint and prints the response. The
 * token goes in the `token` header and is never printed.
 */
async function analysisEndpointCall(analysisID: string | undefined, path: string | undefined, options: IOptions): Promise<void> {
  if (!analysisID) {
    failWith("Missing required input: analysis", "missing_input", options.json);
  }
  if (!ANALYSIS_ID.test(analysisID)) {
    failWith(`"${analysisID}" is not an analysis ID: expected 24 hexadecimal characters.`, "invalid_id", options.json);
  }
  const method = parseMethod(options.method, options.json);
  const query = parseQuery(options.query, options.json);
  const body = readBody(options, method);
  const config = requireProfileConfig(options);
  const baseURL = `${getApiURL(config.profileRegion)}/endpoint/${analysisID}`;
  const url = endpointURL(baseURL, path, query);
  assertInsideEndpoint(url, baseURL, options.json);

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });
  const token = await callerToken(resources, config.profileToken, options);
  const headers: Record<string, string> = { token, ...(body ? { "content-type": body.contentType } : {}) };
  const response = await sendRequest(url, { method, headers, body: body?.text }, options.json);
  report(response, options.json);
}

export { analysisEndpointCall };
