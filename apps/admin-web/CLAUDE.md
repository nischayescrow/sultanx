# Admin web (`apps/admin-web`)

React 19 + Vite admin panel UI for Sultan X. Its stack, conventions and rules are documented together with the admin API in `../admin-api/CLAUDE.md` (see the **Frontend** section). Monorepo-wide rules and the git workflow are in the root `CLAUDE.md`.

- Commands (inside `apps/admin-web/`): `npm run dev` (port `VITE_PORT`, default 3001) · `npm run build` · `npm run lint` · `npm run preview`
- Env: `VITE_BACKEND_URL` (admin API base URL). Anything starting with `VITE_` ends up in the public JS bundle, so never put secrets or passwords in it.
