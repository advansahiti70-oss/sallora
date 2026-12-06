# Sallora front end

React 19 + Vite 8 + TypeScript, created from the official `create-vite` `react-ts` template.
The landing page is at `/` (`src/landing/`), and a café owner starts a free pilot at `/sign-up`. The staff have four pages: the live table board at `/board` (`src/board/`), their team at `/team`, the waiting and clearing time at `/settings`, and `/invite`, which an invite link opens (the last three in `src/people/`). `/board`, `/team` and `/settings` show the sign-in to whoever isn't signed in, and *Team* and *Settings* only appear for the roles that may open them.

Run it from the repository root with `npm run dev` (see the root [README](../README.md)). It serves http://localhost:5173 and forwards `/api/…` calls to the back end.

- Brand tokens: `src/styles/tokens.css` (copied from [`docs/brand-book.md`](../docs/brand-book.md))
- Every string in Albanian, Macedonian and English: `src/i18n/messages.ts`
- Tests: `npm test`
- Whoever puts this online must send `/board`, `/team`, `/settings`, `/sign-up` and `/invite` to `index.html`, because the browser picks the page. The rest of the list is in [`docs/stack.md`](../docs/stack.md#before-sallora-goes-online).
