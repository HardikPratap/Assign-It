# AssignIt

AssignIt is a full-stack task and team management application with dashboard analytics, board and list views, role-based access, in-app notifications, password changes, and secure member provisioning.

## Features

- Dashboard task counts and priority analytics
- Task CRUD, duplication, subtasks, activity, trash/restore, search and filtering
- Board and list views
- Admin/member role-based access
- Secure HttpOnly cookie authentication
- CSRF protection and origin allowlisting
- Admin-managed member provisioning with 24-hour, single-use password setup links
- In-app notification polling and unread status
- Responsive desktop/mobile navigation

## Screenshots

| Dashboard | Task Board |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Task board](docs/screenshots/task-board.png) |

| Team Management | Mobile Layout |
|---|---|
| ![Team management](docs/screenshots/team-management.png) | ![Mobile layout](docs/screenshots/mobile-layout.png) |

Screenshots use disposable local demo data only.

## Technology

| Area | Technology |
|---|---|
| Frontend | React 18, Vite, React Router, Redux Toolkit/RTK Query, Tailwind CSS, React Hook Form |
| Backend | Node.js 24.12+, Express 4, Mongoose 9.13.6, JWT, bcryptjs |
| Database | MongoDB |
| Browser tests | Playwright + Chromium |
| Backend tests | Jest, Supertest, MongoDB Memory Server |
| Deployment | Vercel-compatible frontend/static build and serverless Express handler |

## Architecture

```mermaid
flowchart LR
    Browser[React SPA] -->|REST, credentials: include| API[Express API]
    API --> Auth[JWT/Cookie and RBAC middleware]
    API --> CSRF[CSRF and origin middleware]
    API --> Controllers[User and Task controllers]
    Controllers --> MongoDB[(MongoDB)]
    Auth --> Controllers
    CSRF --> Controllers
```

## Prerequisites

- Node.js 24.12 or newer
- npm
- MongoDB URI for normal local/server operation
- Chromium for Playwright browser tests

## Environment setup

Copy the placeholders in both example files:

```bash
cp client/.env.example client/.env
cp server/.env.example server/.env
```

### Client

Create `client/.env`:

```dotenv
VITE_APP_BASE_URL=http://localhost:8800
VITE_APP_ENABLE_UPLOADS=false
VITE_APP_FIREBASE_API_KEY=replace-with-your-firebase-api-key
VITE_APP_FIREBASE_AUTH_DOMAIN=replace-with-your-project.firebaseapp.com
VITE_APP_FIREBASE_PROJECT_ID=replace-with-your-preview-project-id
VITE_APP_FIREBASE_STORAGE_BUCKET=replace-with-your-preview-storage-bucket
VITE_APP_FIREBASE_MESSAGING_SENDER_ID=replace-with-your-messaging-sender-id
VITE_APP_FIREBASE_APP_ID=replace-with-your-firebase-app-id
VITE_APP_FIREBASE_MEASUREMENT_ID=
```

### Server

