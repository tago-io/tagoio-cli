import type { Resources } from "@tago-io/sdk";

import { errorText, failWith } from "../../lib/command-helpers.js";

/**
 * What `run.loginAsUser` returns, probed live. The SDK type names an
 * `expire_date`; the API sends `expire_time` as an ISO string.
 */
interface RunUserSession {
  token: string;
  name: string;
  run_user: string;
  expire_time: string;
  created_at: string;
}

interface SessionRequest {
  userID: string;
  /** Relative duration such as "30 minutes"; the API refuses anything else with "Invalid relative time". */
  expire: string;
  useJSON?: boolean;
}

/** Signs in as a TagoRUN user, or fails with login_failed. */
async function openRunUserSession(resources: Resources, request: SessionRequest): Promise<RunUserSession> {
  const { userID, expire, useJSON } = request;
  const session = await resources.run.loginAsUser(userID, { expire_time: expire }).catch((error: unknown) => {
    failWith(`Failed to sign in as Run user ${userID}: ${errorText(error)}`, "login_failed", useJSON);
  });
  return session as unknown as RunUserSession;
}

export { openRunUserSession };
export type { RunUserSession };
