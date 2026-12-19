# Authenticated API with Tests

UpStartInterns **Task 04 (Capstone)** — a secured REST API with a test suite
that proves the security rules hold. Built with Express, SQLite (Node built-in `node:sqlite`, no native build)
zod validation, bcrypt password hashing and JWT auth.

## Security rules

1. **Passwords are hashed** with bcrypt (`bcryptjs`, the pure-JavaScript
   implementation — chosen so `npm install` needs no native compiler
   toolchain on any OS, keeping a clean clone installable everywhere).
   Plaintext passwords are never stored or returned.
2. **Token-based auth** — login/register return a signed JWT (1h expiry).
   Protected routes require `Authorization: Bearer <token>`;
   missing/invalid/expired tokens get `401`.
3. **Ownership** — notes belong to a user (`owner_id`). Every note query is
   scoped by the token's user id, so another user's note is invisible:
   reading/updating/deleting it returns `404`, exactly like a note that
   does not exist. Lists only ever contain your own notes.
4. **No user enumeration** — unknown email and wrong password both return
   the same `401 INVALID_CREDENTIALS`.
5. **Parameterised SQL only** (`?` placeholders) and structured errors:
   `{ "error": { "message": "...", "code": "...", "details": [...] } }`.

## Run it

```bash
npm install
npm start          # http://localhost:3000 (migrations run automatically)
npm run migrate    # optional: apply migrations manually (idempotent)
```

### Environment variables

| Variable        | Default            | Notes                                             |
| --------------- | ------------------ | ------------------------------------------------- |
| `PORT`          | `3000`             | HTTP port                                         |
| `JWT_SECRET`    | dev-only default   | **Set a long random secret in production.** The app refuses to start in production (`NODE_ENV=production`) without it. |
| `DATABASE_PATH` | `./data/app.db`    | SQLite file location                              |

See `.env.example`. Never commit a real `.env` (it is gitignored).

## Endpoints

| Method | Route                | Auth   | Description                              |
| ------ | -------------------- | ------ | ---------------------------------------- |
| GET    | `/`                  | —      | Endpoint index                           |
| GET    | `/api/health`        | —      | Health + database check                  |
| POST   | `/api/auth/register` | —      | Register `{name, email, password}` → user + token (duplicate email → `409`) |
| POST   | `/api/auth/login`    | —      | Login `{email, password}` → user + token (bad credentials → `401`) |
| GET    | `/api/auth/me`       | Bearer | Current user from token                  |
| GET    | `/api/notes`         | Bearer | List **your** notes only                 |
| POST   | `/api/notes`         | Bearer | Create note `{title, body?}`             |
| GET    | `/api/notes/:id`     | Bearer | Read own note (another user's → `404`)   |
| PUT    | `/api/notes/:id`     | Bearer | Update own note (another user's → `404`) |
| DELETE | `/api/notes/:id`     | Bearer | Delete own note (another user's → `404`) |

Validation failures → `400 VALIDATION_ERROR` with per-field details.
Unknown routes → `404 ROUTE_NOT_FOUND`. Malformed JSON → `400 MALFORMED_JSON`.

### Example

```bash
curl -X POST localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Prince","email":"prince@example.com","password":"secret-123"}'
# -> { "success": true, "data": { "user": {...}, "token": "<jwt>" } }

curl localhost:3000/api/notes -H 'Authorization: Bearer <jwt>'
```

## Tests

```bash
npm install
npm test
```

Uses Node's built-in test runner (`node:test`) + supertest. Each run uses a
fresh temporary database file and migrations auto-run in setup, so tests
pass from a clean clone with no manual steps. Coverage includes happy and
unhappy paths: register/login, hashed-password storage, duplicate email
(`409`), wrong password (`401`), unknown email (`401`), missing/invalid
token (`401`), validation errors (`400`), own CRUD, and cross-user
read/update/delete rejection (`404`) with the victim's data unchanged.

## Project structure

```
server.js            entry point (listens on PORT)
src/app.js           Express app factory: auth, notes, error handling
src/db.js            SQLite connection + idempotent migration runner
migrations/          001 users, 002 notes (owner_id)
scripts/migrate.js   manual migration runner
tests/api.test.js    node:test + supertest suite
```
