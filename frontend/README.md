# Sallora front end

React 19 + Vite 8 + TypeScript, created from the official `create-vite` `react-ts` template.
The landing page is at `/` (`src/landing/`). The staff have three pages: the live table board at `/board` (`src/board/`), their team at `/team`, and `/invite`, which an invite link opens (both in `src/people/`). `/board` and `/team` show the sign-in to whoever isn't signed in.

Run it from the repository root with `npm run dev` (see the root [README](../README.md)). It serves http://localhost:5173 and forwards `/api/…` calls to the back end.

- Brand tokens: `src/styles/tokens.css` (copied from [`docs/brand-book.md`](../docs/brand-book.md))
- Every string in Albanian, Macedonian and English: `src/i18n/messages.ts`
- Tests: `npm test`
- Whoever puts this online must send `/board`, `/team` and `/invite` to `index.html`, because the browser picks the page. The rest of the list is in [`docs/stack.md`](../docs/stack.md#before-sallora-goes-online).
