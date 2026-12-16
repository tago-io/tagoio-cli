import { Account } from "@tago-io/sdk";
import kleur from "kleur";

import { getEnvironmentConfig, IEnvironment } from "../../lib/config-file.js";
import { errorHandler, infoMSG, successMSG } from "../../lib/messages.js";
import { readInputFile } from "../../lib/read-input-file.js";
import { requireLocalScope } from "../../lib/resolve-scope.js";
import { searchName } from "../../lib/search-name.js";
import { pickAnalysisFromConfig } from "../../prompt/pick-analysis-from-config.js";
import { pickAnalysisFromTagoIO } from "../../prompt/pick-analysis-from-tagoio.js";

interface TriggerOptions {
  environment?: string;
  scope?: string;
  scopeFile?: string;
  /** The older name of --scope. A bare `--json` sends no scope. */
  json?: string | boolean;
  tago: boolean;
}

type ScriptEntry = NonNullable<IEnvironment["analysisList"]>[number];

const ANALYSIS_ID = /^[0-9a-f]{24}$/i;

function parseScope(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    errorHandler(`The scope is not valid JSON: ${(error as Error).message}`);
  }
}

/**
 * The scope from --scope, --scope-file or the older --json, parsed. The API
 * wraps anything that is not an array in one, so an object reaches the
 * analysis as `[object]`; unparsed text would reach it as `["text"]`.
 */
function readScope(options: TriggerOptions): unknown {
  const legacy = typeof options.json === "string" ? options.json : undefined;
  const given = [options.scope, options.scopeFile, legacy].filter((value) => value !== undefined);
  if (given.length > 1) {
    errorHandler("Pass the scope once: --scope, --scope-file or --json.");
  }
  const text = options.scopeFile !== undefined ? readInputFile(options.scopeFile, {}) : (options.scope ?? legacy);
  return text === undefined ? undefined : parseScope(text);
}

interface ResolveParams {
  scriptName: string | void;
  account: Account;
  options: TriggerOptions;
  config: IEnvironment;
}

/** The analysis by tagoconfig name or by picker. */
async function resolveScript({ scriptName, account, options, config }: ResolveParams): Promise<ScriptEntry | undefined> {
  const fullList = config.analysisList ?? [];
  if (!scriptName && options.tago) {
    const analysis = await pickAnalysisFromTagoIO(account);
    return { name: analysis.name, id: analysis.id, fileName: "" };
  }
  if (!scriptName) {
    return pickAnalysisFromConfig(
      fullList.filter((x) => x.fileName),
      "Pick the analysis you want to trigger",
    );
  }
  return searchName(
    scriptName,
    fullList.map((x) => ({ names: [x.name, x.fileName], value: x })),
  );
}

/**
 * Triggers an analysis, by tagoconfig name, by picker, or by its ID from
 * anywhere. The scope is sent as parsed JSON.
 */
async function triggerAnalysis(scriptName: string | void, options: TriggerOptions): Promise<void> {
  const scope = readScope(options);
  const byID = typeof scriptName === "string" && ANALYSIS_ID.test(scriptName);
  if (!byID) {
    requireLocalScope("analysis-trigger");
  }
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    errorHandler("Environment not found");
  }

  const account = new Account({ token: config.profileToken, region: config.profileRegion });
  const script = byID ? { name: scriptName, id: scriptName, fileName: "" } : await resolveScript({ scriptName, account, options, config });
  if (!script) {
    errorHandler("Analysis not found");
  }
  // An ID was not looked up, so there is no name to show.
  const label = byID ? script.id : `${kleur.cyan(script.name || "")} [${script.id}]`;
  if (!byID) {
    infoMSG(`Analysis found: ${script.name} [${script.id}].`);
  }

  await account.analysis.run(script.id, scope as never).catch((error: unknown) => errorHandler(error));
  successMSG(`Analysis triggered: ${label}`);
}

export { triggerAnalysis };
