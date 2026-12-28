import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, posix, relative, resolve, sep } from "node:path";
import { Account, AnalysisInfo, AnalysisListItem, GenericModuleParams } from "@tago-io/sdk";
import kleur from "kleur";
import prompts, { Choice } from "prompts";
import stringComparison from "string-comparison";
import { getConfigFile, IEnvironment, writeConfigFileEnv, writeToConfigFile } from "../lib/config-file.js";
import { detectInitState, InitState } from "../lib/init-state.js";
import { banner, endStep, failStep, overwriteConfirmCopy, startStep, summaryBlock } from "../lib/init-summary.js";
import { errorHandler, highlightMSG, infoMSG } from "../lib/messages.js";
import { globalConfigDir, resolveScope, setScopeOverride } from "../lib/resolve-scope.js";
import { readToken, writeToken } from "../lib/token.js";
import { promptTextToEnter } from "../prompt/text-prompt.js";
import { type Endpoints, isSameAPI, regionEndpoints } from "../lib/region-flag.js";
import { getTagoDeployURL, loginToEnvironment } from "./login.js";

const DEFAULT_ENV = "dev";
const DEFAULT_API_ENDPOINT = "https://api.tago.io";
const DEFAULT_SSE_ENDPOINT = "https://sse.tago.io";

interface ConfigOptions {
  /** Profile token; bypasses interactive login when set. */
  token?: string;
  /** Alias for the positional [environment] argument. Flag wins on conflict. */
  name?: string;
  /** Force local or global scope. Falls through to the decision tree if unset. */
  scope?: "local" | "global";
  /** API endpoint URL. Must be paired with `sseEndpoint`. */
  apiEndpoint?: string;
  /** SSE endpoint URL. Must be paired with `apiEndpoint`. */
  sseEndpoint?: string;
  /** --region: `us` or `eu`. Not combined with the endpoint flags. */
  region?: string;
  /**
   * Commander stores `--no-input` as `input: false` (negation flag), with the
   * default being `true`. startConfig normalizes this (plus the non-TTY case)
   * into a single `noInput` boolean.
   */
  input?: boolean;
  /** Skip the existing-config overwrite confirmation. */
  force?: boolean;
}

interface AnalysisFile {
  filename: string;
  relativePath: string;
}

const analysisExtensions = [".ts", ".js", ".luau"];
const skipChoice = ">skip-selector";

type ConfiguredAnalysis = NonNullable<IEnvironment["analysisList"]>[number];

interface AnalysisPaths {
  /** Folder holding tagoconfig.json; `analysisPath` and `buildPath` resolve against it, as in deploy/run. */
  root: string;
  analysisPath: string;
  buildPath?: string;
}

const excludedFilePattern = /(\.(test|spec)\.(ts|js|luau)|\.d\.ts)$/;

const isAnalysisFile = (name: string) => analysisExtensions.some((ext) => name.endsWith(ext)) && !excludedFilePattern.test(name);

/** Saved to the shared tagoconfig.json, so always uses `/` regardless of OS. */
const toConfigPath = (path: string) => path.split(sep).join("/");

/**
 * Recursively scans a directory for `.ts`/`.js`/`.luau` analysis files.
 * Skips `node_modules`, dot-entries, symlinks, test/spec and `.d.ts` files, and `buildDir` (absolute path)
 * so the project root can be scanned.
 */
export function scanAnalysisFiles(dirPath: string, buildDir?: string, basePath: string = dirPath): AnalysisFile[] {
  const files: AnalysisFile[] = [];

  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) {
      continue;
    }
    const fullPath = join(dirPath, entry.name);
    if (resolve(fullPath) === buildDir) {
      continue;
    }

    if (entry.isDirectory()) {
      files.push(...scanAnalysisFiles(fullPath, buildDir, basePath));
    } else if (entry.isFile() && isAnalysisFile(entry.name)) {
      files.push({ filename: entry.name, relativePath: toConfigPath(relative(basePath, dirPath)) });
    }
  }

  return files;
}

