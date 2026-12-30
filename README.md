# Ajaia Docs

A lightweight collaborative document editor: create and format documents in the browser, import files, and share them with other users as editors or viewers.

**Live app:** `<LIVE_URL>` · **Walkthrough video:** see [VIDEO_URL.txt](VIDEO_URL.txt)

## Demo accounts

All accounts use the password **`demo1234`**. The login page has one-click buttons for each.

| User | Email | Role in the seeded "Welcome to Ajaia Docs" doc |
|---|---|---|
| Alice | `alice@ajaia.test` | Owner |
| Bob | `bob@ajaia.test` | Can edit |
| Carol | `carol@ajaia.test` | Can view (read-only) |

**A 2-minute review of sharing:**
1. Sign in as **Alice** → **+ New document**, type something, click **Share**, add `bob@ajaia.test` as *Can edit*.
2. Sign out, sign in as **Bob** → the doc shows under **Shared with me** with a *Can edit* badge. Edit it.
3. Sign in as **Carol** → open *Welcome to Ajaia Docs*: no toolbar, a view-only banner, and edits are refused by the API too.

## Features

| Area | What works |
|---|---|
| Documents | Create, rename (click the title), edit, delete (owner only), reopen. Autosave about 0.8 s after you stop typing, with a status indicator; Ctrl/Cmd+S saves right away; a warning if you leave with unsaved changes. |
| Rich text | Bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quotes, undo/redo. Keyboard shortcuts and Markdown-style shortcuts (`## `, `- `, `1. `) work too. |
| File import | Upload **.txt, .md or .docx (max 2 MB)** from the document list and it becomes a new editable document. Markdown and Word headings, bold, italic, underline and lists are kept. Other file types are refused with a clear message. |
| Sharing | The owner shares by email as **Can edit** or **Can view**, changes roles and removes access. The list page separates **My documents** from **Shared with me** and shows role badges. |
| Access requests | Viewers can request edit access. The owner sees the request in the Share dialog and can approve or deny it. |
| Collaboration | A lightweight presence indicator shows who currently has a document open, refreshed every 15 seconds. It does not provide live co-editing; simultaneous saves still use conflict detection. |
| Export | Download document content as Markdown or use the browser print dialog and choose **Save as PDF**. |
| Persistence | SQLite. Content is stored as sanitized HTML, so formatting survives reloads. |
| Safety | Every API route checks the caller's role on the server. Users without access get a 404, so they can't tell whether a doc exists. HTML is passed through an allowlist sanitizer before it is stored. If two people save the same document at once, the second save is refused with a 409 and gets a "load latest" banner instead of overwriting the first. |

Sample files to try importing are in [`samples/`](samples/).

## Run locally

Requirements: **Node.js 20+** (22 recommended, see `.nvmrc`).

```bash
npm install
```

```bash
npm run dev
```

This starts the API on http://localhost:4000 and the Vite dev server on **http://localhost:5173** (open this one). The SQLite database is created at `data/app.db` and seeded with the demo accounts on first run. Delete the `data/` folder to reset it.

Production-style run (one process serves the API and the built client):

```bash
npm run build && npm start
```

Then open http://localhost:4000.

### Tests

```bash
npm test
```

18 API integration tests (Vitest + Supertest, against an in-memory SQLite database) cover auth, document editing, access control, presence permissions, sharing, and file import. A Markdown conversion test verifies exported headings, formatting, lists and quotes.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `DATABASE_PATH` | `data/app.db` | SQLite file location |
| `NODE_ENV` | — | `production` turns on secure cookies and proxy trust |

## Deployment

The app is one Node service with no external dependencies, so any free Node host works.

**Render (used for the live URL):** push this repo to GitHub → Render dashboard → **New → Blueprint** → pick the repo. [`render.yaml`](render.yaml) sets up a free web service (`npm ci && npm run build`, then `npm start`).

> **Note:** Render's free tier has an ephemeral disk and sleeps after 15 minutes idle. The first request after that takes about 30 s, and documents created by reviewers are reset when the service restarts. The demo accounts and welcome doc are re-seeded on every boot. For durable data, attach a persistent disk and point `DATABASE_PATH` at it, or swap SQLite for Postgres (see [ARCHITECTURE.md](ARCHITECTURE.md)).

**Anywhere else:** a [`Dockerfile`](Dockerfile) is included (Railway, Fly.io, a VM). Mount a volume at `/app/data` to keep data.

## Project layout

```
server/
  index.js     entry point: opens the DB, serves the API and the built client
  app.js       Express app: routes, access checks, error handling
  db.js        schema and demo seed data
  auth.js      password hashing, sessions
  content.js   HTML sanitizing, title validation, file import (.txt/.md/.docx)
client/src/
  App.jsx                 session check and hash routing
  components/DocList.jsx  owned vs shared lists, create, import, delete
  components/DocEditor.jsx editor page, autosave, conflict handling
  components/Toolbar.jsx  formatting toolbar
  components/ShareDialog.jsx
tests/api.test.js
samples/       example files for the import feature
```

More docs: [ARCHITECTURE.md](ARCHITECTURE.md) · [AI_WORKFLOW.md](AI_WORKFLOW.md) · [SUBMISSION.md](SUBMISSION.md)
