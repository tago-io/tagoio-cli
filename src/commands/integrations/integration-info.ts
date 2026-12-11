import { connectProfile, writeJSON } from "../../lib/command-helpers.js";
import { infoMSG, writeStatus } from "../../lib/messages.js";
import { countPayloadDecoderLines, STDOUT_TARGET, writePayloadDecoderOut } from "../../lib/payload-decoder.js";
import { mapDate } from "../devices/device-list.js";
import type { IntegrationKind, IntegrationRecord } from "./integration-kind.js";
import { fetchIntegration, resolveIntegrationID, type CommonOptions } from "./integration-lib.js";

interface InfoOptions extends CommonOptions {
  /** File path, or `-` for standard output. */
  payloadDecoderOut?: string;
}

function describePayloadDecoder(stored: string | null | undefined): string {
  const lines = countPayloadDecoderLines(stored);
  return lines === 0 ? "not set" : `set (${lines} lines)`;
}

/** Human view, all on stderr: stdout stays for data. */
function printSummary(item: IntegrationRecord): void {
  const scalars: Record<string, unknown> = {
    name: item.name,
    id: item.id,
    description: item.description ?? "",
    payload_decoder: describePayloadDecoder(item.payload_decoder),
    created_at: mapDate(item.created_at ?? null, {}),
    updated_at: mapDate(item.updated_at ?? null, {}),
  };
  if ("networks" in item) {
    scalars.networks = item.networks?.join(", ") ?? "";
  }
  const keyLengths = Object.keys(scalars).map((key) => key.length);
  const width = Math.max(...keyLengths);
  for (const [key, value] of Object.entries(scalars)) {
    writeStatus(`  ${key.padEnd(width)}  ${value ?? ""}`);
  }
}

/**
 * Shows a connector or network. With `--payload-decoder-out` it writes only
 * the decoded parser, so the code can be edited and sent back with `*-edit`.
 */
async function integrationInfo(kind: IntegrationKind, idArg: string | undefined, options: InfoOptions): Promise<void> {
  const resources = connectProfile(options);
  // The picker draws on stdout, which `-` hands to the parser code.
  const silent = options.silent || options.payloadDecoderOut === STDOUT_TARGET;
  const id = await resolveIntegrationID({ resources, kind, id: idArg, options: { ...options, silent } });
  const item = await fetchIntegration({ resources, kind, id, options });

  if (options.payloadDecoderOut !== undefined) {
    writePayloadDecoderOut({ stored: item.payload_decoder, target: options.payloadDecoderOut, owner: `${kind.noun} "${item.name}"`, json: options.json });
    return;
  }

  if (options.json) {
    // Left out like in device-info --json: --payload-decoder-out reads it, decoded.
    writeJSON({ ...item, payload_decoder: undefined });
    return;
  }

  infoMSG(`${kind.title} found: ${item.name} [${item.id}].`);
  printSummary(item);
}

export { integrationInfo };
