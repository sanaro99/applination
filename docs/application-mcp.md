# Connect an MCP client to Applination

1. Sign in to Applination and open **Setup → MCP connections**.
2. Name the client. Select **Allow creating and updating application records** if it should log drafts, answers, or submissions. Leave it unchecked for read-only access.
3. Create the connection and copy its URL and bearer token into your client's Streamable HTTP configuration. Use the client's secret store or an environment variable for the token.

Applination shows the token once. It expires after 90 days and you can revoke it at any time. Use HTTPS for a hosted instance. The connector exposes application tracker records and the answers saved for those records. A connection can read those answers, so only share its token with a client you trust.

| Tool | What it does |
| --- | --- |
| `list_applications` | Lists existing tracker entries with status, text search, and pagination. Drafts use the tracker’s `generated` status. |
| `get_application` | Looks up a tracker entry, notes, and recorded answers by ID. |
| `record_application` | Logs a draft with the job URL, company, title, and optional written answers. Pass `submitted: true` after the employer confirms submission. |
| `save_answers` | Saves written answers for an existing application, replacing the answer if the question already exists. |
| `update_application` | Updates status, notes, tags, or dates on an existing tracker entry. |

For browser forms, choose **Review and save written answers** in the [Chrome extension](../extension/README.md), then select the answers to keep before you submit. You can read them in the application’s **Answers** tab. Use the tracker status or confirmation tracking to mark a job as applied.

In an MCP client, tell the assistant to log the answers you approved and record submissions you confirm. Jobs and answers from earlier applications can be added through the same tools when you have their details.

The API serves Streamable HTTP at `/api/mcp`. Upgrade the database with the existing Alembic step before starting the new release. The host allowlist derives from configured `ALLOWED_ORIGINS` and local loopback hosts. If your proxy forwards a different upstream Host header, add that exact host and port to `APPLINATION_MCP_ALLOWED_HOSTS`. Native clients typically omit the Origin header. A browser client needs its trusted origin in `ALLOWED_ORIGINS`.

Applination supports the [2026-07-28 MCP protocol](https://modelcontextprotocol.io/specification/2026-07-28) with stateless discovery and request validation. Clients using the 2025-11-25 Streamable HTTP protocol can still connect using the same URL and token. Modern clients can cache tool definitions privately for 60 seconds. Application records and answers are fetched on each call.
