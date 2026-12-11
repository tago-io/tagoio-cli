import { successMSG } from "../../lib/messages.js";
import { resolvePayloadDecoderFlags } from "../../lib/payload-decoder.js";
import type { IntegrationKind, IntegrationWrite } from "./integration-kind.js";
import { errorText, failWith, openResources, resolveIntegrationID, type CommonOptions } from "./integration-lib.js";

interface EditOptions extends CommonOptions {
  name?: string;
  description?: string;
  /** Network ids; connectors only. Replaces the whole list. */
  network?: string[];
  /** Path of the parser source. */
  payloadDecoder?: string;
  removePayloadDecoder?: boolean;
}

/** Builds the patch from only the flags the user set. */
function buildPatch(options: EditOptions): IntegrationWrite {
  const patch: IntegrationWrite = {};
  if (options.name !== undefined) {
    patch.name = options.name;
  }
  if (options.description !== undefined) {
    patch.description = options.description;
  }
  if (options.network?.length) {
    patch.networks = options.network;
  }
  const payloadDecoder = resolvePayloadDecoderFlags(options.payloadDecoder, options.removePayloadDecoder, options);
  if (payloadDecoder !== undefined) {
    patch.payload_decoder = payloadDecoder;
  }
  return patch;
}

async function integrationEdit(kind: IntegrationKind, idArg: string | undefined, options: EditOptions): Promise<void> {
  const resources = openResources(options);
  // Flags are checked before the picker, so a bad flag fails without listing anything.
  const patch = buildPatch(options);
  if (Object.keys(patch).length === 0) {
    failWith("Nothing to update. Pass at least one field to edit.", "no_changes", options.json);
  }

  const id = await resolveIntegrationID({ resources, kind, id: idArg, options });
  await kind
    .api(resources)
    .edit(id, patch)
    .catch((error: unknown) => failWith(`Could not edit ${kind.noun} ${id}: ${errorText(error)}`, "edit_failed", options.json));

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ id, updated: true })}\n`);
    return;
  }
  successMSG(`${kind.title} ${id} updated.`);
}

export { integrationEdit };
export type { EditOptions };