/** Lists candidate analysis files, or returns undefined when the analysis folder doesn't exist. */
export function findAnalysisFiles({ root, analysisPath, buildPath }: AnalysisPaths) {
  const analysisDir = resolve(root, analysisPath);
  if (!analysisPath || !existsSync(analysisDir)) {
    infoMSG(`Analysis folder not found at "${analysisPath || "(empty)"}"; skipping file matching.`);
    return;
  }
  return scanAnalysisFiles(analysisDir, resolve(root, buildPath || "./build"));
}

async function chooseAnalysis(analysisOptions: any[]) {
  const { response } = await prompts({
    type: "autocompleteMultiselect",
    limit: 20,
    choices: analysisOptions,
    message: "Which analysis to take?",
    name: "response",
  });
  return (response || []) as AnalysisInfo[];
}

async function getAnalysisList(account: Account, oldList: NonNullable<IEnvironment["analysisList"]> = []) {
  const analysisList = await account.analysis.list({ amount: 100, fields: ["id", "name", "tags"] }).catch(errorHandler);
  if (!analysisList) {
    return [];
  }

  const getName = (analysis: AnalysisListItem<"id" | "name" | "tags">) => `[${analysis.id}] ${analysis.name}`;
  const oldIDList = new Set(oldList.map((x) => x.id));
  const configList: AnalysisListItem<"id" | "name" | "tags">[] = analysisList.filter((x) => oldIDList.has(x.id));
  const analysisOptions = analysisList.map((x) => ({
    title: getName(x),
    selected: configList.some((y) => y.id === x.id),
    value: x,
  }));
  const response = await chooseAnalysis(analysisOptions);

  const formatFileName = (x: string) => x.toLowerCase().replace(" ", "-");
  return response.map((x) => ({
    fileName: formatFileName(x.name),
    name: x.name,
    id: x.id,
    ...oldList.find((old) => old.id === x.id),
  })) as NonNullable<IEnvironment["analysisList"]>;
}

const sortByNameSimilarity = (files: AnalysisFile[], name: string) =>
  [...files].sort((a, b) => stringComparison.cosine.distance(name, a.filename) - stringComparison.cosine.distance(name, b.filename));

export const matchAnywhere = (input: string, choices: Choice[]) =>
  Promise.resolve(choices.filter((choice) => choice.title.toLowerCase().includes(input.toLowerCase())));

const cancelInit = () => {
  infoMSG("Cancelled. tagoconfig.json was not changed.");
  process.exit(0);
};

async function chooseAnalysisFile(files: AnalysisFile[], analysis: ConfiguredAnalysis) {
  const choices: Choice[] = files.map((file) => ({ title: posix.join(file.relativePath, file.filename), value: file }));
  const currentIndex = files.findIndex((file) => file.filename === analysis.fileName && file.relativePath === (analysis.path ?? ""));
  const { response } = await prompts(
    {
      type: "autocomplete",
      limit: 20,
      choices: choices.concat([{ title: "> Skip", value: skipChoice }]),
      suggest: matchAnywhere,
      message: `Which analysis do you want to relate to ${highlightMSG(analysis.name)}`,
      name: "response",
      initial: currentIndex === -1 ? undefined : currentIndex,
    },
    { onCancel: cancelInit },
  );
  return response === skipChoice ? undefined : (response as AnalysisFile | undefined);
}

export async function getAnalysisScripts(analysisList: NonNullable<IEnvironment["analysisList"]>, paths: AnalysisPaths) {
  let files = findAnalysisFiles(paths);
  if (!files) {
    return analysisList;
  }

  for (const analysis of analysisList) {
    files = sortByNameSimilarity(files, analysis.name);
    const file = await chooseAnalysisFile(files, analysis);
    analysis.fileName = file?.filename ?? "";
    analysis.path = file?.relativePath || undefined;
    files = files.filter((x) => x !== file);
  }
  return analysisList;
}

const SCHEMA_STUB = JSON.stringify({ $schema: "https://github.com/tago-io/tagoio-cli/blob/master/docs/schema.json" });

function bootstrapGlobalConfig(): void {
  const globalRoot = globalConfigDir();
  mkdirSync(globalRoot, { recursive: true, mode: 0o700 });
  setScopeOverride("global");
  const globalConfigPath = join(globalRoot, "tagoconfig.json");
  if (!existsSync(globalConfigPath)) {
    writeFileSync(globalConfigPath, SCHEMA_STUB, { encoding: "utf-8" });
  }
}

