# Sallora front end

React 19 + Vite 8 + TypeScript, created from the official `create-vite` `react-ts` template.
It has two pages: the landing page at `/` (`src/landing/`) and the staff's live table board at `/board` (`src/board/`).

Run it from the repository root with `npm run dev` (see the root [README](../README.md)). It serves http://localhost:5173 and forwards `/api/…` calls to the back end.

- Brand tokens: `src/styles/tokens.css` (copied from [`docs/brand-book.md`](../docs/brand-book.md))
- Every string in Albanian, Macedonian and English: `src/i18n/messages.ts`
- Tests: `npm test`
- Whoever puts this online must send `/board` to `index.html`, because the browser picks the page.
