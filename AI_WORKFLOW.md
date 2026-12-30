# AI workflow note

## Tools used

- **Claude Code** (Anthropic, in the Claude desktop app) as a pair programmer for reading the brief, scaffolding, writing code, running tests and driving a browser to check the UI.
- *(Add any other tools you used, e.g. Copilot or ChatGPT, or delete this line.)*

## Where AI materially sped things up

- **Turning the brief into a scoped plan.** It drafted a requirements checklist from the brief that I used to cut scope: version check instead of real-time editing, import-as-new-doc instead of attachments, and viewer/editor roles as the one stretch goal.
- **Boilerplate and glue:** the Express routes, SQLite schema, seed data, the fetch wrapper, and most of the CSS were drafted quickly, which left time for the parts that needed thought.
- **Test writing:** it produced the first version of the sharing permission-matrix tests fast. I then checked each one against the intended rules.
- **Browser checks:** it drove a real browser through the flows (create → format → reload → share → sign in as the viewer → import .docx) and inspected the saved HTML.

## What I changed or rejected

These came up during the build and were caught by running things, not by trusting the output:

- **Server "started" but was not running.** Express 5 hands `listen` errors (like a port already in use) to the callback instead of throwing. The first version logged "listening" and then quietly exited, while requests hit another process on that port. I added explicit error handling that exits with a clear message, and moved the default port.
- **Underline was lost on .docx import.** `mammoth` drops underline unless you map it (`u => u`). Found by importing a real Word file and reading the output. Fixed, and covered by a test.
- **A bug in the autosave state.** The first draft read the save status from a React ref that only updated on re-render, so a failed or conflicting save could be retried in a loop right away. I changed it so the ref updates at the same moment as the status.
- **Redundant dependency.** The draft added `@tiptap/extension-underline`, but TipTap 3's StarterKit already includes Underline and Link. Removed.
- **Rejected:** real-time collaboration with Yjs/WebSockets (too much risk for the timebox); storing raw editor HTML without server-side sanitizing (an XSS risk, because the API can't assume the client cleaned it); returning 403 to users with no access (that reveals which documents exist, so they get 404).

## How I verified correctness, UX and reliability

- **Automated:** 15 API integration tests run the real Express app against an in-memory SQLite database. They cover auth, persistence of formatting, sanitization, the 409 conflict path, every sharing role, revoking access, and import of all three file types plus bad input. `npm test` passes.
- **Manual, in a real browser:** every formatting control checked against the saved HTML after a reload; sharing tested by signing in as each demo user; viewer read-only checked in the UI (no toolbar, non-editable) *and* at the API (403); the browser console checked for unexpected errors.
- **Production build:** `npm run build && npm start` smoke-tested (health check, static client, 401 for unauthenticated API calls) before deploying.
- **My rule:** AI output counted as done only after a test or a real run showed it working. Several of the bugs above passed a read-through and only showed up when exercised.
