# Website (`apps/user-web`)

The public Sultan X website (`sultanxgame.com`): Astro 7, static output, Arabic + English. Was the `sultanx-website` repo; its notes are in `docs/user-web/`. Monorepo-wide rules and the git workflow are in the root `CLAUDE.md`.

- Commands (inside `apps/user-web/`): `npm run dev` · `npm run build` (output `dist/`) · `npm run preview` · `npm run check`
- `SITE_URL` sets the canonical site URL per environment.
- Images and video go through Astro's asset pipeline; keep large source files out of git (`_incoming/` is ignored).
