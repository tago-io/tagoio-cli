import { InvalidArgumentError, type Command } from "commander";

import { cmdRepeatableValue } from "../../lib/commander-repeatable.js";
import { parseWholeNumber } from "../../lib/parse-whole-number.js";
import { integrationCreate } from "./integration-create.js";
import { integrationDelete } from "./integration-delete.js";
import { integrationEdit } from "./integration-edit.js";
import { integrationInfo } from "./integration-info.js";
import { CONNECTOR, NETWORK, type IntegrationKind } from "./integration-kind.js";
import { integrationList } from "./integration-list.js";

interface FamilySpec {
  kind: IntegrationKind;
  /** Section heading in `tagoio --help`. */
  header: string;
  /** Alias prefix: `cn` gives cn-ls, cn-nf, cn-crt, cn-ed, cn-dlt. */
  aliasPrefix: string;
}

const EXAMPLE_ID = "62151835435d540010b768c4";

/**
 * `--amount 0` would fall back to the SDK's default of 20, so only positive
 * integers pass. `InvalidArgumentError` makes commander exit 1; a thrown string
 * prints the message and still exits 0.
 */
function handlePositiveInteger(value: string, _previous: unknown): number {
  const amount = parseWholeNumber(value);
  if (!(amount >= 1)) {
    throw new InvalidArgumentError(`${value} is not a positive integer`);
  }
  return amount;
}

const PAYLOAD_DECODER_HELP = `
    The payload decoder is the parser that runs on every uplink. Pass the
    JavaScript file with --payload-decoder. Read it back with the info command
    and --payload-decoder-out, edit it, and send it again.

    --payload-decoder /dev/stdin reads the code from a pipe. A pipe leaves no
    terminal for prompts, so pass the name or ID and every other input too.`;

/** Connectors only: the networks the connector runs on. */
function addNetworkOption(command: Command, kind: IntegrationKind, note: string): void {
  if (kind.hasNetworks) {
    command.option("--network <id>", `network the connector runs on; repeat for more than one${note}`, cmdRepeatableValue, []);
  }
}

function createHelp(kind: IntegrationKind): string {
  const networkFlag = kind.hasNetworks ? ` --network ${EXAMPLE_ID}` : "";
  const networkNote = kind.hasNetworks ? "\n\n    A connector needs at least one network." : "";
  return `${PAYLOAD_DECODER_HELP}${networkNote}

Example:
    $ tagoio ${kind.noun}-create "My ${kind.title}"${networkFlag}
    $ tagoio ${kind.noun}-create "My ${kind.title}"${networkFlag} --payload-decoder parser.js
       `;
}

function editHelp(kind: IntegrationKind): string {
  return `${PAYLOAD_DECODER_HELP}

Example:
    $ tagoio ${kind.noun}-edit ${EXAMPLE_ID} --payload-decoder parser.js
    $ tagoio ${kind.noun}-edit ${EXAMPLE_ID} --name "New Name"
    $ tagoio ${kind.noun}-edit ${EXAMPLE_ID} --remove-payload-decoder
       `;
}

function registerList(program: Command, { kind, aliasPrefix }: FamilySpec): void {
  program
    .command(`${kind.noun}-list`)
    .alias(`${aliasPrefix}-ls`)
    .description(`list the profile's own ${kind.noun}s, or the public catalog too.`)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-n, --name <name>", `partial name of the ${kind.noun}`)
    .option("--public", `include public ${kind.noun}s from the TagoIO catalog`)
    .option("--amount <number>", `how many ${kind.noun}s to fetch (default: 100)`, handlePositiveInteger)
    .option("--json", "return json list")
    .action((options) => integrationList(kind, options))
    .addHelpText(
      "after",
      `
    Public ${kind.noun}s from the TagoIO catalog are left out unless --public
    is passed.${kind.hasNetworks ? "" : " A connector often runs on a catalog network: find its ID with\n    network-list --public --name <name>."}

Example:
    $ tagoio ${kind.noun}-list
    $ tagoio ${kind.noun}-list --name lora --json
    $ tagoio ${kind.noun}-list --public --name lora
       `,
    );
}

