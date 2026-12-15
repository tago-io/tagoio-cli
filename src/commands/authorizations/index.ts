import type { Command } from "commander";

import { handlePositiveInteger } from "../../lib/parse-whole-number.js";
import { authorizationCreate } from "./authorization-create.js";
import { authorizationDelete } from "./authorization-delete.js";
import { authorizationList } from "./authorization-list.js";

const TOKEN_NOTE = `
    The token is a credential. It is not printed unless you pass --show-token,
    and --json includes it only then. The token_hash, which TagoTiP devices
    use, follows the same rule.`;

function registerCreate(program: Command): void {
  program
    .command("authorization-create")
    .alias("au-crt")
    .description("create an Authorization, the token integrations such as LoRaWAN and Sigfox use to send data.")
    .argument("<name>", "name of the Authorization")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--format <format>", "token format: standard, tagotip or tagotip-mqtt (default: standard)")
    .option("--param <value>", "Additional Parameter, sent along with the token to verify requests")
    .option("--show-token", "print the token (stdout gets the token alone)")
    .option("--json", "return result as json")
    .action(authorizationCreate)
    .addHelpText(
      "after",
      `${TOKEN_NOTE}

    With --show-token, stdout carries the token alone, and the rest goes to
    stderr, so the token can be piped without showing in the terminal.

    --format matches the Admin's Token format. The Admin hides the Additional
    Parameter for the TagoTiP formats, but the API stores it for every format.

Example:
    $ tagoio authorization-create "LoRaWAN TTN"
    $ tagoio authorization-create "TagoTiP devices" --format tagotip
    $ TOKEN=$(tagoio authorization-create "LoRaWAN TTN" --param my-code --show-token)
       `,
    );
}

function registerList(program: Command): void {
  program
    .command("authorization-list")
    .alias("au-ls")
    .description("list the profile's Authorizations.")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-n, --name <name>", "exact name, any case; use * as a wildcard, such as 'ttn*'")
    .option("--amount <number>", "how many Authorizations to fetch (default: 100)", handlePositiveInteger)
    .option("--page <number>", "page of results to fetch, starting at 1", handlePositiveInteger)
    .option("--show-token", "include each token and token_hash")
    .option("--json", "return json list")
    .action(authorizationList)
    .addHelpText(
      "after",
      `${TOKEN_NOTE}

    An Authorization whose used_by names an Analysis is that Analysis's MQTT
    Endpoint credential. Deleting it disconnects the devices that use it.

Example:
    $ tagoio authorization-list
    $ tagoio authorization-list --name 'ttn*'
    $ tagoio authorization-list --name "LoRaWAN TTN" --show-token --json
       `,
    );
}

function registerDelete(program: Command): void {
  program
    .command("authorization-delete")
    .alias("au-dlt")
    .description("delete an Authorization; integrations using its token stop sending data.")
    .argument("[name]", "name of the Authorization")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-y, --yes", "skip the delete confirmation")
    .option("--silent", "do not prompt (requires the name)")
    .option("--json", "return result as json")
    .action(authorizationDelete)
    .addHelpText(
      "after",
      `
    The Authorization is found by name, matched exactly and in any case. When
    two share a name, the command stops; run it without a name to pick one.

    Deleting an MQTT Endpoint's credential disconnects the devices that use it
    at once, and the command warns before it does.

Example:
    $ tagoio authorization-delete "LoRaWAN TTN"
    $ tagoio authorization-delete "LoRaWAN TTN" -y
       `,
    );
}

function authorizationCommands(program: Command): void {
  program.command("Authorizations Header");
  registerCreate(program);
  registerList(program);
  registerDelete(program);
}

export { authorizationCommands };
