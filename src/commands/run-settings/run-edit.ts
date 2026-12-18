import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";

import type { Resources } from "@tago-io/sdk";

import { connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { successMSG, writeStatus } from "../../lib/messages.js";
import { contentTypeFor } from "../../lib/upload-folder.js";
import { saveRunSettings } from "./run-settings-lib.js";

interface EditOptions {
  environment?: string;
  name?: string;
  logo?: string;
  signinLogo?: string;
  favicon?: string;
  json?: boolean;
}

type ImageField = "logo" | "signup_logo" | "favicon";

/** One image flag: where the image comes from and the TagoRUN field it fills. */
interface ImageChange {
  field: ImageField;
  /** A URL, a local file, or "" to clear the field. */
  source: string;
}

/** The formats the Admin's image picker accepts. */
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".svg", ".gif"];

/** Uploaded images land here in Files, as the Admin keeps them under a folder of its choosing. */
const FILES_FOLDER = "run";

/** How the commands name signup_logo, after its flag. */
const OUTPUT_KEYS: Record<string, string> = { signup_logo: "signin_logo" };

function isURL(source: string): boolean {
  return /^https?:\/\//i.test(source);
}

function imageChanges(options: EditOptions): ImageChange[] {
  const requested: [ImageField, string | undefined][] = [
    ["logo", options.logo],
    ["signup_logo", options.signinLogo],
    ["favicon", options.favicon],
  ];
  return requested.filter((entry): entry is [ImageField, string] => entry[1] !== undefined).map(([field, source]) => ({ field, source }));
}

/**
 * Fails before any upload when a local image is missing or not a format
 * TagoRUN shows. The extension is checked first, so text such as a company
 * name is reported as not an image instead of as a missing file.
 */
function checkLocalImage(source: string, useJSON?: boolean): void {
  if (source === "" || isURL(source)) {
    return;
  }
  const extension = extname(source).toLowerCase();
  if (!IMAGE_EXTENSIONS.includes(extension)) {
    const textNote = extension ? "" : " Text is not accepted.";
    failWith(`"${source}" is not an image URL or a ${IMAGE_EXTENSIONS.join(", ")} file.${textNote}`, "invalid_image", useJSON);
  }
  if (!existsSync(source) || !statSync(source).isFile()) {
    failWith(`Image file not found: ${source}`, "file_not_found", useJSON);
  }
}

/**
 * `run/<name>-<hash>.<ext>`: two flags given files of the same name do not
 * overwrite each other, nor any other file in run/, and new bytes get a new URL
 * that no browser has cached.
 */
function uploadPath(source: string, content: Buffer): string {
  const extension = extname(source);
  const stem = basename(source, extension);
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 8);
  return `${FILES_FOLDER}/${stem}-${hash}${extension.toLowerCase()}`;
}

/** The URL to store: a URL or "" goes as is; a local file is uploaded to Files first. */
async function imageURL(resources: Resources, source: string, useJSON?: boolean): Promise<string> {
  if (source === "" || isURL(source)) {
    return source;
  }
  const content = readFileSync(source);
  const remotePath = uploadPath(source, content);
  const uploaded = await resources.files.uploadFile(content, remotePath, { isPublic: false, contentType: contentTypeFor(source) }).catch((error: unknown) => {
    failWith(`Failed to upload ${source} to Files: ${errorText(error)}`, "upload_failed", useJSON);
  });
  return uploaded.file;
}

/** Prints what was saved, naming signup_logo signin_logo as run-info does. */
function reportChanges(patch: Record<string, string>, useJSON?: boolean): void {
  const renamed = Object.entries(patch).map(([field, value]) => [OUTPUT_KEYS[field] ?? field, value]);
  const changed = Object.fromEntries(renamed);
  if (useJSON) {
    writeJSON(changed);
    return;
  }
  successMSG("TagoRUN updated.");
  for (const [field, value] of renamed) {
    writeStatus(`  ${field.padEnd(11)}  ${value || "(cleared)"}`);
  }
}

/** Changes the TagoRUN name and images. Only the fields given are sent; the rest stay as they are. */
async function runEdit(options: EditOptions): Promise<void> {
  const images = imageChanges(options);
  if (options.name === undefined && images.length === 0) {
    failWith("Nothing to change. Pass --name, --logo, --signin-logo or --favicon.", "no_changes", options.json);
  }
  for (const image of images) {
    checkLocalImage(image.source, options.json);
  }

  const resources = connectProfile(options);
  const patch: Record<string, string> = options.name === undefined ? {} : { name: options.name };
  for (const image of images) {
    patch[image.field] = await imageURL(resources, image.source, options.json);
  }
  await saveRunSettings(resources, patch, options.json);
  reportChanges(patch, options.json);
}

export { runEdit };
