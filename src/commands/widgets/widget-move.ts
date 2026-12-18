import { Resources } from "@tago-io/sdk";

import { getApiURL, getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, errorHandlerJSON, infoMSG, successMSG } from "../../lib/messages.js";
import { fetchCustomWidget, resolveDashboardID, resolveWidgetID } from "./widget-lookup.js";
import { checkPlacement, moveWidget, resolveTab } from "./widget-placement.js";

interface IOptions {
  environment?: string;
  dashboard?: string;
  tab?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  silent?: boolean;
  json?: boolean;
}

function failWith(message: string, code: string, useJSON?: boolean): never {
  if (useJSON) {
    errorHandlerJSON(message, code);
  }
  errorHandler(`${code}: ${message}`);
}

interface SingleWidgetCheck {
  tabs: { key: string; type?: string }[];
  arrangement: { tab?: string | null }[];
  tabKey: string | null;
  options: IOptions;
}

/**
 * On stderr, without blocking: a single_widget tab with one widget sizes it to
 * the whole tab, so a position passed for it is saved but changes nothing on
 * screen. With more than one widget the tab works like a dashboard tab.
 */
function warnSingleWidgetTab({ tabs, arrangement, tabKey, options }: SingleWidgetCheck): void {
  const positioned = [options.x, options.y, options.width, options.height].some((value) => value !== undefined);
  const singleWidget = tabs.some((tab) => tab.key === tabKey && tab.type === "single_widget");
  const alone = arrangement.filter((entry) => entry.tab === tabKey).length === 1;
  if (positioned && singleWidget && alone) {
    infoMSG(`Tab ${tabKey} is a single_widget tab: the widget fills it, so --x/--y/--width/--height have no effect.`);
  }
}

/**
 * @description Moves a custom widget to another tab, or to another position or
 * size on the dashboard grid. The position lives in the dashboard's
 * arrangement, which the API replaces as a whole, so the full array goes back.
 */
async function widgetMove(widgetArg: string | undefined, options: IOptions) {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    failWith("Environment not found", "env_not_found", options.json);
  }

  const { tab, x, y, width, height } = options;
  if ([tab, x, y, width, height].every((value) => value === undefined)) {
    failWith("Nothing to move — pass --tab, or --x, --y, --width or --height.", "no_changes", options.json);
  }

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });
  const transport = { apiURL: getApiURL(config.profileRegion), token: config.profileToken };
  const dashboardID = await resolveDashboardID(resources, options);
  const widgetID = await resolveWidgetID(resources, transport, dashboardID, widgetArg, options);
  await fetchCustomWidget(resources, dashboardID, widgetID, options);

  const dashboard = await resources.dashboards.info(dashboardID).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Dashboard with id ${dashboardID} not found: ${message}`, "not_found", options.json);
  });
  const arrangement = dashboard.arrangement ?? [];
  const current = arrangement.find((entry) => entry.widget_id === widgetID);

  // Without --tab the widget stays on its tab; resolveTab would pick the first one.
  const tabs = (dashboard.tabs ?? []) as { key: string; type?: string }[];
  const target = tab === undefined && current ? { tab: current.tab ?? null } : resolveTab(tabs, tab);
  if ("error" in target) {
    failWith(target.error, "invalid_tab", options.json);
  }

  const moved = moveWidget(arrangement, { widgetID, tab: target.tab, x, y, width, height });
  const placementError = checkPlacement(moved.entry);
  if (placementError) {
    failWith(placementError, "invalid_position", options.json);
  }

  await resources.dashboards.edit(dashboardID, { arrangement: moved.arrangement }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    failWith(`Failed to move widget ${widgetID}: ${message}`, "edit_failed", options.json);
  });
  warnSingleWidgetTab({ tabs, arrangement: moved.arrangement, tabKey: target.tab, options });

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id: widgetID, dashboard_id: dashboardID, ...moved.entry })}\n`);
    return;
  }

  const { entry } = moved;
  successMSG(`Widget ${widgetID} moved to ${entry.tab ? `tab ${entry.tab}` : "the dashboard"} at x ${entry.x}, y ${entry.y}, ${entry.width}x${entry.height}.`);
}

export { widgetMove };