function registerInfo(program: Command, { kind, aliasPrefix }: FamilySpec): void {
  program
    .command(`${kind.noun}-info`)
    .alias(`${aliasPrefix}-nf`)
    .description(`get information about a ${kind.noun}, or write its payload decoder to a file.`)
    .argument("[ID]", `ID of your ${kind.noun}`)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--payload-decoder-out <file>", "write the decoded payload decoder to a file, or to stdout with -")
    .option("--json", `return result as json, without prompts (requires the ${kind.noun} ID)`)
    .option("--silent", `do not prompt (requires the ${kind.noun} ID)`)
    .action((id, options) => integrationInfo(kind, id, options))
    .addHelpText(
      "after",
      `
    --json leaves out the payload decoder. --payload-decoder-out writes the
    decoded JavaScript and nothing else.

Example:
    $ tagoio ${kind.noun}-info ${EXAMPLE_ID}
    $ tagoio ${kind.noun}-info ${EXAMPLE_ID} --payload-decoder-out parser.js
    $ tagoio ${kind.noun}-info ${EXAMPLE_ID} --payload-decoder-out - | less
       `,
    );
}

function registerCreate(program: Command, { kind, aliasPrefix }: FamilySpec): void {
  const command = program
    .command(`${kind.noun}-create`)
    .alias(`${aliasPrefix}-crt`)
    .description(`create a ${kind.noun}, optionally with its payload decoder.`)
    .argument("[name]", `name of the ${kind.noun}`)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--description <text>", `description of the ${kind.noun}`);
  addNetworkOption(command, kind, "");
  command
    .option("--payload-decoder <file>", "JavaScript file with the payload decoder")
    .option("--silent", "do not prompt (requires every input as an argument or flag)")
    .option("--json", "return result as json, without prompts (requires every input as an argument or flag)")
    .action((name, options) => integrationCreate(kind, name, options))
    .addHelpText("after", createHelp(kind));
}

function registerEdit(program: Command, { kind, aliasPrefix }: FamilySpec): void {
  const fields = kind.hasNetworks ? "name, description, networks or payload decoder" : "name, description or payload decoder";
  const command = program
    .command(`${kind.noun}-edit`)
    .alias(`${aliasPrefix}-ed`)
    .description(`edit a ${kind.noun}'s ${fields}.`)
    .argument("[ID]", `ID of your ${kind.noun}`)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-n, --name <name>", `new ${kind.noun} name`)
    .option("--description <text>", `new ${kind.noun} description`);
  addNetworkOption(command, kind, ". Replaces the current list");
  command
    .option("--payload-decoder <file>", "JavaScript file with the new payload decoder")
    .option("--remove-payload-decoder", "clear the payload decoder")
    .option("--silent", `do not prompt (requires the ${kind.noun} ID)`)
    .option("--json", `return result as json, without prompts (requires the ${kind.noun} ID)`)
    .action((id, options) => integrationEdit(kind, id, options))
    .addHelpText("after", editHelp(kind));
}

function registerDelete(program: Command, { kind, aliasPrefix }: FamilySpec): void {
  program
    .command(`${kind.noun}-delete`)
    .alias(`${aliasPrefix}-dlt`)
    .description(`permanently delete a ${kind.noun}.`)
    .argument("[ID]", `ID of your ${kind.noun}`)
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-y, --yes", "skip the delete confirmation")
    .option("--silent", `do not prompt (requires the ${kind.noun} ID)`)
    .option("--json", `return result as json, without prompts (requires the ${kind.noun} ID and -y)`)
    .action((id, options) => integrationDelete(kind, id, options))
    .addHelpText(
      "after",
      `
    The API deletes a ${kind.noun} even while ${kind.hasNetworks ? "devices use" : "connectors or devices use"} it,
    and they keep its ID. The command names them before it deletes, and
    --json lists them under still_used_by.

Example:
    $ tagoio ${kind.noun}-delete ${EXAMPLE_ID}
    $ tagoio ${kind.noun}-delete ${EXAMPLE_ID} -y
       `,
    );
}

function registerFamily(program: Command, spec: FamilySpec): void {
  program.command(`${spec.header} Header`);
  registerList(program, spec);
  registerInfo(program, spec);
  registerCreate(program, spec);
  registerEdit(program, spec);
  registerDelete(program, spec);
}

function integrationCommands(program: Command): void {
  registerFamily(program, { kind: CONNECTOR, header: "Connectors", aliasPrefix: "cn" });
  registerFamily(program, { kind: NETWORK, header: "Networks", aliasPrefix: "nw" });
}

export { handlePositiveInteger, integrationCommands };
