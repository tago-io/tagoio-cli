import { Command } from "commander";

import { cmdRepeatableValue } from "../../lib/commander-repeatable.js";
import { copyTabWidgets } from "./copy-tab.js";
import { dashboardCreate } from "./dashboard-create.js";
import { dashboardDelete } from "./dashboard-delete.js";
import { dashboardEdit } from "./dashboard-edit.js";
import { dashboardInfo } from "./dashboard-info.js";
import { dashboardList } from "./dashboard-list.js";
import { dashboardTab } from "./dashboard-tab.js";

function handleNumber(value: string, _previous: unknown) {
  // `Number("")` is 0, so an empty value would pass as a number.
  if (value.trim() === "" || Number.isNaN(Number(value))) {
    throw `${value} is not a number`;
  }
  return Number(value);
}

function dashboardCommands(program: Command) {
  program.command("Dashboards Header");

  program
    .command("dashboard-list")
    .alias("db-ls")
    .description("get the list of dashboards.")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-n, --name [name]", "partial label of the dashboard")
    .option("-k, --tagkey [key]", "tag key to filter in", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to filter in", cmdRepeatableValue, [])
    .option("--amount <number>", "how many dashboards to fetch (default: 100)", handleNumber)
    .option("--page <number>", "page of results, starting at 1", handleNumber)
    .option("--order-by <field>", "label, created_at or updated_at")
    .option("--order <direction>", "asc or desc (default: asc)")
    .option("-s, --stringify", "return list as text")
    .option("--json", "return json list")
    .option("--raw", "get object the same as stored")
    .action(dashboardList)
    .addHelpText(
      "after",
      `
    The type column tells Normal ("dashboard") and Blueprint ("blueprint")
    dashboards apart. The API has no type filter, so there is no --type flag.

Example:
    $ tagoio dashboard-list
    $ tagoio db-ls --name fleet --order-by updated_at --order desc
       `,
    );

  program
    .command("dashboard-info")
    .alias("db-nf")
    .description("get information about a dashboard, including its tabs and Blueprint slots.")
    .argument("[ID]", "ID of your dashboard")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--json", "return result as json")
    .option("--raw", "get object the same as stored")
    .option("--silent", "do not prompt (requires the dashboard ID)")
    .action(dashboardInfo)
    .addHelpText(
      "after",
      `
    Lists the tabs with their keys, which 'widget-create --tab' takes, and the
    Blueprint slots with their IDs, which widget data sources and filters use.
    --json returns the whole dashboard record, including its arrangement.

Example:
    $ tagoio dashboard-info 62151835435d540010b768c4
    $ tagoio db-nf 62151835435d540010b768c4 --json
       `,
    );

  program
    .command("dashboard-create")
    .alias("db-crt")
    .description("create a new Normal or Blueprint dashboard.")
    .argument("[label]", "label of the dashboard")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--blueprint", "create a Blueprint dashboard instead of a Normal one")
    .option("--blueprint-devices <json>", "Blueprint slots as a JSON array (needs --blueprint)")
    .option("--blueprint-devices-file <path>", "read the Blueprint slots from a JSON file instead")
    .option("--blueprint-device-behavior <always|more_than_one>", "when each device selector shows (needs --blueprint)")
    .option("--tab <key=Label>", "tab to create (repeatable)", cmdRepeatableValue, [])
    .option("--tabs <json>", "tabs as a JSON array, for a type such as single_widget")
    .option("--tabs-file <path>", "read the tabs from a JSON file instead")
    .option("--hidden", "hide the dashboard from the sidebar")
    .option("--icon <name|url>", 'sidebar icon: a name such as "wifi", or an https URL')
    .option("--icon-color <hex>", 'icon color, such as "#8a3120" (needs --icon)')
    .option("-k, --tagkey [key]", "tag key to set (pairs with --tagvalue by index)", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to set", cmdRepeatableValue, [])
    .option("--silent", "do not prompt (requires the label)")
    .option("--json", "return result as json")
    .action(dashboardCreate)
    .addHelpText(
      "after",
      `
    The type cannot change after the dashboard is created.

    --tab key=Label makes a normal tab. --tabs takes the full tab objects, for
    a tab type: { "key", "value", "type" }, where "type" is "" for a normal
    tab, "hidden" for a tab users do not see, "single_widget" for a tab whose
    one widget fills the screen, or "link" for a tab that opens the URL in
    its "link" field. 'dashboard-tab' changes one tab without JSON.

    A tab's "conditions" limit who sees it in TagoRUN: [{ "resource": "user",
    "key", "value" }] matches the user's tags, and a user matching any one
    condition sees the tab. A tab without conditions shows to everyone.

    A Blueprint slot is { "name", "type": "device" | "entity", "conditions":
    [{ "key", "value" }] }, matching the tags of the devices or entities it
    offers. Leave out "id": the API assigns one, shown by 'dashboard-info'.
    "filter_conditions": [{ "type": "tag_match", "tag_key", "blueprint_device" }]
    narrows a slot by another: "blueprint_device" is the other slot's name
    (not its ID), and only options whose "tag_key" tag holds the ID picked
    there are offered.

    --blueprint-device-behavior is the Admin's "Show each device selector":
    "always" (the default) shows every selector; "more_than_one" hides a
    selector with one option or none, and the whole bar when every selector
    is hidden.

Example:
    $ tagoio dashboard-create "Fleet Overview" --tab main=Overview --tab alerts=Alerts
    $ tagoio db-crt "Customer" --blueprint \\
        --blueprint-devices '[{"name":"customer","type":"device","conditions":[{"key":"device_type","value":"customer"}]}]' \\
        --blueprint-device-behavior more_than_one
       `,
    );

  program
    .command("dashboard-edit")
    .alias("db-ed")
    .description("edit a dashboard: rename it, replace its tabs or Blueprint slots, show or hide it, or change its tags.")
    .argument("[ID]", "ID of your dashboard")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--label <label>", "new label")
    .option("--tab <key=Label>", "replace the tabs (repeatable)", cmdRepeatableValue, [])
    .option("--tabs <json>", "replace the tabs with a JSON array, for a type such as single_widget")
    .option("--tabs-file <path>", "read the tabs from a JSON file instead")
    .option("--blueprint-devices <json>", "replace the Blueprint slots with a JSON array (Blueprint dashboards only)")
    .option("--blueprint-devices-file <path>", "read the Blueprint slots from a JSON file instead")
    .option("--blueprint-device-behavior <always|more_than_one>", "when each device selector shows (Blueprint dashboards only)")
    .option("--visible", "show the dashboard in the sidebar")
    .option("--hidden", "hide the dashboard from the sidebar")
    .option("--icon <name|url>", 'sidebar icon: a name such as "wifi", or an https URL (keeps the stored color)')
    .option("--icon-color <hex>", 'icon color, such as "#8a3120" (keeps the stored icon)')
    .option("--header-autohide", "fold the title bar into a thin bar that shows on hover")
    .option("--no-header-autohide", "always show the title bar")
    .option("--background <color>", 'background color, such as "#F5F7F8", or "default" for the TagoRUN background')
    .option("-k, --tagkey [key]", "tag key to set (pairs with --tagvalue by index)", cmdRepeatableValue, [])
    .option("-v, --tagvalue [value]", "tag value to set", cmdRepeatableValue, [])
    .option("--merge-tags", "keep existing tags; a key passed keeps only the new value, even if it was stored more than once (repeated keys are not added)")
    .option("--append-tags", "keep existing tags; a key passed is added again with the new value (repeated keys allowed)")
    .option("--silent", "do not prompt (requires the dashboard ID)")
    .option("--json", "return result as json")
    .action(dashboardEdit)
    .addHelpText(
      "after",
      `
    --tab and --blueprint-devices REPLACE the stored list. Pass every tab or
    slot you want to keep: widgets on a tab key you drop stop showing, and a
    slot needs its "id" kept so widgets bound to it keep working.
    'dashboard-info --json' shows the current lists.

    A tab's "conditions" limit who sees it in TagoRUN; see 'dashboard-create --help'.
    To change one tab and keep the rest, use 'dashboard-tab'.

    --blueprint-device-behavior is the Admin's "Show each device selector";
    see 'dashboard-create --help'.

    --header-autohide is the Admin's Auto-hide title bar. It applies to
    everyone who opens the dashboard, in the Admin and in TagoRUN; the TagoRUN
    mobile app keeps showing the title bar.

    --background is the color in the Admin's Customize theme. "default" removes
    it, and the dashboard shows the TagoRUN default background again.

Example:
    $ tagoio dashboard-edit 62151835435d540010b768c4 --label "Fleet"
    $ tagoio db-ed 62151835435d540010b768c4 --icon wifi --icon-color "#8a3120"
    $ tagoio db-ed 62151835435d540010b768c4 --tab main=Overview --tab map=Map
    $ tagoio db-ed 62151835435d540010b768c4 --tabs '[{"key":"app","value":"App","type":"single_widget"}]'
    $ tagoio db-ed 62151835435d540010b768c4 --tabs-file tabs.json
    $ tagoio db-ed 62151835435d540010b768c4 --blueprint-devices-file slots.json
    $ tagoio db-ed 62151835435d540010b768c4 --blueprint-device-behavior always
    $ tagoio db-ed 62151835435d540010b768c4 --header-autohide
    $ tagoio db-ed 62151835435d540010b768c4 --background "#F5F7F8"
       `,
    );

  program
    .command("dashboard-tab")
    .alias("db-tab")
    .description("list a dashboard's tabs, or change one tab's type, label or link and keep the rest.")
    .argument("[dashboard]", "ID of your dashboard")
    .argument("[tab-key]", "key of the tab to change; leave out to list the tabs")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("--type <type>", "dashboard, link, hidden or single_widget")
    .option("--label <label>", "name shown on the tab")
    .option("--link <url>", "https:// URL a link tab opens")
    .option("--create", "add the tab instead of changing an existing one")
    .option("--silent", "do not prompt (requires the dashboard ID)")
    .option("--json", "return result as json")
    .action(dashboardTab)
    .addHelpText(
      "after",
      `
    The tab types match the Admin's Type field:
      dashboard      shows the tab's widgets (the default)
      link           opens --link instead of showing widgets
      hidden         keeps the tab out of the tab bar
      single_widget  one widget fills the tab; with no widgets or more than
                     one, it works like a dashboard tab

    Only the named tab changes. The others, and the tab's visibility
    conditions, are kept. A new tab from --create goes last and, without
    --label, is named after its key. Widgets are placed on a tab by its key,
    which 'widget-create --tab' takes.

Example:
    $ tagoio dashboard-tab 62151835435d540010b768c4
    $ tagoio db-tab 62151835435d540010b768c4 map --type single_widget
    $ tagoio db-tab 62151835435d540010b768c4 docs --create --type link --label Docs --link https://docs.tago.io
       `,
    );

  program
    .command("dashboard-delete")
    .alias("db-dlt")
    .description("permanently delete a dashboard and its widgets.")
    .argument("[ID]", "ID of your dashboard")
    .option("--env, --environment [environment]", "environment from config.js")
    .option("-y, --yes", "skip the delete confirmation")
    .option("--silent", "do not prompt (requires the dashboard ID)")
    .option("--json", "return result as json")
    .action(dashboardDelete)
    .addHelpText(
      "after",
      `
    Every widget on the dashboard is deleted with it, including the source of
    its custom widgets.

Example:
    $ tagoio dashboard-delete 62151835435d540010b768c4
    $ tagoio db-dlt 62151835435d540010b768c4 -y
       `,
    );

  program
    .command("copy-tab")
    .description("copy a tab of a dashboard to another tab")
    .argument("[dashboardID]", "ID of the dashboard")
    .option("--from [tabID]", "ID of the Tab to copy")
    .option("--to [tabID]", "ID of the Tab to paste")
    .option("--env, --environment [environment]", "environment from config.js")
    .action(copyTabWidgets)
    .addHelpText(
      "after",
      `
      Running this command will completely erase the target tab and replace it with a copy of the source tab.

Example:
    $ tagoio copy-tab
    $ tagoio copy-tab 62151835435d540010b768c4 --from 1688653060637 --to 2688653060638
    $ tagoio copy-tab 62151835435d540010b768c4 --env dev
       `,
    );
}

export { dashboardCommands };