function bootstrapLocalConfig(): void {
  const localPath = join(process.cwd(), "tagoconfig.json");
  if (!existsSync(localPath)) {
    writeFileSync(localPath, SCHEMA_STUB, { encoding: "utf-8" });
  }
}

/**
 * @description Resolves the env name following the precedence:
 *   1. --name flag, 2. positional argument, 3. default "dev"
 * Emits a stderr note when the flag overrides the positional value.
 */
function resolveEnvName(positional: string | undefined, flag: string | undefined): string {
  if (flag && positional && flag !== positional) {
    infoMSG(`--name overrides positional environment '${positional}'`);
  }
  return flag || positional || DEFAULT_ENV;
}

/**
 * @description Step 1: existing-env handling. Either prompts to confirm
 * overwrite, hard-errors under --no-input, or returns silently when nothing
 * needs confirming.
 */
async function handleExistingEnv(state: InitState, envName: string, options: ConfigOptions, noInput: boolean): Promise<void> {
  if (!state.envExists || options.force) {
    return;
  }
  if (noInput) {
    errorHandler(`Configuration for env '${envName}' already exists at ${state.scope.configPath}. Pass --force to overwrite, or pick a different env name.`);
  }
  process.stderr.write(`\n${overwriteConfirmCopy(state, envName)}\n\n`);
  const { confirm } = await prompts({
    type: "confirm",
    name: "confirm",
    message: "Overwrite existing configuration?",
    initial: false,
  });
  if (confirm !== true) {
    infoMSG("Cancelled. No changes made.");
    process.exit(0);
  }
}

/**
 * @description Resolves the target scope (Step 2). Honors --scope flag, then
 * the existing-config decision tree from #4. Bootstraps the stub config file
 * at the chosen scope so the rest of init has something to read/write.
 */
async function resolveTargetScope(options: ConfigOptions, noInput: boolean): Promise<void> {
  if (options.scope === "global") {
    bootstrapGlobalConfig();
    return;
  }
  if (options.scope === "local") {
    bootstrapLocalConfig();
    return;
  }
  // No flag: rely on the resolver. If neither config exists, prompt (or
  // default to local in non-interactive mode).
  if (resolveScope().configExists) {
    return;
  }
  if (noInput) {
    bootstrapLocalConfig();
    return;
  }
  const { createGlobal } = await prompts({
    type: "confirm",
    name: "createGlobal",
    message: `No tagoconfig.json found in this directory or globally. Create a global configuration at ${globalConfigDir()}/tagoconfig.json?`,
    initial: false,
  });
  if (createGlobal) {
    bootstrapGlobalConfig();
  } else {
    bootstrapLocalConfig();
  }
}

/**
 * @description The init flow, restructured per clig.dev:
 *   Step 0: pre-flight detection (silent)
 *   Step 1: banner + overwrite confirm
 *   Step 2: resolve inputs (flag → positional → existing → default)
 *   Step 3: execute stages with [..]/[OK] progress markers
 *   Step 4: state-change summary block
 */
