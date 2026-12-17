import { Command, Option } from "commander";
import kleur from "kleur";

import { cmdRepeatableValue } from "../../lib/commander-repeatable.js";

import { connectAnalysisConsole } from "./analysis-console.js";
import { analysisCreate } from "./analysis-create.js";
import { analysisDelete } from "./analysis-delete.js";
import { analysisEdit } from "./analysis-edit.js";
import { analysisEndpointCall } from "./analysis-endpoint-call.js";
import { analysisInfo } from "./analysis-info.js";
import { analysisList } from "./analysis-list.js";
import { analysisSetMode } from "./analysis-set-mode.js";
import { deployAnalysis } from "./deploy.js";
import { duplicateAnalysis } from "./duplicate-analysis.js";
import { runAnalysis } from "./run-analysis.js";
import { triggerAnalysis } from "./trigger-analysis.js";

function handleNumber(value: string, _previous: unknown) {
  if (Number.isNaN(Number(value))) {
    throw `${value} is not a number`;
  }
  return Number(value);
}

function analysisCommands(program: Command) {
  program.command("Analysis Header");

  // Listed first in the section: every other analysis-* command takes an id, and
  // until now there was no way to discover one except reading it off the browser
  // URL.
  program
    .command("analysis-list")
    // "an-" rather than a two-letter form: "al" belongs to action-list, and every
    // short form in this namespace (am, at, ac, ad) is already taken.
    .alias("an-ls")
    .description("get the list of analyses.")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-n, --name [name]", "partial name of the analysis")
    .option("--active", "only active analyses")
    .option("--inactive", "only inactive analyses")
    .option("--run-on <location>", "filter by tago or external")
    .option("-k, --tagkey [key]", "tag key to filter in", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to filter in", cmdRepeatableValue, [])
    .option("--amount <number>", "how many analyses to fetch (default: 100)", handleNumber)
    .option("--order-by <field>", "name, active, run_on, last_run, created_at or updated_at")
    .option("--order <direction>", "asc or desc (default: asc)")
    .option("-s, --stringify", "return list as text")
    .option("--json", "return json list")
    .option("--raw", "get object the same as stored")
    .action(analysisList)
    .addHelpText(
      "after",
      `
    An analysis that has never run reports last_run as "never".

    The analysis token is never included here — read it with
    'analysis-info <id> --show-token'.

Example:
    $ tagoio analysis-list
    $ tagoio analysis-list --name Alert
    $ tagoio analysis-list --run-on external --inactive
    $ tagoio analysis-list --order-by last_run --order desc
       `,
    );

  program
    .command("analysis-info")
    .alias("an-nf")
    .description("get information about an analysis.")
    .argument("[ID]", "ID of your analysis")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--show-token", "include the analysis token in the output — writes a credential to stdout")
    .option("--json", "return result as json")
    .option("--raw", "get object the same as stored")
    .option("--silent", "do not prompt (requires the analysis ID)")
    .action(analysisInfo)
    .addHelpText(
      "after",
      `
    The analysis token authenticates as the analysis, so it is omitted unless
    --show-token asks for it. Only analyses running in external mode have one.

    --raw also surfaces timeout, secrets and console, which the API returns but
    the SDK types do not declare.

Example:
    $ tagoio analysis-info 62151835435d540010b768c4
    $ tagoio analysis-info 62151835435d540010b768c4 --json
    $ tagoio analysis-info 62151835435d540010b768c4 --show-token
       `,
    );

  program
    .command("analysis-create")
    .alias("an-crt")
    .description("create a new analysis.")
    .argument("[name]", "name of the analysis")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--description <description>", "what the analysis does")
    .option("--runtime <runtime>", "node-rt2025, python-rt2025, deno-rt2025, bun-rt2026, luau-rt2026, node-legacy, python-legacy, node, python or other")
    .option("--run-on <location>", "tago or external (default: tago)")
    .option("--inactive", "create the analysis deactivated")
    .option("--enable-endpoint", "turn on the analysis' HTTP Endpoint (Luau only)")
    .option("--endpoint-access <access>", "who can call the Endpoint: token (default) or public")
    .option("--var <KEY=VALUE>", "environment variable to set (repeatable)", cmdRepeatableValue, [])
    .option("-k, --tagkey [key]", "tag key to set (pairs with --tagvalue by index)", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to set", cmdRepeatableValue, [])
    .option("--silent", "do not prompt (requires the name)")
    .option("--json", "return result as json")
    .action(analysisCreate)
    .addHelpText(
      "after",
      `
    Creates the analysis without a script. Upload one afterwards with
    'analysis-deploy'.

    The runtime defaults to node-rt2025. The API's own default is node-legacy,
    which would quietly put new analyses on the legacy runtime.

    Variable values are always sent as strings: --var RETRIES=3 stores "3".

    Analyses are NOT scheduled here — the interval field the API exposes is
    silently ignored. Schedule one with an action instead:
    'action-create "<name>" --type schedule --cron "0 9 * * *" --script <id>'.

    --enable-endpoint gives the analysis an HTTP URL at
    {API URL}/endpoint/{analysis id}. Endpoints run on Luau only; the API
    refuses them on other runtimes. Access defaults to token. With public,
    anyone who has the URL can run the code without a token, using the
    analysis' own permissions.

    A Run user or analysis that calls the Endpoint with its token also needs
    the call_endpoint action on this analysis, in both access modes:
      $ tagoio access-management-create "Call Orders API" \\
          --permissions '[{"effect":"allow","action":["call_endpoint"],"resource":["analysis","id","<analysis-id>"]}]' \\
          --targets '[["run_user","id","<run-user-id>"]]'

Example:
    $ tagoio analysis-create "Daily Report"
    $ tagoio analysis-create "Webhook Handler" --run-on external
    $ tagoio analysis-create "Sync" --runtime python-rt2025 --var API_URL=https://x.com
    $ tagoio analysis-create "Orders API" --runtime luau-rt2026 --enable-endpoint
       `,
    );

  program
    .command("analysis-edit")
    .alias("an-ed")
    .description("edit an analysis: rename it, change its runtime, timeout, variables, state, endpoint or tags.")
    .argument("[ID]", "ID of your analysis")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--name <name>", "new name")
    .option("--description <description>", 'what the analysis does; pass "" to clear it')
    .option("--runtime <runtime>", "re-uploads the script under a new runtime; see the note below")
    .option("--run-on <location>", "tago or external")
    .option("--timeout <ms>", "how long each run may take, in milliseconds (30000 to 840000)")
    .option("--activate", "mark the analysis active")
    .option("--deactivate", "mark the analysis inactive")
    .option("--var <KEY=VALUE>", "environment variable to set (repeatable, replaces the set)", cmdRepeatableValue, [])
    .option("--clear-vars", "remove every environment variable")
    .option("--enable-endpoint", "turn on the analysis' HTTP Endpoint (Luau only)")
    .option("--disable-endpoint", "turn off the analysis' HTTP Endpoint")
    .option("--endpoint-access <access>", "who can call the Endpoint: token or public")
    .option("-k, --tagkey [key]", "tag key to set (pairs with --tagvalue by index)", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to set", cmdRepeatableValue, [])
    .option("--merge-tags", "keep existing tags; a key passed keeps only the new value, even if it was stored more than once (repeated keys are not added)")
    .option("--append-tags", "keep existing tags; a key passed is added again with the new value (repeated keys allowed)")
    .option("--silent", "do not prompt (requires the analysis ID)")
    .option("--json", "return result as json")
    .action(analysisEdit)
    .addHelpText(
      "after",
      `
    Tags and variables REPLACE the existing set by default. To keep the tags
    you do not name, pass --merge-tags (a key passed keeps only the new value) or
    --append-tags (a key passed is added again, so repeated keys are allowed).
    There is no equivalent for variables, so pass every one you want to keep.

    --runtime works by re-uploading the analysis' existing script under the new
    language, because that upload is what actually sets the runtime — a plain
    field update reports success and changes nothing. The script itself is
    preserved byte-for-byte, and the version number advances. The API checks
    the script against the new runtime, so switching to Luau works only when
    the existing script is already valid Luau.

    That means the analysis needs a script already: on an empty one, --runtime
    fails and points at 'analysis-deploy'. To start on a given runtime instead,
    pass --runtime to 'analysis-create'.

    Use 'analysis-mode' to change run_on across many analyses at once.

    --timeout takes milliseconds: 300000 is 5 minutes. The API accepts 30000
    (30 seconds) to 840000 (14 minutes) and refuses anything outside that.
    Read the current value with 'analysis-info <id> --raw'.

    The Endpoint flags change only what they name: --endpoint-access alone keeps
    the Endpoint on or off as it was. Endpoints run on Luau only, and switching
    the analysis to another runtime turns its Endpoint off. With public access,
    anyone who has the URL can run the code without a token. Run users and
    analyses calling it also need the call_endpoint action in an access policy;
    see 'analysis-create --help'.

Example:
    $ tagoio analysis-edit 62151835435d540010b768c4 --name "Renamed"
    $ tagoio analysis-edit 62151835435d540010b768c4 --deactivate
    $ tagoio analysis-edit 62151835435d540010b768c4 --timeout 300000
    $ tagoio analysis-edit 62151835435d540010b768c4 --runtime python-rt2025
    $ tagoio analysis-edit 62151835435d540010b768c4 --var A=1 --var B=2
    $ tagoio analysis-edit 62151835435d540010b768c4 -k env -v prod --merge-tags
    $ tagoio analysis-edit 62151835435d540010b768c4 --enable-endpoint --endpoint-access token
       `,
    );

  program
    .command("analysis-endpoint-call")
    .alias("an-call")
    .description("call a route of an analysis' HTTP Endpoint and print the response.")
    .argument("[ID]", "ID of the analysis")
    .argument("[path]", "route after the analysis ID, such as /orders/list")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--method <method>", "GET, POST, PUT, PATCH or DELETE (default: GET)")
    .option("--query <key=value>", "query string parameter (repeatable)", cmdRepeatableValue, [])
    .option("--body <text>", "request body; sent as JSON when it parses as JSON")
    .option("--body-file <path>", "read the request body from a file")
    .option("--content-type <type>", "Content-Type of the body, such as text/plain or application/x-www-form-urlencoded")
    .option("--as <run-user-id>", "call as this Run user instead of with the profile token")
    .option("--json", "print { status, headers, body } instead of the body alone")
    .action(analysisEndpointCall)
    .addHelpText(
      "after",
      `
    Sends the request to {API URL}/endpoint/{analysis id}{path} and prints the
    response body on stdout and the HTTP status on stderr. A 4xx or 5xx status
    exits 1. The token goes in the "token" header and is never printed.

    A body that parses as JSON goes out as application/json, and any other
    body as text/plain. --content-type sets the header instead: text/plain
    sends a body such as 42 as text, and application/x-www-form-urlencoded
    sends a form body such as "name=Ana&qty=3".

    A redirect is not followed: the 3xx status and its Location are printed
    on stderr, and --json returns them in status and headers.

    --as signs in as the Run user with a session that expires in 5 minutes,
    so the call runs with that user's permissions. The user needs the
    call_endpoint action on the analysis in an access policy; without it the
    Endpoint answers 404. See 'analysis-create --help'.

Example:
    $ tagoio analysis-endpoint-call 62151835435d540010b768c4 /orders
    $ tagoio an-call 62151835435d540010b768c4 /orders --query status=open --query page=2
    $ tagoio an-call 62151835435d540010b768c4 /orders --method POST --body '{"qty":3}'
    $ tagoio an-call 62151835435d540010b768c4 /orders --method POST --body "qty=3" --content-type application/x-www-form-urlencoded
    $ tagoio an-call 62151835435d540010b768c4 /me --as 6420a1b2c3d4e5f601234567 --json
       `,
    );

  program
    .command("analysis-delete")
    .alias("an-dlt")
    .description("permanently delete an analysis.")
    .argument("[ID]", "ID of your analysis")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-y, --yes", "skip the delete confirmation")
    .option("--silent", "do not prompt (requires the analysis ID)")
    .option("--json", "return result as json")
    .action(analysisDelete)
    .addHelpText(
      "after",
      `
    The script is deleted with the analysis, and any Action that runs this
    analysis will stop firing.

Example:
    $ tagoio analysis-delete 62151835435d540010b768c4
    $ tagoio analysis-delete 62151835435d540010b768c4 -y
       `,
    );

  program
    .command("analysis-deploy")
    .alias("deploy")
    .summary("deploy your analysis to TagoIO")
    .description(
      `deploy your analysis to TagoIO
    Analysis must be registered in your tagoconfig.ts file first
    You can register an analysis by using ${kleur.italic("tagoio init")}`,
    )
    .argument("[name]", "partial name of the analysis in config.js")
    .allowExcessArguments(true)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-s, --silent", "will not prompt to confirm the deploy")
    .option("--deno", "Force build for Deno runtime", false)
    .option("--node", "Force build for Node.js runtime", false)
    .option("--luau", "Force build for Luau runtime (bundles with darklua)", false)
    .option("--all", "deploy every analysis from tagoconfig.json without prompting", false)
    .option("-t, --token <profile-token>", "profile token for this run (bypasses lock file, for CI/CD)")
    .action(deployAnalysis)
    .addHelpText(
      "after",
      `
Example:
    $ tagoio deploy dashboard-handler
    $ tagoio deploy dashboard-handler --deno
    $ tagoio deploy dashboard-handler --node
    $ tagoio deploy uplink-handler --luau
    $ tagoio deploy --all                                       # deploy every analysis from tagoconfig.json
    $ tagoio deploy --all --env stage                              # deploy all to the stage environment
    $ tagoio deploy --all --env prod -t $TAGOIO_TOKEN --silent     # pipeline-friendly: no prompts, no lock file needed
    $ tagoio deploy --node
    $ tagoio deploy --deno`,
    );

  program
    .command("analysis-run")
    .alias("run")
    .summary("run your TagoIO analysis from your machine.")
    .description(
      `run your TagoIO analysis from your machine.
    If name is not provided, you will be prompted to select which analysis you want to run.

    Note: Analysis will automatically be edited to run in external at TagoIO side.
    To change it back to run at TagoIO, use ${kleur.italic("tagoio am")}`,
    )
    .argument("[name]", "partial name of the analysis in config.js")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-d, --debug", "run with --inspector for debug")
    .option("-c, --clear", "Will clear screen on restart")
    .option("--tsnd", "run with ts-node-dev if installed globally")
    .option("--deno", "Force build for Deno runtime", false)
    .option("--node", "Force build for Node.js runtime", false)
    .option("--no-interactive", "disable single-key shortcuts (q/h/r/c); shortcuts default on when stdin is a TTY")
    .action(runAnalysis)
    .addHelpText(
      "after",
      `
    Shortcuts (when stdin is a TTY, opt out with --no-interactive):
      r           restart the analysis
      c           clear the screen
      h, ?        show shortcut help
      q, Ctrl-C   quit (press Ctrl-C twice within 2s to force quit)

Example:
    $ tagoio run dashboard-handler
    $ tagoio run dash
    $ tagoio run dashboard-handler -d
    $ tagoio run dashboard-handler -d -c
    $ tagoio run dashboard-handler --deno
    $ tagoio run dashboard-handler --node
    $ tagoio run --deno
    $ tagoio run --node
    $ tagoio run dashboard-handler --no-interactive   # CI / piped logs
       `,
    );

  program
    .command("analysis-trigger")
    .alias("at")
    .description("run an analysis on TagoIO, optionally with a scope")
    .argument("[name]", "analysis ID, or partial name of the analysis in tagoconfig")
    .option("--scope <json>", "scope as JSON: an object or an array")
    .option("--scope-file <file>", "read the scope JSON from a file, such as /dev/stdin")
    .addOption(new Option("--json [json]", "older name of --scope").hideHelp())
    .option("--tago", "pick analysis directly from TagoIO list")
    .option("--env, --environment [environment]", "environment from config.js")
    .action(triggerAnalysis)
    .addHelpText(
      "after",
      `
    The scope is sent as parsed JSON. TagoIO wraps anything that is not an
    array in one, so an object reaches the analysis as [object]. An analysis
    ID works from any folder; a name needs the project's tagoconfig.

Example:
    $ tagoio analysis-trigger dash
    $ tagoio analysis-trigger 62151835435d540010b768c4 --scope '{"route":"report"}'
    $ tagoio analysis-trigger dash --scope '[{"variable":"test","value":1}]'
    $ tagoio analysis-trigger dash --scope-file scope.json`,
    );

  program
    .command("analysis-console")
    .alias("ac")
    .description("connect to your Analysis Console")
    .argument("[name]", "partial name of the analysis in config.js")
    .option("--env, --environment [environment]", "environment from config.js")
    .action(connectAnalysisConsole)
    .addHelpText(
      "after",
      `

Example:
    $ tagoio analysis-console 62151835435d540010b768c4`,
    );

  program
    .command("analysis-duplicate")
    .alias("ad")
    .description("duplicate your Analysis")
    .argument("[ID]", "ID of the analysis")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--name [string]", "new name for the Analysis")
    .action(duplicateAnalysis)
    .addHelpText(
      "after",
      `

Example:
    $ tagoio analysis-duplicate 62151835435d540010b768c4 --name "Duplicated Analysis"`,
    );

  program
    .command("analysis-mode")
    .alias("am")
    .summary("change an analysis or group of analysis to run on tago/external")
    .description(
      `change an analysis or group of analysis to run on tago/external

    If name is not provided, you will be prompted to select which analysis you want to update.
    Analysis in external mode are displayed first.`,
    )
    .argument("[name]", "partial analysis name to filter the list")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-f, --filterMode [external/tago]", "show only analysis in external/tago")
    .option("-m, --mode [external/tago]", "set as external or tago")
    .action(analysisSetMode)
    .addHelpText(
      "after",
      `

Example:
     $ tagoio analysis-duplicate 62151835435d540010b768c4 --name "Duplicated Analysis"`,
    );

  return program;
}

export { analysisCommands };
