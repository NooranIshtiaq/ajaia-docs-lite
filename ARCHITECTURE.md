# Architecture note

## Shape of the system

```
Browser (React + TipTap)  ──JSON/cookie──▶  Express API  ──▶  Neon Postgres (node-postgres)
        ▲                                        │
        └──────── static build (public/) ────────┘   Vercel static assets + Express Function
```

- **Frontend:** React 19 + Vite. The editor is **TipTap 3** (on ProseMirror). Routing is a tiny hash router: two pages don't justify a dependency.
- **Backend:** Express 5. `createApp(db)` takes a PostgreSQL-compatible pool as an argument, so tests run the real app against an in-memory PostgreSQL-compatible database.
- **Storage:** Neon Postgres stores users, sessions, documents, shares, access requests, and short-lived document presence.
- **Presence:** Open document pages refresh a presence lease every 15 seconds. Expired records are ignored; this shows who is viewing, not live co-editing.
- **Deploy:** Vercel serves the Vite output from `public/` and runs the Express API as a Function. The browser and API share an origin, so cookies work without CORS.

## What I prioritized, and why

1. **A trustworthy editing loop.** For a docs product, the core is this: you type, it saves, and when you reload, it's still there with its formatting. I spent the most care here:
   - Autosave is debounced, and only one save is in flight at a time, so saves can't arrive out of order.
   - A clear status shows *Unsaved → Saving → All changes saved / Couldn't save (Retry)*.
   - Ctrl/Cmd+S saves immediately, and you get a warning before leaving with unsaved changes.
   - Each document has a `version` number. A save made from an old version gets **409 Conflict** and a "load latest" banner. Without real-time sync, this is the honest minimum for multi-user editing, because otherwise the last writer silently wins.
2. **Access control enforced on the server.** Every document route goes through one `loadDoc(req, allowedRoles)` helper, so permission checks live in one place rather than being scattered across routes. Users without access get **404** (they can't probe which ids exist). Viewers get **403** with a clear message. Hiding buttons in the UI is a convenience, not the security boundary.
3. **Roles beyond basic access (the stretch goal I chose).** *Viewer* versus *Editor* cost little extra on top of the share table and makes the sharing demo much more convincing.
4. **File import that keeps structure.** `.md` goes through `marked`, `.docx` through `mammoth`, and `.txt` becomes escaped paragraphs. Every result passes through the same sanitizer as normal saves.

## Key decisions and tradeoffs

| Decision | Why | Cost / what I'd revisit |
|---|---|---|
| **Store HTML, not ProseMirror JSON** | Imports produce HTML; it is readable in the DB; easy to export later. | The sanitizer allowlist must match the editor schema. JSON would be stricter. |
| **Server-side allowlist sanitizing** (`sanitize-html`) | The API accepts HTML from any client, so it must not trust the editor to have cleaned it. Script tags, `on*` handlers, styles and iframes are stripped (covered by a test). | Formatting outside the allowlist (colors, tables) is dropped on import. |
| **Neon Postgres** | Durable relational storage with foreign keys and cascades, pooled application connections, and a direct connection for migrations. | Queries are asynchronous; tests use `pg-mem`, so a final smoke test against Neon is still important. |
| **Seeded users + a real session login** | The brief allows mocked auth. A real password check and httpOnly session cookie cost about 40 lines and make the sharing demo feel real. | No sign-up, password reset or rate limiting. |
| **Optimistic version check instead of real-time collaboration** | Real-time (Yjs + WebSockets) is a project on its own. The version check prevents data loss, which matters more. | Two editors can't type at the same time. The second one is asked to reload. |
| **Import creates a new document** | The simplest flow that is clearly useful ("turn my notes into a doc"). | No attachments, and no importing into an existing doc. |
| **Single Node process** | Fastest path to one testable URL. | Fine at this scale. |

## Intentionally out of scope

Real-time co-editing, comments, version history, sign-up and password reset, link sharing and public documents, images and tables, mobile-optimized editing, and rate limiting. Presence indicators and Markdown/PDF export are implemented; simultaneous editors still rely on conflict detection rather than live synchronization.

## What I'd build next with another 2–4 hours

1. **Version history** (an append-only `document_revisions` table written on save and throttled, plus a restore button). It pairs naturally with the existing version column.
2. **Real-time co-editing** (Yjs + WebSockets), building on presence and version conflict handling.
3. **Operational hardening**: rate limits, password reset, and database backup/restore procedures.
4. Frontend tests for the autosave/conflict state machine, and login rate limiting.
