import { cannotPrompt, connectProfile, errorText, failWith, writeJSON } from "../../lib/command-helpers.js";
import { requireOrFail, successMSG } from "../../lib/messages.js";
import { resolvePayloadDecoderFlags } from "../../lib/payload-decoder.js";
import type { IntegrationKind, IntegrationWrite } from "./integration-kind.js";
import type { CommonOptions } from "./integration-lib.js";

interface CreateOptions extends CommonOptions {
  description?: string;
  /** Network ids; connectors only. */
  network?: string[];
  /** Path of the parser source. */
  payloadDecoder?: string;
}

/** A connector needs at least one network; asks for one when none was passed. */
async function resolveNetworks(kind: IntegrationKind, options: CreateOptions): Promise<string[] | undefined> {
  if (!kind.hasNetworks) {
    return undefined;
  }
  if (options.network?.length) {
    return options.network;
  }
  const network = await requireOrFail(undefined, "network", { silent: cannotPrompt(options), json: options.json, promptMessage: "Network ID:" });
  return [network];
}

async function integrationCreate(kind: IntegrationKind, nameArg: string | undefined, options: CreateOptions): Promise<void> {
  const resources = connectProfile(options);
  // Read the file before any prompt, so a wrong path fails first.
  const payloadDecoder = resolvePayloadDecoderFlags(options.payloadDecoder, false, options);
  const name = await requireOrFail(nameArg, "name", { silent: cannotPrompt(options), json: options.json, promptMessage: `${kind.title} name:` });
  const networks = await resolveNetworks(kind, options);

  const data: IntegrationWrite = { name, description: options.description, payload_decoder: payloadDecoder, networks };
  const id = await kind
    .api(resources)
    .create(data)
    .catch((error: unknown) => failWith(`Could not create ${kind.noun} "${name}": ${errorText(error)}`, "create_failed", options.json));

  if (options.json) {
    writeJSON({ id, name });
    return;
  }
  successMSG(`${kind.title} "${name}" created: ${id}`);
}

export { integrationCreate };
