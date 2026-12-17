import { type Account, type AnalysisInfo, type RunTypeOptions, Resources } from "@tago-io/sdk";
import { gunzipSync } from "node:zlib";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, successMSG } from "../../lib/messages.js";
import { assertTagMode, buildTagPairs, combineTags, readsStoredTags } from "../../lib/tag-pairs.js";
import { pickAnalysisFromTagoIO } from "../../prompt/pick-analysis-from-tagoio.js";
import { assertRunOn } from "./analysis-list.js";
import { RUNTIMES } from "./analysis-create.js";
import { type AnalysisEndpoint, type EndpointOptions, parseAnalysisEndpoint } from "./analysis-endpoint.js";
import { type AnalysisVariable, parseAnalysisVariables } from "./analysis-variables.js";

/**
 * The patch shape the API actually accepts, which `Partial<AnalysisInfo>` cannot
 * express. Both widenings were probed against a live profile:
 *
 *   - `active` is declared `active?: true`, but `false` is accepted and reads
 *     back as inactive
 *   - `variables` is declared as a single `{ key, value }` object, but the API
 *     demands an array and refuses the object outright
 *   - `timeout` is not declared at all, but the API returns it and accepts it
 */
type AnalysisEditPatch = Partial<Omit<AnalysisInfo, "active" | "variables">> & {
  active?: boolean;
  variables?: AnalysisVariable[];
  endpoint?: AnalysisEndpoint;
  timeout?: number;
};

interface IOptions extends EndpointOptions {
  environment?: string;
  name?: string;
  description?: string;
  runtime?: string;
  runOn?: string;
  timeout?: string;
  activate?: boolean;
  deactivate?: boolean;
  var?: string[];
  clearVars?: boolean;
  tagkey?: string[];
  tagvalue?: string[];
  mergeTags?: boolean;
  appendTags?: boolean;
  silent?: boolean;
  json?: boolean;
}

/**
 * @description Re-uploads an analysis' existing script under a different
 * language, which is the only way to change its runtime.
 *
 * Probed against a live profile: the runtime follows the `language` of the last
 * upload, and a PUT carrying `runtime` never takes effect on its own — an upload
 * declaring `node-rt2025` even overrode a PUT asking for `deno-rt2025`.
 *
 * `downloadScript` resolves a URL to a gzipped body rather than the source, so
 * the fetch and gunzip here mirror what `duplicate-analysis` already does.
 */
