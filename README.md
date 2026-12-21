# AssignIt

A task and team management app built with React, Express and MongoDB. Plan work, assign teammates, track progress and manage member access from one dashboard.

[Open the app](https://assign-it-fe.vercel.app) · [API](https://assign-it-be.vercel.app) · [Local setup](#local-setup) · [Verification](#verification) · [Deployment](#deployment)

## Features

- **Task management:** board/list views, priorities, due dates, search, filtering, duplication, subtasks, activity and trash/restore.
- **Team workflows:** admin-managed members, task assignment and member permissions.
- **Dashboard:** task totals, status and priority analytics.
- **Notifications:** in-app polling and unread status.
- **Account security:** cookie authentication, password changes and private, single-use member setup links.
- **Responsive interface:** desktop and mobile navigation.

File uploads are currently disabled. Task creation and editing work without uploads.

## Screenshots

| Dashboard | Task board |
|---|---|
| ![Dashboard with task analytics](docs/screenshots/dashboard.png) | ![Tasks organized by status](docs/screenshots/task-board.png) |

| Team management | Mobile layout |
|---|---|
| ![Admin team management](docs/screenshots/team-management.png) | ![Responsive mobile interface](docs/screenshots/mobile-layout.png) |

Screenshots use disposable local demo data.

## Stack and structure

| Layer | Technologies |
|---|---|
| Client | React 18, Vite, React Router, Redux Toolkit/RTK Query, Tailwind CSS, React Hook Form |
| Server | Node.js 24.x, Express 4, Mongoose 9, JWT, bcryptjs |
| Data | MongoDB, including shared rate-limit counters |
| Testing | Jest, Supertest, MongoDB Memory Server, Playwright |
| Hosting | Vercel: static frontend and serverless Express API |

```text
client/
  src/          React pages, components and API integrations
  e2e/          Playwright browser tests
  vercel.json   SPA fallback and frontend security headers
server/
  controllers/  Account and task workflows
  middlewares/  Authentication, authorization, CSRF and validation
  models/       Users, tasks, notifications and rate-limit counters
  tests/        Isolated backend regression tests
  index.js      Express app and serverless handler
```

The browser calls the Express REST API with cookies. The API checks authentication, permissions and request validation before accessing MongoDB.

## Local setup

### Requirements

- Node.js **24.x**, version **24.12 or later**, and npm.
- A local or dedicated development MongoDB database.
- Chromium or Chrome for browser tests.

Run these commands from the repository root:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
npm --prefix server ci
npm --prefix client ci
```

Set the following in `server/.env`:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/assignit
JWT_SECRET=replace-with-a-unique-random-secret-at-least-32-characters-long
NODE_ENV=development
PORT=8800
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
TRUST_PROXY=false
```

Set the following in `client/.env`:

```dotenv
VITE_APP_BASE_URL=http://localhost:8800
VITE_APP_ENABLE_UPLOADS=false
```

Use a unique random JWT secret and a development database. Keep `.env` files, credentials and database archives out of Git. Firebase configuration is unnecessary while uploads are disabled; optional fields are documented in [client/.env.example](client/.env.example).

Start each service in its own terminal, from the repository root:

```bash
(cd server && npm run dev)
```

```bash
(cd client && npm run dev)
```

Open [localhost:3000](http://localhost:3000). The API runs at [localhost:8800](http://localhost:8800).

## Accounts and security

Public signup creates a member account. Admin access is supplied privately through an authorized operational process; there is no public admin signup. Never publish demo passwords or setup tokens.

### Provision a member

1. Sign in as an admin and open **Team → Add New User**.
2. Enter the member's name, title, email and role.
3. Share the private setup link with the intended member.
4. The member chooses a password of 12–128 characters, then signs in.

The setup link expires after 24 hours and can be redeemed once. Provisioning preserves the admin's session. Setup links are shared manually; the app does not send email.

### Implemented protections

| Area | Behavior |
|---|---|
| Sessions | JWT and session-cookie lifetimes are both 24 hours; production session cookies use `HttpOnly`, `Secure` and `SameSite=None` |
| Requests | Exact-origin allowlist, CSRF checks on authenticated state changes and rejection of unsupported fields |
| Passwords | bcryptjs hashing and current-password verification before password changes |
| Setup tokens | Random 32-byte tokens, SHA-256 storage, expiry checks and atomic single-use redemption |
| Rate limits | Endpoint/IP counters stored in MongoDB and shared by serverless instances |
| Permissions | Admin-only management routes and assignment checks for member task access |
| Responses | API security headers, sensitive-response cache prevention and frontend CSP |

### Upload limitation

`VITE_APP_ENABLE_UPLOADS=false` hides upload controls and prevents Firebase initialization. Existing attachment references remain supported.

Before enabling uploads, implement a Firebase authentication bridge with private Storage rules, or an authenticated server upload endpoint. The Express JWT cookie does not authenticate Firebase Storage requests. Use a separate Firebase project/bucket for preview testing and do not enable public writes. Browser Firebase configuration is public; service-account credentials and private keys must never appear in `VITE_*` variables.

## Verification

Run from the repository root using Node.js 24.x:

```bash
# Backend: isolated MongoDB regression tests
npm --prefix server test -- --runInBand

# Browser tests: install Chromium once, then run
(cd client && npx playwright install chromium)
npm --prefix client run test:e2e

# Frontend production build
npm --prefix client run build

# Production dependency audits
npm --prefix client audit --omit=dev
npm --prefix server audit --omit=dev
```

To use an installed Chrome instead, run `PLAYWRIGHT_CHANNEL=chrome npm --prefix client run test:e2e`.

Backend and browser suites create ephemeral MongoDB instances. The shared test helper ignores configured `MONGODB_URI` values so teardown targets a test-owned database. Do not point test infrastructure at production.

### Verified release baseline

The security release at [`460de77`](https://github.com/HardikPratap/Assign-It/commit/460de773476d24203d42548362c2652df09ef310) was verified on **2026-12-21**:

| Check | Result |
|---|---|
| Backend tests | 79 passed |
| Playwright tests | 5 passed |
| Frontend production build | Passed |
| Client and server production audits | Zero reported vulnerabilities with `--omit=dev` |
| Live production smoke checks | 23 passed |
| Seed database backup | Restored and checked in an isolated database |

Live checks covered signup/login/logout, password changes, admin provisioning, concurrent and reused setup-token redemption, member permissions, task creation/editing/assignment, CSRF, origin rejection, headers, deep links and 24-hour cookie/JWT expiry. Chrome verified cross-site login/logout and disabled uploads without Firebase requests. Disposable smoke accounts, tasks and notifications were removed.

Expired setup tokens, expired-session flows and shared rate-limit behavior were checked in isolated regression tests. The live run did not prove routing across multiple Vercel instances or every browser's third-party-cookie policy. Audit results exclude development dependencies and reflect the verification date.

## Deployment

| Vercel project | Production URL | Root | Runtime |
|---|---|---|---|
| `assign-it-fe` | [assign-it-fe.vercel.app](https://assign-it-fe.vercel.app) | `client`, output `dist` | Node.js 24.x |
| `assign-it-be` | [assign-it-be.vercel.app](https://assign-it-be.vercel.app) | `server`, handler `index.js` | Node.js 24.x |

Both existing projects deploy from `main`. Check automatic Git deployments before starting a manual release to avoid duplicates. Frontend deep links use the SPA fallback in `client/vercel.json`.

### Production environment

Configure these in the respective Vercel project's **Production** environment:

| Project | Variable | Value or requirement |
|---|---|---|
| Server | `MONGODB_URI` | Intended production database connection; keep private |
| Server | `JWT_SECRET` | Cryptographically random secret, at least 32 characters; keep private |
| Server | `NODE_ENV` | `production` |
| Server | `ALLOWED_ORIGINS` | `https://assign-it-fe.vercel.app` |
| Server | `TRUST_PROXY` | `1` for the verified Vercel proxy topology |
| Client | `VITE_APP_BASE_URL` | `https://assign-it-be.vercel.app` |
| Client | `VITE_APP_ENABLE_UPLOADS` | `false` |

Rebuild the client after changing its variables; redeploy the server after changing its environment. Reassess proxy trust if the hosting topology changes.

For previews, use separate database resources and, if needed, a separate Firebase bucket. Set the preview API URL in the client and the exact preview frontend origin in the server allowlist. Dynamic preview URLs need explicit origins; wildcards are unsupported.

### Release and recovery checklist

1. Review the exact diff for secrets and generated files; run the checks above.
2. Record both current production deployment IDs for rollback.
3. Before data changes, create a database backup and verify restoration in an isolated database.
4. Confirm production variables, runtime and the intended database without printing secrets.
5. Push the reviewed commit to `main` and monitor both Git deployments.
6. Verify live account workflows, permissions, task assignment, cookies, headers and disabled uploads using disposable accounts; clean up afterward.
7. If a release-blocking check fails, restore the previous deployments and report the failure.

The initial fresh launch seeded one demo admin, two members, three tasks and three notifications. Its backup was restore-tested. Keep operational credentials, archives and deployment records outside Git. Deployment rollback does not restore database contents; a database restore requires a separate reviewed recovery operation.

## Known limitations

- Notifications use REST polling, without WebSockets or push delivery.
- Member setup links require private manual delivery; SMTP is not integrated.
- File uploads must remain disabled until secure upload authorization is implemented.
- The globe and dashboard can produce large frontend bundles.
- Structured monitoring and metrics are not included.
- Legacy predictable-password accounts, if imported, require an authorized audit and secure password setup; demo restrictions and cleanup need operational handling.
