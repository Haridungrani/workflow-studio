/**
 * SessionStateManager
 *
 * Saves and restores workflow execution state between API requests.
 * Uses Hasura GraphQL directly to store state in `ifp_workflow_session_states` table.
 *
 * Falls back to in-memory Map if NEXT_PUBLIC_WORKFLOW_STATE_STORE=memory
 * (useful during local development).
 */

import { WorkflowExecutorState, WorkflowSessionRecord } from "./types";

// ─── In-memory fallback (local development) ───────────────────────────────────
const globalRef = global as any;
if (!globalRef.__workflowMemoryStore) {
  globalRef.__workflowMemoryStore = new Map<string, WorkflowSessionRecord>();
}
const memoryStore: Map<string, WorkflowSessionRecord> =
  globalRef.__workflowMemoryStore;

const USE_MEMORY_STORE =
  process.env.NEXT_PUBLIC_WORKFLOW_STATE_STORE === "memory";

// Helper: composite key for memory store
const storeKey = (sessionId: string, workflowId: string) =>
  `${sessionId}::${workflowId}`;

// ─── Hasura GraphQL helper ────────────────────────────────────────────────────

const HASURA_ENDPOINT =
  process.env.HASURA_GRAPHQL_ENDPOINT ||
  process.env.NEXT_PUBLIC_HASURAAPI ||
  "";
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || "";

async function hasuraQuery(query: string, variables: Record<string, any>) {
  const res = await fetch(HASURA_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hasura-admin-secret": HASURA_ADMIN_SECRET,
    },
    body: JSON.stringify({ query, variables }),
  });

  const json = await res.json();

  if (json.errors) {
    throw new Error(
      `[SessionStateManager] Hasura error: ${JSON.stringify(json.errors)}`
    );
  }

  return json.data;
}

// ─── SessionStateManager ─────────────────────────────────────────────────────

export class SessionStateManager {
  /**
   * Save (insert or update) execution state for a session.
   */
  async save(
    sessionId: string,
    workflowId: string,
    userType: string,
    state: WorkflowExecutorState,
    versionId?: string,
    platform?: string,
    ttlMinutes?: number
  ): Promise<void> {
    const now = new Date().toISOString();

    // Resolve TTL: use passed value, or read from state (set by previous save), or platform default
    const savedTtl = state?.context?.variables?.__ttlMinutes as number | undefined;
    const ttl = ttlMinutes ?? savedTtl ?? (platform === "whatsapp" ? 1440 : 30);

    // Persist TTL inside state so /respond can reuse it without re-fetching config
    if (state?.context?.variables !== undefined) {
      (state.context.variables as any).__ttlMinutes = ttl;
    }

    const expires = new Date(Date.now() + ttl * 60 * 1000).toISOString();

    // Extract current_node_id from state for quick access
    const currentNodeId = state?.context?.currentNodeId ?? null;

    if (USE_MEMORY_STORE) {
      const record: WorkflowSessionRecord = {
        sessionId,
        workflowId,
        userType,
        versionId,
        state,
        status: "active",
        createdAt: now,
        updatedAt: now,
        expiresAt: expires,
        platform,
        ttlMinutes: ttl,
      };
      memoryStore.set(storeKey(sessionId, workflowId), record);
      return;
    }

    const mutation = `
      mutation UpsertWorkflowSession(
        $session_id: String!
        $workflow_id: String!
        $current_node_id: String
        $state: jsonb!
        $user_type: String!
        $version_id: String
        $platform: String!
        $status: String!
        $created_at: timestamptz!
        $updated_at: timestamptz!
        $expires_at: timestamptz!
      ) {
        insert_ifp_workflow_session_states_one(
          object: {
            session_id: $session_id
            workflow_id: $workflow_id
            current_node_id: $current_node_id
            state: $state
            user_type: $user_type
            version_id: $version_id
            platform: $platform
            status: $status
            created_at: $created_at
            updated_at: $updated_at
            expires_at: $expires_at
          }
          on_conflict: {
            constraint: ifp_workflow_session_states_pkey
            update_columns: [
              current_node_id
              state
              status
              updated_at
              expires_at
            ]
          }
        ) {
          session_id
        }
      }
    `;

    await hasuraQuery(mutation, {
      session_id: sessionId,
      workflow_id: workflowId,
      current_node_id: currentNodeId,
      state,
      user_type: userType,
      version_id: versionId ?? null,
      platform: platform ?? "web",
      status: "active",
      created_at: now,
      updated_at: now,
      expires_at: expires,
    });
  }

  /**
   * Retrieve execution state for a session. Returns null if not found or expired.
   */
  async get(
    sessionId: string,
    workflowId: string
  ): Promise<WorkflowSessionRecord | null> {
    if (USE_MEMORY_STORE) {
      const record = memoryStore.get(storeKey(sessionId, workflowId));
      if (!record) return null;
      if (new Date(record.expiresAt) < new Date()) {
        memoryStore.delete(storeKey(sessionId, workflowId));
        return null;
      }
      return record;
    }

    const query = `
      query GetWorkflowSession($session_id: String!, $workflow_id: String!) {
        ifp_workflow_session_states(
          where: {
            session_id: { _eq: $session_id }
            workflow_id: { _eq: $workflow_id }
          }
          limit: 1
        ) {
          session_id
          workflow_id
          current_node_id
          state
          user_type
          version_id
          platform
          status
          created_at
          updated_at
          expires_at
        }
      }
    `;

    const data = await hasuraQuery(query, {
      session_id: sessionId,
      workflow_id: workflowId,
    });

    const rows = data?.ifp_workflow_session_states ?? [];
    if (rows.length === 0) return null;

    const row = rows[0];

    // Check expiry
    if (new Date(row.expires_at) < new Date()) {
      await this.delete(sessionId, workflowId).catch(() => {});
      return null;
    }

    // Map DB row back to WorkflowSessionRecord shape
    return {
      sessionId: row.session_id,
      workflowId: row.workflow_id,
      userType: row.user_type,
      versionId: row.version_id,
      state: row.state,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      platform: row.platform,
    } as WorkflowSessionRecord;
  }

  /**
   * Delete execution state when workflow ends or session expires.
   */
  async delete(sessionId: string, workflowId: string): Promise<void> {
    if (USE_MEMORY_STORE) {
      memoryStore.delete(storeKey(sessionId, workflowId));
      return;
    }

    const mutation = `
      mutation DeleteWorkflowSession($session_id: String!, $workflow_id: String!) {
        delete_ifp_workflow_session_states(
          where: {
            session_id: { _eq: $session_id }
            workflow_id: { _eq: $workflow_id }
          }
        ) {
          affected_rows
        }
      }
    `;

    await hasuraQuery(mutation, {
      session_id: sessionId,
      workflow_id: workflowId,
    });
  }

  /**
   * Delete all expired session rows from DB.
   * Called lazily on every /start request (fire and forget — does not block response).
   */
  async deleteExpired(): Promise<void> {
    if (USE_MEMORY_STORE) {
      const now = new Date();
      for (const [key, record] of memoryStore.entries()) {
        if (new Date(record.expiresAt) < now) memoryStore.delete(key);
      }
      return;
    }

    const mutation = `
      mutation DeleteExpiredWorkflowSessions {
        delete_ifp_workflow_session_states(
          where: { expires_at: { _lt: "now()" } }
        ) {
          affected_rows
        }
      }
    `;

    await hasuraQuery(mutation, {});
  }
}

export const sessionStateManager = new SessionStateManager();
