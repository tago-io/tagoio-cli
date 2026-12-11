import type { ConnectorInfo, NetworkInfo, Resources } from "@tago-io/sdk";

/** The fields this CLI writes. Connectors and networks share them, except `networks`. */
interface IntegrationWrite {
  name?: string;
  description?: string;
  payload_decoder?: string;
  /** Connectors only: the networks the connector runs on. */
  networks?: string[];
}

/** `NetworkInfo` leaves out the timestamps the API returns for both kinds. */
type IntegrationRecord = (ConnectorInfo | NetworkInfo) & { created_at?: Date; updated_at?: Date };

interface IntegrationListQuery {
  amount: number;
  name?: string;
  /** Include the public TagoIO catalog; the profile's own items only otherwise. */
  includePublic?: boolean;
}

/** The calls the integration commands make, with connector and network differences hidden. */
interface IntegrationAPI {
  /** Lists the profile's own items, and the public catalog only when asked. */
  list(query: IntegrationListQuery): Promise<IntegrationRecord[]>;
  /** Reads the fields this CLI shows for the kind, or only the ones named. */
  info(id: string, fields?: string[]): Promise<IntegrationRecord>;
  /** Resolves the new item's id. */
  create(data: IntegrationWrite): Promise<string>;
  edit(id: string, data: IntegrationWrite): Promise<string>;
  delete(id: string): Promise<string>;
}

interface IntegrationKind {
  /** Lowercase noun for messages: "connector", "network". */
  noun: string;
  /** Capitalized noun that starts a message: "Connector". */
  title: string;
  /** Connectors run on networks, and the API refuses one without at least one network. */
  hasNetworks: boolean;
  api(resources: Resources): IntegrationAPI;
}

const CONNECTOR_LIST_FIELDS: (keyof ConnectorInfo)[] = ["id", "name", "description", "public", "networks", "updated_at"];

/** The API returns `updated_at` for networks too; `NetworkInfo` only leaves it out of the type. */
const NETWORK_LIST_FIELDS = ["id", "name", "description", "public", "updated_at"] as (keyof NetworkInfo)[];

/**
 * `info` returns only id and name unless fields are named, and the API answers
 * an unknown field with a 500, so each list holds only fields the API has for
 * that kind. Both were checked against a live profile.
 */
const CONNECTOR_INFO_FIELDS = [
  "id",
  "name",
  "description",
  "public",
  "networks",
  "payload_decoder",
  "device_parameters",
  "logo_url",
  "install_text",
  "install_end_text",
  "device_annotation",
  "created_at",
  "updated_at",
];

const NETWORK_INFO_FIELDS = [
  "id",
  "name",
  "description",
  "public",
  "payload_decoder",
  "payload_encoder",
  "middleware_endpoint",
  "serial_number",
  "device_parameters",
  "require_devices_access",
  "documentation_url",
  "logo_url",
  "icon_url",
  "banner_url",
  "created_at",
  "updated_at",
];

/**
 * The list endpoints return the public catalog too, hundreds of items, unless
 * `public: false` is set. The query types leave `public` out of the filter,
 * though the API honors it.
 */
function buildListFilter({ name, includePublic }: IntegrationListQuery): Record<string, unknown> {
  return { ...(includePublic ? {} : { public: false }), ...(name ? { name: `*${name}*` } : {}) };
}

/** Turns an ISO timestamp string into a `Date`; leaves `null` and missing values alone. */
function toDate(value: unknown): Date | undefined {
  return typeof value === "string" ? new Date(value) : (value as Date | undefined);
}

/**
 * The SDK runs its date parser on connector results only: a network's
 * `created_at` and `updated_at` arrive as ISO strings. Parsing them here makes
 * both kinds match `IntegrationRecord`.
 */
function parseNetworkDates(network: NetworkInfo): IntegrationRecord {
  const record = network as IntegrationRecord;
  return { ...record, created_at: toDate(record.created_at), updated_at: toDate(record.updated_at) };
}

const CONNECTOR: IntegrationKind = {
  noun: "connector",
  title: "Connector",
  hasNetworks: true,
  api: (resources) => {
    const connectors = resources.integration.connectors;
    return {
      list: (query) => connectors.list({ amount: query.amount, fields: CONNECTOR_LIST_FIELDS, filter: buildListFilter(query) }),
      info: (id, fields = CONNECTOR_INFO_FIELDS) => connectors.info(id, fields),
      create: async (data) => {
        const created = await connectors.create(data);
        return created.connector;
      },
      edit: (id, data) => connectors.edit(id, data),
      delete: (id) => connectors.delete(id),
    };
  },
};

const NETWORK: IntegrationKind = {
  noun: "network",
  title: "Network",
  hasNetworks: false,
  api: (resources) => {
    const networks = resources.integration.networks;
    return {
      list: async (query) => {
        const list = await networks.list({ amount: query.amount, fields: NETWORK_LIST_FIELDS, filter: buildListFilter(query) });
        return list.map(parseNetworkDates);
      },
      info: async (id, fields = NETWORK_INFO_FIELDS) => {
        const network = await networks.info(id, fields);
        return parseNetworkDates(network);
      },
      create: async (data) => {
        const created = await networks.create(data);
        return created.network;
      },
      edit: (id, data) => networks.edit(id, data),
      delete: (id) => networks.delete(id),
    };
  },
};

export { CONNECTOR, NETWORK };
export type { IntegrationKind, IntegrationRecord, IntegrationWrite };