async function changeRuntime(resources: Resources, id: string, runtime: string, options: IOptions) {
  const info = await resources.analysis.info(id).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Analysis with id ${id} not found: ${message}`, "not_found", options.json);
  });

  if (!info) {
    return false;
  }

  if (info.runtime === runtime) {
    return false;
  }

  const download = await resources.analysis.downloadScript(id).catch(() => null);
  if (!download?.url) {
    // Probed: the API answers "Analysis file can't be found" for an analysis
    // that never had a script. There is nothing to re-upload, so the runtime
    // cannot be changed this way.
    failWith(
      `Analysis ${id} has no script to re-upload, so its runtime cannot be changed. Deploy a script first with 'analysis-deploy', or create a new analysis with --runtime.`,
      "no_script",
      options.json,
    );
  }

  const response = await fetch(download.url);
  const body = gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8");

  await resources.analysis
    .uploadScript(id, {
      name: uploadFileName(info.file_name, runtime),
      content: Buffer.from(body).toString("base64"),
      language: runtime as RunTypeOptions,
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      failWith(`Failed to change the runtime of analysis ${id}: ${message}`, "edit_failed", options.json);
    });

  return true;
}

/**
 * The file name for the re-upload. Probed against a live profile: `info`
 * returns `file_name: null`, so this falls back to `script.js`, which Node
 * and Python accept but Luau refuses with "Invalid file_name". A Luau upload
 * needs the `.luau` extension.
 */
function uploadFileName(fileName: string | null | undefined, runtime: string) {
  const name = fileName || "script.js";
  return runtime === "luau-rt2026" ? `${name.replace(/\.[^.]*$/, "")}.luau` : name;
}

/**
 * @description Parses --timeout, in milliseconds. Probed against a live
 * profile: the API refuses values outside 30000 to 840000 with a clear message,
 * so the range is left to it. A fraction, though, gets only "Internal Error",
 * so whole numbers are checked here.
 */
function parseTimeout(value: string | undefined, useJSON?: boolean): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!/^\d+$/.test(value)) {
    failWith(`Invalid --timeout "${value}". Pass whole milliseconds, such as 300000 for 5 minutes.`, "invalid_timeout", useJSON);
  }

  return Number(value);
}

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

async function analysisEdit(idArg: string | undefined, options: IOptions) {
  assertTagMode(options);
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }

  if (options.activate && options.deactivate) {
    failWith("--activate and --deactivate cannot be used together.", "conflicting_flags", options.json);
  }

  if (options.clearVars && options.var?.length) {
    failWith("--clear-vars and --var cannot be used together.", "conflicting_flags", options.json);
  }

  if (options.runtime && !RUNTIMES.includes(options.runtime as (typeof RUNTIMES)[number])) {
    failWith(`Invalid --runtime "${options.runtime}". Use one of: ${RUNTIMES.join(", ")}.`, "invalid_runtime", options.json);
  }

  assertRunOn(options.runOn, options);
  const timeout = parseTimeout(options.timeout, options.json);

  // Parsed before any API call so a malformed pair costs no round trip.
  const variables = parseAnalysisVariables(options.var ?? [], options);
  const endpoint = parseAnalysisEndpoint(options);

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });

  let id = idArg;
  if (!id) {
    if (options.silent) {
      failWith("Missing required input: id", "missing_input", options.json);
    }
    // See the note in analysis-info.ts: the existing picker is typed for the
    // deprecated `Account` class, and probing showed the two surfaces are
    // identical for `.analysis`.
    const picked = await pickAnalysisFromTagoIO(resources as unknown as Account);
    id = picked?.id;
  }

  const patch: AnalysisEditPatch = {};

  if (options.name !== undefined) {
    patch.name = options.name;
  }

  // An empty string is a deliberate clear, not an absent flag. Probed: `null`
  // round-trips and reads back as null.
  if (options.description !== undefined) {
    patch.description = options.description || null;
  }

  if (options.runOn) {
    patch.run_on = options.runOn as "tago" | "external";
  }

  if (options.activate || options.deactivate) {
    patch.active = Boolean(options.activate);
  }

  if (timeout !== undefined) {
    patch.timeout = timeout;
  }

  if (options.clearVars) {
    patch.variables = [];
  } else if (variables) {
    patch.variables = variables;
  }

  if (endpoint) {
    patch.endpoint = endpoint;
  }

  if (options.tagkey?.length) {
    const incoming = buildTagPairs(options.tagkey, options.tagvalue);
    if (readsStoredTags(options)) {
      // Only merge and append read first — a replace must not pay for a lookup it
      // does not use.
      const info = await resources.analysis.info(id as string).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        failWith(`Analysis with id ${id} not found: ${message}`, "not_found", options.json);
      });
      patch.tags = combineTags(info?.tags ?? [], incoming, options);
    } else {
      patch.tags = incoming;
    }
  }

  // Runs before the patch is evaluated, since --runtime alone is a valid edit
  // that sends no patch at all. It also runs before the PUT on purpose: the API
  // enables an Endpoint only on Luau, so `--runtime luau-rt2026
  // --enable-endpoint` works only once the runtime has already changed, and
  // only when the existing script is valid Luau ("Source is invalid" otherwise).
  const runtimeChanged = options.runtime ? await changeRuntime(resources, id as string, options.runtime, options) : false;

  if (Object.keys(patch).length === 0 && !runtimeChanged) {
    failWith("Nothing to update — pass a field to change, --runtime, --clear-vars, an Endpoint flag, or tags.", "no_changes", options.json);
  }

  if (Object.keys(patch).length > 0) {
    await resources.analysis.edit(id as string, patch as Partial<AnalysisInfo>).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      // The API's message only. Echoing the patch would put whatever it carries
      // into whatever captured the error. A runtime change already went through
      // by now, so saying so keeps the failure from reading as "nothing changed".
      const detail = runtimeChanged ? `${message.replace(/\.$/, "")}. The runtime was already changed to ${options.runtime}.` : message;
      failWith(`Failed to edit analysis ${id}: ${detail}`, "edit_failed", options.json);
    });
  }

  if (options.json) {
    // `analysis.edit` resolves a plain string ("Successfully Updated"), so the
    // ack is synthesized, as run-user-edit and secret-edit do.
    process.stdout.write(`${JSON.stringify({ id, updated: true })}\n`);
    return;
  }

  successMSG(`Analysis ${id} updated.`);
}

export { analysisEdit };
