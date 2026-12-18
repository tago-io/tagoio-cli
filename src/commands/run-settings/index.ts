import { Command } from "commander";

import { cmdRepeatableValue } from "../../lib/commander-repeatable.js";
import { runEmailTemplateDelete } from "./run-email-template-delete.js";
import { runEmailTemplateEdit } from "./run-email-template-edit.js";
import { runEmailTemplateInfo } from "./run-email-template-info.js";
import { runEmailTemplateList } from "./run-email-template-list.js";
import { runEmailTemplateTest } from "./run-email-template-test.js";
import { runEdit } from "./run-edit.js";
import { runInfo } from "./run-info.js";
import { runSidebarAdd } from "./run-sidebar-add.js";
import { runSidebarImport } from "./run-sidebar-import.js";
import { runSidebarLayout } from "./run-sidebar-layout.js";
import { runSidebarList } from "./run-sidebar-list.js";
import { runSidebarMove } from "./run-sidebar-move.js";
import { runSidebarRemove } from "./run-sidebar-remove.js";
import { runTheme } from "./run-theme.js";

const ENV_FLAGS = "--env, --environment [environment]";
const ENV_HELP = "environment from config.js";

function appCommands(program: Command) {
  program
    .command("run-info")
    .alias("rn-nf")
    .description("show the TagoRUN name, URL, custom domain and images, and whether it is published.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--json", "return result as json")
    .action(runInfo)
    .addHelpText(
      "after",
      `
    url is the default TagoRUN address. The custom domain, when set, is the one
    users usually open; it works once its DNS records are verified.

Example:
    $ tagoio run-info
    $ tagoio run-info --json
       `,
    );

  program
    .command("run-edit")
    .alias("rn-ed")
    .description("change the TagoRUN name, logos and favicon.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--name <name>", "name of the TagoRUN application; the top of the sidebar shows --logo, not this name")
    .option("--logo <file|url>", "image at the top of the sidebar: an image URL or a local image file, not text")
    .option("--signin-logo <file|url>", "logo on the sign-in and sign-up pages (default: the sidebar logo)")
    .option("--favicon <file|url>", "icon in the browser tab")
    .option("--json", "return result as json")
    .action(runEdit)
    .addHelpText(
      "after",
      `
    The top of the sidebar always shows an image: the --logo, or the TagoRUN
    logo when none is set. It has no text-only mode, so to show a name there,
    use an image that contains the text.

    Each image is a URL or a local .png, .jpg, .jpeg, .svg or .gif file. A file
    is uploaded to the run/ folder in Files under its name plus a short hash of
    its content, and its Files URL is stored. Pass "" to clear an image.

    Only the fields you pass change. Users see the change the next time they
    load TagoRUN.

    The Admin does not show the sign-in logo, but the TagoRUN sign-in page uses
    it when it is set, and the sidebar logo otherwise.

Example:
    $ tagoio run-edit --name "Acme Monitoring"
    $ tagoio run-edit --logo ./acme-logo.svg --favicon ./acme-icon.png
    $ tagoio run-edit --signin-logo https://acme.com/brand/logo-large.png
    $ tagoio run-edit --signin-logo ""
       `,
    );

  program
    .command("run-theme")
    .alias("rn-thm")
    .description("show or change the TagoRUN colors: base palette, default mode and Light and Dark colors.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--preset <palette>", "base palette: default, high-contrast, eye-comfort or classic")
    .option("--default-mode <mode>", "mode TagoRUN opens in: light, dark or system")
    .option("--light <key=color>", "Light mode color, such as primary=#006DC2; key= resets it (repeatable)", cmdRepeatableValue, [])
    .option("--dark <key=color>", "Dark mode color, such as primary=#E4572E; key= resets it (repeatable)", cmdRepeatableValue, [])
    .option("--json", "return result as json")
    .action(runTheme)
    .addHelpText(
      "after",
      `
    Without flags it shows the current palette. Colors you set override the
    base palette for one mode; colors you never set follow the palette, so
    changing --preset keeps your overrides.

    Color keys, as the Admin names them under Theme > Colors:
      Page:    background, foreground (text), border, primary,
               primary-foreground (text on primary), ring (focus ring)
      Sidebar: sidebar, sidebar-foreground, sidebar-hover,
               sidebar-hover-foreground, sidebar-accent (selected item),
               sidebar-accent-foreground, sidebar-primary (accent),
               sidebar-primary-foreground
      Status:  success, warning, info, destructive (danger), each with a
               -foreground key for its text
      Sign-in: l-accent (button), l-accent-fg (button text), l-text,
               l-surface (form)

    Colors are six-digit hex, such as #E4572E, as the Admin saves them. Only
    the default variant is changed; variants added in the Admin are kept as
    they are.

Example:
    $ tagoio run-theme
    $ tagoio run-theme --preset classic --default-mode dark
    $ tagoio run-theme --dark primary=#E4572E --light primary=#C2410C
    $ tagoio run-theme --dark primary=
       `,
    );
}

