# Deployment

This project uses a split deployment:

- Cloudflare Pages serves the Vite frontend from `dist/public`.
- A Node.js host runs the existing Express backend from `dist/index.js`.

The backend remains responsible for tRPC, OAuth, database access, suppression lists, campaign history, storage proxying, and Brevo email delivery.

## Cloudflare Pages

Create a Pages project from this repository with these settings:

```text
Build command: pnpm run build:frontend
Build output directory: dist/public
Root directory: /
```

Set this Pages build variable:

```text
VITE_API_BASE_URL=https://your-backend.example.com
```

`VITE_API_BASE_URL` is public configuration. It is compiled into browser code and must never contain a secret.

The Pages project does not need Wrangler or a `wrangler.jsonc` file. It is a static Vite deployment and is independent of the backend deployment.

## Node backend

Use a Node-compatible web-service host. Render's free web-service tier is suitable for a personal, low-volume deployment, although free services may sleep while idle. Configure the service with:

```text
Build command: pnpm run build:server
Start command: pnpm start
```

The host must provide the port through `PORT`. The server also accepts `NODE_ENV=production`.

Set `PUBLIC_BACKEND_URL` to the public HTTPS URL of this backend and set `FRONTEND_ORIGIN` to the exact Cloudflare Pages origin. Do not include a trailing slash in either value.

## Backend environment variables

Required at runtime:

```text
DATABASE_URL=mysql://...
JWT_SECRET=...
OAUTH_SERVER_URL=https://api.manus.im
OWNER_OPEN_ID=...
VITE_APP_ID=...
BREVO_API_KEY=...
EMAIL_FROM=verified-sender@example.com
EMAIL_FROM_NAME=Personal Mailer
FRONTEND_ORIGIN=https://your-project.pages.dev
PUBLIC_BACKEND_URL=https://your-backend.example.com
BUILT_IN_FORGE_API_URL=https://forge.manus.ai
BUILT_IN_FORGE_API_KEY=...
```

The following values are server-only and must be configured as backend secrets:

- `DATABASE_URL`
- `JWT_SECRET`
- `OWNER_OPEN_ID`
- `BREVO_API_KEY`
- `BUILT_IN_FORGE_API_KEY`

`EMAIL_FROM` and `EMAIL_FROM_NAME` are also backend configuration. `EMAIL_FROM` must be verified in Brevo.

The browser-safe values `VITE_APP_ID`, `VITE_OAUTH_PORTAL_URL`, `VITE_APP_TITLE`, `VITE_APP_LOGO`, and any `VITE_*` analytics values belong in the Pages build environment only when the frontend uses them.

## Database variables

The application runtime and `drizzle.config.ts` both read `DATABASE_URL`. It is the only database variable required by this repository.

`DRIZZLE_DATABASE_URL` is not read by the application or Drizzle configuration. It is a legacy Manus environment value and can be omitted from the Node host unless another external migration process specifically requires it.

Run schema migrations from a trusted environment with `DATABASE_URL` configured:

```bash
pnpm run db:push
```

Do not run schema migrations automatically from every web-service startup.

## Cross-origin authentication and API requests

The frontend sends tRPC requests to `${VITE_API_BASE_URL}/api/trpc` with credentials enabled.

The backend:

- Allows only the exact `FRONTEND_ORIGIN` value.
- Allows credentialed requests and the `Authorization` header.
- Trusts the first reverse-proxy hop so HTTPS forwarding is recognized.
- Sets secure, `SameSite=None` session cookies in production.
- Starts OAuth at `/api/oauth/start` on the backend.
- Uses `PUBLIC_BACKEND_URL/api/oauth/callback` as the OAuth callback.
- Redirects successful login back to `FRONTEND_ORIGIN`.

Register the backend callback URL with the OAuth provider:

```text
https://your-backend.example.com/api/oauth/callback
```

The frontend origin and backend origin must both use HTTPS in production.

## Local development

For the existing same-origin development flow:

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

For a split-origin local test, run the backend on one origin and set:

```text
VITE_API_BASE_URL=http://localhost:3000
FRONTEND_ORIGIN=http://localhost:5173
PUBLIC_BACKEND_URL=http://localhost:3000
```

Use HTTPS for testing the real production cookie behavior. Browsers reject secure cookies over ordinary HTTP.

## Validation

Run the full local checks:

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm test
pnpm run build:frontend
pnpm run build:server
pnpm run build
```

The expected artifacts are:

```text
dist/public/index.html
dist/public/assets/*
dist/index.js
```

Before configuring the host, verify that the frontend bundle contains no backend secret values. Only `VITE_*` variables should be available to browser code.
