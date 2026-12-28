import { regionsDefinition } from "@tago-io/sdk";

import { errorHandler } from "./messages.js";

const REGIONS = ["us", "eu"];

interface Endpoints {
  urlAPI: string;
  urlSSE: string;
}

/**
 * The endpoints `--region` points at. `us` is the default region, which the
 * CLI stores as no endpoint at all, so it returns `undefined`. `eu` takes the
 * SDK's own eu-w1 URLs.
 */
function regionEndpoints(region: string): Endpoints | undefined {
  if (!REGIONS.includes(region)) {
    errorHandler(`Invalid --region "${region}". Use one of: ${REGIONS.join(", ")}.`);
  }
  if (region === "us") {
    return undefined;
  }
  const europe = regionsDefinition["eu-w1"] as { api: string; sse: string };
  return { urlAPI: europe.api, urlSSE: europe.sse };
}

/**
 * Whether two stored API URLs point at the same API. No URL means the default
 * us region, the same as an explicit api.tago.io; trailing slashes are ignored.
 */
function isSameAPI(first?: string, second?: string): boolean {
  const defaultAPI = (regionsDefinition["us-e1"] as { api: string }).api;
  const normalize = (url?: string) => (url ? url.replace(/\/+$/, "") : defaultAPI);
  return normalize(first) === normalize(second);
}

export { isSameAPI, regionEndpoints, type Endpoints };
