import prompts from "prompts";
import { afterEach, describe, expect, test, vi } from "vitest";

import { makeAccount } from "../test-utils/mock-sdk.js";

const writeStatusMock = vi.fn();

vi.mock("../lib/messages.js", () => ({
  errorHandler: vi.fn((message: unknown) => {
    throw new Error(String(message));
  }),
  writeStatus: writeStatusMock,
}));

const { pickIntegrationIDFromTagoIO, toIntegrationChoices } = await import("./pick-integration-id-from-tagoio.js");
const { CONNECTOR, NETWORK } = await import("../commands/integrations/integration-kind.js");

describe("pickIntegrationIDFromTagoIO", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("labels each choice with name and id", () => {
    expect(toIntegrationChoices([{ id: "c1", name: "Sensor" }] as never)).toEqual([{ title: "Sensor [c1]", value: "c1" }]);
  });

  test("lists the profile's own items and resolves the chosen id", async () => {
    const resources = makeAccount();
    resources.integration.connectors.list.mockResolvedValue([{ id: "c1", name: "Sensor" }]);
    prompts.inject(["c1"]);

    const id = await pickIntegrationIDFromTagoIO(resources as never, CONNECTOR);

    expect(id).toBe("c1");
    expect(resources.integration.connectors.list).toHaveBeenCalledWith(expect.objectContaining({ filter: { public: false } }));
  });

  test("a full page of 100 says how to pick one past it", async () => {
    const resources = makeAccount();
    const page = Array.from({ length: 100 }, (_, index) => ({ id: `c${index}`, name: `Sensor ${index}` }));
    resources.integration.connectors.list.mockResolvedValue(page);
    prompts.inject(["c0"]);

    await pickIntegrationIDFromTagoIO(resources as never, CONNECTOR);

    expect(String(writeStatusMock.mock.calls[0][0])).toContain("Showing the first 100 connectors. To pick another, pass its ID.");
  });

  test("fails when the profile has none", async () => {
    const resources = makeAccount();
    resources.integration.networks.list.mockResolvedValue([]);

    await expect(pickIntegrationIDFromTagoIO(resources as never, NETWORK)).rejects.toThrow(/This profile has no networks of its own/);
  });

  test("a failed listing becomes a CLI error", async () => {
    const resources = makeAccount();
    resources.integration.connectors.list.mockRejectedValue("Authorization Denied");

    await expect(pickIntegrationIDFromTagoIO(resources as never, CONNECTOR)).rejects.toThrow(/Could not list connectors: Authorization Denied/);
  });
});
