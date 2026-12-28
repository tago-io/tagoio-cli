import { DeviceQuery, Resources, TagsObj } from "@tago-io/sdk";
import kleur from "kleur";

import { getEnvironmentConfig } from "../../lib/config-file.js";
import { errorHandler, infoMSG, successMSG } from "../../lib/messages.js";

/**
 * Maps an array of tags to an array of objects with key-value pairs.
 * @param tags - The array of tags to be mapped.
 * @param opt - An object with options for the mapping.
 * @param opt.raw - If true, returns the original array of tags.
 * @returns An array of objects with key-value pairs.
 */
function mapTags(tags: TagsObj[], opt: { [key: string]: any }): any[] {
  if (opt.raw) {
    return tags;
  }

  return tags.map((x) => ({ [x.key]: x.value }));
}

/**
 * Maps a Date object to a formatted string.
 * @param date - The Date object to be formatted.
 * @param opt - An optional object with formatting options.
 * @param opt.raw - If true, returns the ISO string representation of the date.
 * @returns A formatted string representation of the date, or undefined if the date is null.
 */
function mapDate(date: Date | null, opt: { [key: string]: any }): string | undefined {
  if (opt.raw) {
    return date?.toISOString();
  }
  return date ? `${date?.toLocaleDateString()} ${date?.toLocaleTimeString()}` : undefined;
}

/**
 * Adds repeatable tags to the device query filter.
 * @param rawFilter - The device query filter to add the tags to.
 * @param keys - An array of tag keys.
 * @param values - An array of tag values.
 */
function repeatableTags(rawFilter: DeviceQuery, { keys, values }: { keys: string[]; values: string[] }) {
  if (!rawFilter.filter) {
    rawFilter.filter = {};
  }

  if (!rawFilter.filter.tags) {
    rawFilter.filter.tags = [];
  }

  const maxRows = Math.max(keys.length, values.length);
  for (let i = 0; i <= maxRows; i++) {
    const newTag: Partial<TagsObj> = {};
    if (keys[i]) {
      newTag.key = keys[i];
    }
    if (values[i]) {
      newTag.value = values[i];
    }
    rawFilter.filter.tags.push(newTag);
  }
}

const DEFAULT_AMOUNT = 50;

interface IOptions {
  environment?: string;
  tagkey: string[];
  tagvalue: string[];
  name?: string;
  amount?: number;
  page?: number;
  stringify?: boolean;
  json?: boolean;
  raw?: boolean;
}

async function deviceList(options: IOptions) {
  const config = getEnvironmentConfig(options.environment);
  if (!config || !config.profileToken) {
    errorHandler("Environment not found");
  }

  const resources = new Resources({ token: config.profileToken, region: config.profileRegion });
  const amount = options.amount ?? DEFAULT_AMOUNT;
  const page = options.page ?? 1;
  const filter: DeviceQuery = { amount, page, fields: ["id", "name", "active", "last_input"], filter: { tags: [{}] } };
  if (filter.filter && options.name) {
    filter.filter.name = `*${options.name}*`;
  }

  repeatableTags(filter, { keys: options.tagkey, values: options.tagvalue });
  const deviceList = await resources.devices.list(filter).catch(errorHandler);
  if (!deviceList) {
    return;
  }

  const machineMode = Boolean(options.json || options.stringify);
  const resultList = deviceList.map((x) => ({
    ...x,
    tags: machineMode ? mapTags(x.tags, options) : x.tags.length,
    last_input: mapDate(x.last_input as Date, options),
  }));

  if (options.stringify) {
    process.stdout.write(`${JSON.stringify(resultList, null, 2)}\n`);
  } else if (options.json) {
    process.stdout.write(`${JSON.stringify(resultList)}\n`);
  } else {
    console.table(resultList);
  }
  successMSG(`${kleur.cyan(deviceList.length)} devices found.`);
  // A full page is the only sign that another one exists: the API sends no total.
  if (deviceList.length === amount) {
    infoMSG(`There may be more devices: pass --amount ${amount} --page ${page + 1}.`);
  }
}

export { deviceList, mapDate, mapTags };