function sidebarCommands(program: Command) {
  program
    .command("run-sidebar-list")
    .alias("rs-ls")
    .description("list the buttons in the TagoRUN sidebar.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--json", "print the buttons as stored, ready to edit and import")
    .action(runSidebarList)
    .addHelpText(
      "after",
      `
    Positions start at 1 and are what run-sidebar-move and run-sidebar-remove
    accept, along with the button id.

    To change one button, save the list, edit the file and import it back.

Example:
    $ tagoio run-sidebar-list
    $ tagoio run-sidebar-list --json > sidebar.json
       `,
    );

  program
    .command("run-sidebar-import")
    .alias("rs-imp")
    .description("replace every TagoRUN sidebar button with the ones in a JSON file.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--file <path>", "JSON array of buttons, as run-sidebar-list --json prints it")
    .option("-y, --yes", "skip the confirmation")
    .option("--silent", "do not prompt")
    .option("--json", "return result as json")
    .action(runSidebarImport)
    .addHelpText(
      "after",
      `
    The file replaces the whole sidebar. Buttons left out of it are removed.
    A file that matches the stored sidebar changes nothing and does not prompt.
    With --json, pass -y.

    Each button needs text and a type: "" (disabled), dashboard, iframe, html,
    external or wifi. Dashboard buttons need the dashboard ID in value, and the
    dashboard must exist in this profile. iframe, html and external buttons need
    a URL in value. platform_visibility, when set, is all, desktop or mobile.
    Conditions are { "tag_key": "...", "tag_value": "..." } pairs.

    width, when set, is third, half, two_thirds or full: the part of a Grid
    row the button takes. A row holds one full width, and a button that does
    not fit starts the next row. Once any button has a width, a button without
    one counts as a third and isInNewLine is ignored; with no width anywhere,
    isInNewLine starts a new row and rows hold up to three buttons.

    Buttons without an id get a new one. Other fields are saved as given.

    Only buttons the file adds or changes are checked. A button left exactly as
    it is stored passes, even if it would fail the checks above, so one broken
    button does not block editing the rest. Key order does not matter.

Example:
    $ tagoio run-sidebar-list --json > sidebar.json
    $ tagoio run-sidebar-import --file sidebar.json
    $ tagoio run-sidebar-import --file sidebar.json -y --env prod
       `,
    );

  program
    .command("run-sidebar-add")
    .alias("rs-add")
    .description("add a button to the TagoRUN sidebar.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--text <text>", "label shown with the icon (under it in Grid, beside it in List), or a dictionary key such as #APP.HOME#")
    .option("--type <type>", "disabled, dashboard, iframe, html, external or wifi")
    .option("--value <value>", "dashboard ID for dashboard, URL for iframe, html and external")
    .option("--icon <name|url>", 'icon: a name from any Admin icon set, such as "wifi", or an https URL')
    .option("--color <color>", "icon color, e.g. #A6A6A6")
    .option("--background <color>", "color of the tile behind the icon, e.g. #B58282")
    .option("--platform <platform>", "all, desktop or mobile (default: all)")
    .option("--width <width>", "part of a Grid row the button takes: third, half, two_thirds or full (default: full)")
    .option("--starts-hidden", "keep the button under the expand arrow until the user pins it")
    .option("--position <number>", "1-based position (default: last)")
    .option("-k, --tagkey <key>", "show only to users with this tag key (pairs with --tagvalue)", cmdRepeatableValue, [])
    .option("-v, --tagvalue <value>", "tag value for the matching --tagkey", cmdRepeatableValue, [])
    .option("--json", "return result as json")
    .action(runSidebarAdd)
    .addHelpText(
      "after",
      `
    A button with tag conditions is shown to users who have at least one of the
    tags. Without conditions every user sees it.

    The wifi type needs Enable setup Wi-Fi device turned on, in the Setup
    Wi-Fi Device tab under Connection Settings.

    --width sizes the tile in the Grid layout. A row holds one full width:
    three thirds, two halves, or a third and two thirds. A button that does
    not fit starts the next row, and a stored button without a width counts
    as a third. The default is full, one button per row; the Admin gives a
    new button a third. Every button this command adds has a width, so rows
    break by width, not by isInNewLine.

    --starts-hidden only has an effect when users can hide buttons; turn that
    on with run-sidebar-layout --allow-hide.

Example:
    $ tagoio run-sidebar-add --text Sensors --type dashboard --value 6ae33b88fbc322000c5ccbb8
    $ tagoio run-sidebar-add --text Docs --type external --value https://docs.tago.io --position 1
    $ tagoio run-sidebar-add --text Admin --type dashboard --value 6ae33b8810a1f8000c7eee2c -k access -v admin
    $ tagoio run-sidebar-add --text Setup --type wifi --icon wifi --background "#B58282" --starts-hidden
    $ tagoio run-sidebar-add --text Alerts --type dashboard --value 6ae33b8710a1f8000c7eedb8 --width half
       `,
    );

  program
    .command("run-sidebar-layout")
    .alias("rs-lyt")
    .description("show or change the TagoRUN sidebar layout: Grid or List, whether users can hide buttons, and the Dashboards list.")
    .argument("[layout]", "grid or list; leave out to keep the current one")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--allow-hide", "let users hide buttons marked --starts-hidden")
    .option("--no-allow-hide", "users cannot hide buttons; every button stays in view")
    .option("--dashboard-search", "show the Dashboards list with its search and sort header")
    .option("--no-dashboard-search", "show the Dashboards list without search; it disappears when it has nothing to list")
    .option("--dashboard-label <text>", 'title of the Dashboards list; "" goes back to "Dashboards"')
    .option("--json", "return result as json")
    .action(runSidebarLayout)
    .addHelpText(
      "after",
      `
    Without arguments it shows the current layout. Grid shows tiles with the
    label under the icon, sized by each button's width (see
    'run-sidebar-add --help'); List shows rows with the label beside the icon.
    The layout applies to the whole sidebar.

    Under the buttons, the Dashboards list shows the dashboards the user can
    open that no sidebar button points to. Without search, the list and its
    "Dashboards / No dashboards" title disappear when every such dashboard
    already has a button; with search, they always show. Nothing hides the
    list while a dashboard is left without a button.

Example:
    $ tagoio run-sidebar-layout
    $ tagoio run-sidebar-layout list
    $ tagoio run-sidebar-layout grid --allow-hide
    $ tagoio run-sidebar-layout --no-dashboard-search
    $ tagoio run-sidebar-layout --dashboard-label "Sites"
       `,
    );

  program
    .command("run-sidebar-remove")
    .alias("rs-rm")
    .description("remove a button from the TagoRUN sidebar.")
    .argument("[button]", "button id, or its position in run-sidebar-list")
    .option(ENV_FLAGS, ENV_HELP)
    .option("-y, --yes", "skip the confirmation")
    .option("--silent", "do not prompt")
    .option("--json", "return result as json")
    .action(runSidebarRemove)
    .addHelpText(
      "after",
      `
Example:
    $ tagoio run-sidebar-remove 3
    $ tagoio run-sidebar-remove UDTV_6pAxhwJXVwqKWPoe -y
       `,
    );

  program
    .command("run-sidebar-move")
    .alias("rs-mv")
    .description("move a TagoRUN sidebar button to another position.")
    .argument("[button]", "button id, or its position in run-sidebar-list")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--to <number>", "1-based position to move the button to")
    .option("--json", "return result as json")
    .action(runSidebarMove)
    .addHelpText(
      "after",
      `
Example:
    $ tagoio run-sidebar-move 5 --to 1
    $ tagoio run-sidebar-move UDTV_6pAxhwJXVwqKWPoe --to 2
       `,
    );
}