async function startConfig(positional: string, options: ConfigOptions = {}): Promise<void> {
  if (options.scope && options.scope !== "local" && options.scope !== "global") {
    errorHandler(`Invalid --scope value: '${options.scope}'. Use 'local' or 'global'.`);
  }

  const regionURLs = regionFromFlags(options);
  const envName = resolveEnvName(positional, options.name);

  // Step 2 (early): bootstrap the chosen scope's tagoconfig.json. Must run
  // before detectInitState() so envExists/tokenExists (and state.scope under
  // --scope global) reflect the resolved scope, not the cwd-default fallback.
  // The TTY-vs-flag nuance does not matter here: this only decides WHERE to
  // create a brand-new config when none exists yet.
  await resolveTargetScope(options, options.input === false);

  // Step 0: pre-flight detection (reads on-disk state + isTTY).
  const state = detectInitState(envName);

  // Non-interactive when --no-input is passed OR stdin is not a TTY (piped
  // input, CI). Deriving from state.isTTY keeps the decision in one place and
  // testable. Treating non-TTY as no-input prevents prompts() from returning
  // undefined and silently proceeding on empty answers; instead we fail fast
  // or require flags, exactly as --no-input does.
  const noInput = options.input === false || !state.isTTY;

  // Step 1: banner + overwrite confirm.
  process.stderr.write(`${banner(state.scope)}\n`);
  await handleExistingEnv(state, envName, options, noInput);

  // Step 2 (continued): resolve token. Non-interactive requires -t.
  if (noInput && !options.token && !state.tokenExists) {
    errorHandler("--no-input requires --token <token> when no existing lock file is on disk for this env.");
  }

  const filesWritten: { path: string; description: string }[] = [];

  // Stage 1: project structure.
  startStep("Creating project structure");
  const configFile = getConfigFile();
  if (!configFile) {
    // failStep is typed `never` (it calls process.exit(1)), so init aborts here
    // with a non-zero code instead of falling through and reporting success.
    failStep("Creating project structure", "could not read or create tagoconfig.json");
  }
  endStep(`Created ${state.scope.configPath}`);
  filesWritten.push({ path: state.scope.configPath, description: "project configuration" });

  // Stage 2 + 3: authenticate + persist credentials.
  // --api-endpoint and --sse-endpoint must be passed together (or neither).
  // TagoIO Deploy installations have non-derivable subdomains, so we never
  // try to infer one from the other.
  if ((options.apiEndpoint && !options.sseEndpoint) || (!options.apiEndpoint && options.sseEndpoint)) {
    errorHandler("--api-endpoint and --sse-endpoint must both be set together (or neither).");
  }

  let token = options.token;
  let tagoAPIURL = options.apiEndpoint ?? regionURLs?.urlAPI;
  let tagoSSEURL: string | undefined = options.sseEndpoint ?? regionURLs?.urlSSE;

  // A token is tied to its region: moving the environment to another API
  // needs a new login, so the token on disk is left out.
  const choosesAPI = options.region !== undefined || Boolean(options.apiEndpoint);
  const movesRegion = choosesAPI && !isSameAPI(tagoAPIURL, configFile[envName]?.tagoAPIURL);
  if (!token && !movesRegion) {
    token = readToken(envName);
  }
  if (!token) {
    if (noInput) {
      errorHandler(
        movesRegion
          ? "Changing the environment's region needs a new token: pass --token, or run without --no-input to log in."
          : "--no-input requires --token <token> for authentication.",
      );
    }
    if (movesRegion && state.tokenExists) {
      infoMSG("The stored token belongs to the environment's current region, so log in again for the new one.");
    }
    const data = await createEnvironmentToken(envName, options);
    token = data?.profileToken;
    tagoAPIURL = tagoAPIURL || data?.tagoDeployUrl;
    tagoSSEURL = tagoSSEURL || data?.tagoDeploySse;
  } else if (options.token) {
    // Token came from the flag. Persist it to the lock file.
    if (!noInput && !options.apiEndpoint && options.region === undefined) {
      const urlConfig = await getTagoDeployURL();
      tagoAPIURL = urlConfig?.urlAPI || tagoAPIURL;
      tagoSSEURL = urlConfig?.urlSSE || tagoSSEURL;
    }
    writeToken(token, envName);
    filesWritten.push({ path: `${state.scope.root}/.tago-lock.${envName}.lock`, description: "encrypted profile token" });
  } else {
    // Token already on disk; preserve URL settings from prior config.
    tagoAPIURL = tagoAPIURL || configFile[envName]?.tagoAPIURL;
    tagoSSEURL = tagoSSEURL || configFile[envName]?.tagoSSEURL;
  }

  if (!token) {
    infoMSG("Cancelled. No changes made.");
    return;
  }

  // Local-only prompts for analysis paths.
  if (state.scope.scope === "local") {
    if (!configFile.analysisPath && !noInput) {
      configFile.analysisPath = await promptTextToEnter(`Enter the path of your ${kleur.cyan("analysis")} folder: `, "./src/analysis");
    }
    if (!configFile.buildPath && !noInput) {
      configFile.buildPath = await promptTextToEnter(`Enter the path of your ${kleur.cyan("building")} folder (typescript): `, "./build");
    }
  }

  // API call to fetch profile metadata.
  startStep("Authenticating with TagoIO");
  let region: GenericModuleParams["region"] = "us-e1";
  if (tagoAPIURL) {
    region = { api: tagoAPIURL, sse: tagoSSEURL || "" };
  }
  const account = new Account({ token, region });
  let profile;
  let accountInfo;
  try {
    profile = await account.profiles.info("current");
    accountInfo = await account.info();
  } catch (err) {
    failStep("Authenticating with TagoIO", err);
  }
  endStep(`Authenticated as ${profile.info.name}`);

  // Stage 4: build the new env block.
  const newEnv: IEnvironment = {
    id: profile.info.id,
    profileName: profile.info.name,
    email: accountInfo.email,
    tagoSSEURL,
    tagoAPIURL,
  };
  if (state.scope.scope === "local") {
    if (noInput) {
      // Non-interactive: preserve whatever analysisList is already on disk
      // (re-init keeps it; fresh init starts empty). The user can populate it
      // by editing tagoconfig.json or rerunning init interactively.
      newEnv.analysisList = configFile[envName]?.analysisList ?? [];
    } else {
      let analysisList = await getAnalysisList(account, configFile[envName]?.analysisList);
      analysisList = await getAnalysisScripts(analysisList, {
        root: state.scope.root,
        analysisPath: configFile.analysisPath,
        buildPath: configFile.buildPath,
      });
      newEnv.analysisList = analysisList;
    }
    // init has no widget prompt, and writeConfigFileEnv replaces the whole env
    // block, so the custom widget mapping is carried over as stored.
    const widgetList = configFile[envName]?.widgetList;
    if (widgetList) {
      newEnv.widgetList = widgetList;
    }
  }
  startStep("Setting up environment");
  writeToConfigFile(configFile);
  writeConfigFileEnv(envName, newEnv);
  endStep("Environment ready");
  filesWritten.push({ path: state.scope.envFilePath, description: "active environment marker" });

  // Step 4: state-change summary.
  process.stderr.write(
    `\n${summaryBlock({
      filesWritten,
      scope: state.scope.scope,
      envName,
      profileName: profile.info.name,
      apiEndpoint: tagoAPIURL || DEFAULT_API_ENDPOINT,
      sseEndpoint: tagoSSEURL || DEFAULT_SSE_ENDPOINT,
    })}\n`,
  );
}

