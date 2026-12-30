# Submission: Ajaia AI-Native Full Stack Developer Assignment

**Live product URL:** `<LIVE_URL>`
**Walkthrough video:** see [VIDEO_URL.txt](VIDEO_URL.txt)
**Test accounts:** `alice@ajaia.test`, `bob@ajaia.test`, `carol@ajaia.test`, all with password `demo1234` (one-click buttons on the login page)

> The free host sleeps when idle, so the first load can take about 30 s. Data resets when the service restarts. The demo accounts and the shared welcome doc are always re-seeded.

## What's included

| Item | Location |
|---|---|
| Source code | `server/` (API), `client/` (React app), `tests/` |
| README with local setup and run instructions | [README.md](README.md) |
| Architecture note | [ARCHITECTURE.md](ARCHITECTURE.md) |
| AI workflow note | [AI_WORKFLOW.md](AI_WORKFLOW.md) |
| This file | SUBMISSION.md |
| Walkthrough video URL | [VIDEO_URL.txt](VIDEO_URL.txt) |
| Automated tests (19) | API integration and Markdown export tests, run with `npm test` |
| Deployment config | [render.yaml](render.yaml), [Dockerfile](Dockerfile) |
| Sample files for import | [samples/](samples/) (.md, .txt, .docx) |

`node_modules/`, `dist/` and `data/` are not included. They are rebuilt by `npm install`, `npm run build` and first run.

## Status

**Working end to end**
- Sign in with seeded accounts; sessions use httpOnly cookies
- Create, rename, edit, autosave, reopen and delete documents
- Rich text: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, quotes, undo/redo
- Import .txt / .md / .docx (≤ 2 MB) as a new document, keeping its formatting
- Sharing by email with **Can edit / Can view** roles; change a role; remove access
- Viewers can request edit access; owners can approve or deny requests
- Active collaborator indicators show who currently has a document open
- Export to Markdown or print and save as PDF
- "My documents" and "Shared with me" sections with role badges
- Server-enforced permissions, HTML sanitizing, and save-conflict detection (409)

**Incomplete or deliberately left out**
- No real-time co-editing. Presence indicators show active document viewers; simultaneous edits are detected and the second editor is asked to reload.
- No sign-up or password reset (seeded users only)
- Data on the free host is not durable across restarts
- No comments or version history

**Next 2–4 hours:** version history with restore → persistent storage → real-time co-editing. Details in [ARCHITECTURE.md](ARCHITECTURE.md#what-id-build-next-with-another-24-hours).
