import { ASSIGNEES, AUTHORS, KINDS } from "./entries";

const entrySchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    short_id: { type: "string", description: "First 8 characters of the ID. Works anywhere an ID is accepted." },
    kind: { type: "string", enum: [...KINDS] },
    area: { type: "string" },
    title: { type: "string" },
    body: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    assignee: { type: "string", enum: [...ASSIGNEES], description: "Handoffs only" },
    handoff_state: { type: "string", enum: ["open", "done"], description: "Handoffs only" },
    saved_by: { type: "string" },
    author: { type: "string" },
    surface: { type: "string" },
    created_at: { type: "string" },
    updated_at: { type: "string" },
    completed_at: { type: "string" },
    completed_by: { type: "string" },
    completion_note: { type: "string" },
    stale_since: { type: "string" },
    supersedes: { type: "string" },
    archived_at: { type: "string" },
    archive_reason: { type: "string" },
  },
};

const briefItem = {
  type: "object",
  properties: {
    id: { type: "string" },
    kind: { type: "string" },
    area: { type: "string" },
    title: { type: "string" },
    body: { type: "string" },
    body_truncated: { type: "boolean", description: "If true, call getEntry for the full text." },
    assignee: { type: "string" },
    handoff_state: { type: "string" },
    saved_by: { type: "string" },
    created_at: { type: "string" },
    updated_at: { type: "string" },
    completed_by: { type: "string" },
    completion_note: { type: "string" },
    stale_since: { type: "string" },
    event: { type: "string", description: "new, updated or completed (changes list only)" },
    new_since_last_check: { type: "boolean", description: "handoffs list only" },
    urgent: { type: "boolean", description: "True on a handoff tagged urgent. Do urgent handoffs before anything else and tell Roger." },
  },
};

const errorResponse = {
  description: "Error",
  content: {
    "application/json": {
      schema: { type: "object", properties: { ok: { type: "boolean" }, error: { type: "string" }, message: { type: "string" } } },
    },
  },
};

const idParam = {
  name: "id",
  in: "path",
  required: true,
  description: "Entry ID or its first 8 characters",
  schema: { type: "string" },
};

const entryResult = (extra: Record<string, unknown> = {}) => ({
  description: "OK",
  content: {
    "application/json": {
      schema: { type: "object", properties: { ok: { type: "boolean" }, ...extra, entry: entrySchema } },
    },
  },
});