/**
 * --region as the endpoints init stores and logs in to. It cannot be combined
 * with --api-endpoint/--sse-endpoint, since both choose the API.
 */
function regionFromFlags(options: ConfigOptions): Endpoints | undefined {
  if (options.region === undefined) {
    return undefined;
  }
  if (options.apiEndpoint || options.sseEndpoint) {
    errorHandler(
      "--region cannot be used with --api-endpoint or --sse-endpoint: both choose the API. Use --region for TagoIO's regions and the endpoint flags for TagoDeploy.",
    );
  }
  return regionEndpoints(options.region);
}

/**
 * @description Helper used by interactive flows when no token is on disk and
 * the user has not passed `-t`. Prompts for the login flow, which logs in at
 * --region or at the endpoint flags when given.
 */
async function createEnvironmentToken(environment: string, flags: ConfigOptions) {
  const { tryLogin } = await prompts({
    message: "Do you want to login and create a profile-token now?",
    type: "confirm",
    name: "tryLogin",
    hint: "Press N to enter a token later",
  });
  if (!tryLogin) {
    return;
  }
  infoMSG(`You can create a token by running: ${highlightMSG("tagoio login")}`);

  const opts = { token: undefined as string | undefined, region: flags.region, tagoDeployUrl: flags.apiEndpoint, tagoDeploySse: flags.sseEndpoint };
  await loginToEnvironment(environment, opts);

  return {
    profileToken: opts.token,
    tagoDeployUrl: opts.tagoDeployUrl,
    tagoDeploySse: opts.tagoDeploySse,
  };
}

export { startConfig };