function emailTemplateCommands(program: Command) {
  program
    .command("run-email-template-list")
    .alias("ret-ls")
    .description("list the TagoRUN email templates.")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--json", "return json list")
    .action(runEmailTemplateList)
    .addHelpText(
      "after",
      `
Example:
    $ tagoio run-email-template-list
    $ tagoio run-email-template-list --json
       `,
    );

  program
    .command("run-email-template-info")
    .alias("ret-nf")
    .description("show the subject and body of a TagoRUN email template.")
    .argument("[key]", "template key, e.g. password_recover")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--body", "print only the body, ready to save to a file")
    .option("--json", "return result as json")
    .action(runEmailTemplateInfo)
    .addHelpText(
      "after",
      `
    The body can be Markdown or HTML. The default templates use Markdown.

Example:
    $ tagoio run-email-template-info password_recover
    $ tagoio run-email-template-info password_recover --body > password_recover.md
       `,
    );

  program
    .command("run-email-template-edit")
    .alias("ret-ed")
    .description("change the subject or body of a TagoRUN email template, or create one.")
    .argument("[key]", "template key, e.g. password_recover")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--subject <subject>", "new subject")
    .option("--file <path>", "file with the new body")
    .option("--create", "create a template with a new key (needs --subject and --file)")
    .option("--json", "return result as json")
    .action(runEmailTemplateEdit)
    .addHelpText(
      "after",
      `
    Without --create the key must already exist, so a typo in the key fails
    with the list of existing templates instead of adding an unused one.

    Templates you create can be used by key from an Analysis, through the
    email service's template option, or when creating a TagoRUN user.

    Variables such as $name$ in the subject or body are replaced when the email
    is sent.

Example:
    $ tagoio run-email-template-info password_recover --body > password_recover.md
    $ tagoio run-email-template-edit password_recover --file password_recover.md
    $ tagoio run-email-template-edit password_recover --subject "Reset your password"
    $ tagoio run-email-template-edit battery_alert --create --subject "Low battery" --file battery.md
       `,
    );

  program
    .command("run-email-template-delete")
    .alias("ret-dlt")
    .description("delete a TagoRUN email template.")
    .argument("[key]", "template key")
    .option(ENV_FLAGS, ENV_HELP)
    .option("-y, --yes", "skip the confirmation")
    .option("--silent", "do not prompt")
    .option("--json", "return result as json")
    .action(runEmailTemplateDelete)
    .addHelpText(
      "after",
      `
Example:
    $ tagoio run-email-template-delete battery_alert
    $ tagoio run-email-template-delete battery_alert -y
       `,
    );

  program
    .command("run-email-template-test")
    .alias("ret-tst")
    .description("send a test email from a TagoRUN email template to your account email.")
    .argument("[key]", "template key; leave out to test --subject and --file alone")
    .option(ENV_FLAGS, ENV_HELP)
    .option("--subject <subject>", "subject to send instead of the saved one")
    .option("--file <path>", "file to send instead of the saved body")
    .option("--json", "return result as json")
    .action(runEmailTemplateTest)
    .addHelpText(
      "after",
      `
    The test goes to the email of the TagoIO account that owns the profile.
    Variables are filled with sample values: $name$, for example, arrives as
    "John Doe".

    Pass --file to try a draft before saving it with run-email-template-edit.

Example:
    $ tagoio run-email-template-test password_recover
    $ tagoio run-email-template-test password_recover --file draft.md
    $ tagoio run-email-template-test --subject "Hello" --file draft.md
       `,
    );
}

/** Registers under the "Run" header that runUserCommands adds, so it must be called right after it. */
function runSettingsCommands(program: Command): void {
  appCommands(program);
  sidebarCommands(program);
  emailTemplateCommands(program);
}

export { runSettingsCommands };