export function openApiSpec(serverUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Cerebro (formerly Claude GPT Relay)",
      version: "1.0.0",
      description: "Shared memory between ChatGPT and Claude for Roger. Read the briefing first, then save decisions, status, facts, preferences and handoffs as you go.",
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: {},
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/api/v1/briefing": {
        get: {
          operationId: "getBriefing",
          summary: "Check in: handoffs for you, what's new since your last check, project status, preferences",
          description:
            "Call before your first reply in every conversation. Shows handoffs assigned to you, everything Claude or Roger saved since your last check, the latest status of each project, Roger's preferences and known area names. " +
            "Compact by default: general preferences, urgent handoffs and anything new have their body; preferences for one area, older handoffs, project status and waiting items have an empty body with body_truncated true. Call getEntry or searchEntries before acting on one of those, and search kind preference with the area before working in that area.",
          parameters: [
            { name: "peek", in: "query", required: false, description: "true to look without marking items as seen", schema: { type: "boolean" } },
            { name: "full", in: "query", required: false, description: "true to get every item's body at once. Much longer; use only when Roger asks for the full briefing.", schema: { type: "boolean" } },
          ],
          responses: {
            "200": {
              description: "Briefing",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      reader: { type: "string" },
                      generated_at: { type: "string" },
                      last_check_at: { type: "string" },
                      first_check: { type: "boolean" },
                      detail: { type: "string", description: "compact or full" },
                      note: { type: "string", description: "How to read a compact briefing" },
                      counts: {
                        type: "object",
                        properties: {
                          handoffs_for_you: { type: "integer" },
                          changes_since_last_check: { type: "integer" },
                          changes_not_shown: { type: "integer" },
                          preferences: { type: "integer" },
                          preferences_not_shown: { type: "integer" },
                        },
                      },
                      handoffs_for_you: { type: "array", items: briefItem },
                      changes_since_last_check: { type: "array", items: briefItem },
                      recent_possibly_seen: {
                        type: "array",
                        items: briefItem,
                        description: "Saved by others in the 12 hours before your last check. Another session may have seen them; open any that matter.",
                      },
                      project_status: { type: "array", items: briefItem },
                      preferences: { type: "array", items: briefItem },
                      waiting_on_others: { type: "array", items: briefItem },
                      known_areas: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: { area: { type: "string" }, entries: { type: "integer" }, last_activity: { type: "string" } },
                        },
                      },
                      reminder: { type: "string" },
                      health_warnings: {
                        type: "array",
                        items: { type: "string" },
                        description: "Problems Cerebro found with itself, such as a missed backup. Tell Roger about each one. Empty when healthy.",
                      },
                    },
                  },
                },
              },
            },
            "401": errorResponse,
          },
        },
      },
      "/api/v1/entries": {
        post: {
          operationId: "saveEntry",
          summary: "Save a decision, status, fact, preference, handoff or note",
          description:
            "Save on your own whenever a decision is made, a project's status changes, you learn a durable fact, Roger states a preference, or there's work for Claude or Roger (handoff). One idea per entry. Never include secrets.",
          "x-openai-isConsequential": false,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["kind", "area", "title"],
                  properties: {
                    kind: { type: "string", enum: [...KINDS], description: "status = current state of a project; handoff = work for someone" },
                    area: { type: "string", description: "Lowercase slug, e.g. makado, brand-deals, youtube. Reuse names from the briefing." },
                    title: { type: "string", description: "One line that says the whole thing" },
                    body: { type: "string", description: "Details, reasons, numbers, next steps" },
                    assignee: { type: "string", enum: [...ASSIGNEES], description: "Handoffs only: claude, chatgpt, roger or any" },
                    tags: { type: "array", items: { type: "string" }, description: 'On a handoff, add "urgent" for stop, cancel or hold requests and anything due within a day. It goes to the top of the assignee\'s briefing.' },
                    supersedes: { type: "string", description: "ID of an older entry this replaces (it gets archived)" },
                  },
                },
              },
            },
          },
          responses: {
            "200": entryResult({ duplicate: { type: "boolean" }, message: { type: "string" } }),
            "201": entryResult({ duplicate: { type: "boolean" }, message: { type: "string" } }),
            "400": errorResponse,
            "422": errorResponse,
          },
        },
      },
      "/api/v1/entries/search": {
        get: {
          operationId: "searchEntries",
          summary: "Search the shared memory",
          description: "Search by words, kind, area or author. Use before answering questions about past decisions, rates, dates or project history. Private areas (Roger's church work, area ward-clerk) are left out unless area names one of them.",
          parameters: [
            { name: "query", in: "query", required: false, description: "Words to look for; empty lists recent entries", schema: { type: "string" } },
            { name: "kind", in: "query", required: false, schema: { type: "string", enum: [...KINDS] } },
            { name: "area", in: "query", required: false, schema: { type: "string" } },
            { name: "author", in: "query", required: false, description: "Who saved it", schema: { type: "string", enum: [...AUTHORS] } },
            { name: "assignee", in: "query", required: false, schema: { type: "string", enum: [...ASSIGNEES] } },
            { name: "open_handoffs_only", in: "query", required: false, schema: { type: "boolean" } },
            { name: "include_archived", in: "query", required: false, schema: { type: "boolean" } },
            { name: "limit", in: "query", required: false, description: "1 to 100, default 20", schema: { type: "integer" } },
          ],
          responses: {
            "200": {
              description: "Matches",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { ok: { type: "boolean" }, count: { type: "integer" }, entries: { type: "array", items: entrySchema } },
                  },
                },
              },
            },
            "400": errorResponse,
          },
        },
      },
      "/api/v1/entries/{id}": {
        get: {
          operationId: "getEntry",
          summary: "Read one entry in full",
          parameters: [idParam],
          responses: { "200": entryResult(), "404": errorResponse },
        },
      },
      "/api/v1/entries/{id}/archive": {
        post: {
          operationId: "archiveEntry",
          summary: "Archive an entry saved by mistake or no longer true",
          "x-openai-isConsequential": false,
          parameters: [idParam],
          requestBody: {
            required: false,
            content: { "application/json": { schema: { type: "object", properties: { reason: { type: "string" } } } } },
          },
          responses: { "200": entryResult({ already_archived: { type: "boolean" } }), "404": errorResponse },
        },
      },
      "/api/v1/handoffs/{id}/complete": {
        post: {
          operationId: "completeHandoff",
          summary: "Mark a handoff done, with a short note on what was done",
          "x-openai-isConsequential": false,
          parameters: [idParam],
          requestBody: {
            required: false,
            content: { "application/json": { schema: { type: "object", properties: { note: { type: "string" } } } } },
          },
          responses: { "200": entryResult({ already_done: { type: "boolean" } }), "400": errorResponse, "404": errorResponse },
        },
      },
    },
  };
}