Create `server/.env`:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/assignit
JWT_SECRET=replace-with-at-least-32-random-characters
PORT=8800
NODE_ENV=development
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
TRUST_PROXY=false
```

Use an isolated database and unique JWT secret for development. Never commit a real secret or production URI.

Browser Firebase values are public application configuration. Do not place service-account JSON, private keys or Firebase Admin credentials in `VITE_*` variables.

For preview isolation, set `VITE_APP_ENABLE_UPLOADS=false`. Upload controls are hidden and Firebase variables are not required. A dedicated preview bucket should have deny-write rules; production Firebase rules must not be changed.

## Preview deployment configuration

1. Create separate Vercel projects for `client` and `server`.
2. Set the client root to `client` and output directory to `dist`.
3. Set the server root to `server` and use `index.js` with `@vercel/node`.
4. Deploy the server first without production traffic.
5. Record the preview API origin, including scheme and host.
6. Configure the preview client project:
   - `VITE_APP_BASE_URL=<preview API origin>`
   - Firebase browser variables for the dedicated preview project
7. Set the preview server project `ALLOWED_ORIGINS` to the exact preview frontend origin.
8. Redeploy the server after changing `ALLOWED_ORIGINS`.
9. Redeploy the client after changing `VITE_APP_BASE_URL`.
10. Verify CORS, cookies and `ALLOWED_ORIGINS` before enabling smoke tests.

Dynamic Vercel preview URLs require each exact frontend origin to be configured in `ALLOWED_ORIGINS`; wildcards are not supported.

### Firebase upload authorization

The current upload code sends files directly from the browser to Firebase Storage using the Firebase SDK. It does not authenticate the upload with the Express JWT cookie or send an Express authorization token.

Before preview/file-upload testing:
- Do not enable public Storage writes.
- Configure a dedicated preview Firebase project and private preview bucket.
- Configure authenticated Firebase Storage rules.
- Add a supported Firebase authentication bridge, or move uploads behind an Express endpoint that validates `protectRoute` and obtains isolated server-side credentials.
- Then return Firebase download URLs to the task API.

The current Express JWT cookie is not readable or accepted as Firebase identity by itself. Upload authorization is therefore a manual configuration blocker until the Firebase authentication bridge is implemented.

### Temporary preview upload disablement

Set `VITE_APP_ENABLE_UPLOADS=false` for preview builds. This is the default. When disabled:
- Firebase is not initialized and Firebase browser variables are not required.
- Upload controls are hidden.
- Task creation and editing remain available.
- Existing attachment URL references remain unchanged.

For a dedicated preview bucket, configure Storage rules that deny writes to all principals. Do not modify or weaken production Firebase rules. Preview should use a separate bucket/project where possible.

## Install and run

```bash
cd server
npm ci
npm run dev
```

In another terminal:

```bash
cd client
npm ci
npm run dev
```

- Frontend: `http://localhost:3000`
- API: `http://localhost:8800`

## Admin member provisioning

1. Sign in with an account whose `isAdmin` value is true.
2. Open **Team**, then **Add New User**.
3. Enter the member's name, title, email and role.
4. Use the private setup-link panel to copy and send the link to the intended member.
5. The link expires after 24 hours and can only be redeemed once.
6. The member opens the link, chooses a password of at least 12 characters, and logs in.

Public signup remains available for legitimate self-registration. Public registration does not grant admin privileges.

Existing accounts provisioned with former email-based passwords should be audited and required to complete a new password setup through an authorized operational process. Do not modify production accounts as part of local remediation.

## Verification commands

Backend tests use isolated MongoDB memory servers:

```bash
cd server
NODE_ENV=test npm test -- --runInBand
```

Browser tests start an isolated API and frontend:

```bash
cd client
npx playwright install chromium
npm run test:e2e
```

Production frontend build:

```bash
cd client
npm run build
```

Dependency audit:

```bash
cd client && npm audit --omit=dev
cd server && npm audit --omit=dev
```

## Verified status

- Backend suite: 79 tests passing
- Playwright suite: 5 tests passing
- Frontend production build: passing
- Production dependency audits: zero reported production vulnerabilities at the time of verification

## Known limitations

- Notifications use REST polling, not real-time WebSockets or push events.
- Member setup delivery is UI-assisted/private-link based; it is not an SMTP/email workflow.
- File uploads are disabled by default for preview via `VITE_APP_ENABLE_UPLOADS=false`. Existing attachment references remain supported; new uploads require authenticated Firebase setup.
- The 3D globe and dashboard can produce large frontend bundles.
- The repository does not provide structured observability or metrics.
- No live production deployment was tested or changed.
- Existing demo-account restrictions and cleanup processes require separate operational handling.

## Pending deployment checks

- Set `ALLOWED_ORIGINS` to the exact production frontend origin.
- Configure `MONGODB_URI`, `JWT_SECRET`, and `TRUST_PROXY` in the hosting platform.
- Verify HTTPS, cross-site `Secure; SameSite=None` cookies and browser third-party-cookie behavior.
- Verify serverless proxy trust and shared MongoDB rate-limit counters.
- Verify production CSP and security headers against the deployed frontend and Firebase storage usage.
- Perform live signup, login, logout, password setup, password change and member/admin flows using disposable accounts.

## Repository metadata

**Suggested GitHub description**

> AssignIt: secure MERN task management with dashboards, Kanban workflows, RBAC and admin member provisioning.

**Suggested topics**

`mern`, `react`, `vite`, `redux-toolkit`, `mongodb`, `express`, `task-management`, `kanban`, `rbac`, `playwright`, `jest`, `security`
