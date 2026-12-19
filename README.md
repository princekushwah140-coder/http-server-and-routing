# Database Layer with Migrations — UpStartInterns Task 03

Express API backed by a real **SQLite database** (`better-sqlite3`), with
**migration files** that create the schema and a **seed script** for sample
data. Builds on Task 01 (HTTP server and routing) and Task 02 (zod
validation + consistent error handling): the in-memory arrays are gone —
every route now reads/writes the database, and data survives restarts.

## Setup from scratch

```bash
npm install        # install dependencies
npm run migrate    # create tables from migrations/ (safe to re-run)
npm run seed       # insert sample users/products (safe to re-run)
npm start          # server on http://localhost:3000
```

That is the full rebuild: delete `data/app.db`, run the four commands, and
you are back to a working API with sample data.

Optional environment variables:

| Variable        | Default         | Meaning                        |
| --------------- | --------------- | ------------------------------ |
| `PORT`          | `3000`          | HTTP port                      |
| `DATABASE_PATH` | `./data/app.db` | SQLite database file location  |

## Database & migrations

- **Engine:** SQLite via `better-sqlite3` (synchronous, prepared
  statements). The DB file lives at `data/app.db` (gitignored).
- **Migrations** live in `migrations/` and run in filename order:
  - `001_create_users.sql` — `users` table
  - `002_create_products.sql` — `products` table
- The runner (`src/db.js`, invoked by `npm run migrate` and on server
  start) records each applied file in a `schema_migrations` table and only
  applies pending ones, each inside a transaction. **Running migrate twice
  is a no-op** — no errors, no duplicates. To evolve the schema later, add
  `003_....sql`; never edit an already-applied migration.
- **Seed** (`npm run seed`, `scripts/seed.js`) inserts 3 sample users and
  3 sample products only where the unique value is not already present, so it is
  also safe to run repeatedly.

### Schema

```sql
users    (id INTEGER PK, name TEXT, email TEXT UNIQUE, age INTEGER NULL,
          role TEXT NULL, created_at TEXT)
products (id INTEGER PK, name TEXT UNIQUE, price REAL CHECK (price > 0),
          stock INTEGER DEFAULT 0, category TEXT NULL, created_at TEXT)
schema_migrations (id INTEGER PK, name TEXT UNIQUE, applied_at TEXT)
```

### SQL injection safety

Every query is a **prepared statement with `?` placeholders** — user input
is passed as bound parameters and is never interpolated into SQL strings.

## API endpoints

| Method | Route            | Description                        |
| ------ | ---------------- | ---------------------------------- |
| GET    | `/`              | Welcome + endpoint list            |
| GET    | `/api/health`    | Health check (incl. DB check)      |
| GET    | `/api/users`     | All users from DB                  |
| GET    | `/api/users/:id` | One user by id (404 if missing)    |
| POST   | `/api/users`     | Create user (validated) → 201      |
| GET    | `/api/products`  | All products from DB               |
| POST   | `/api/products`  | Create product (validated) → 201   |

### Validation (zod, strict — unknown fields rejected)

- **User:** `name` 2–100 chars, `email` valid email, optional `age`
  (whole number 0–120), optional `role`.
- **Product:** `name` 2–100 chars, `price` > 0, optional `stock`
  (whole number ≥ 0, default 0), optional `category`.

### Error format (consistent everywhere)

```json
{ "error": { "message": "...", "code": "...", "details": [ ... ] } }
```

| Status | Code                     | When                              |
| ------ | ------------------------ | --------------------------------- |
| 400    | `VALIDATION_ERROR`       | Body fails zod schema (details per field) |
| 400    | `MALFORMED_JSON`         | Body is not valid JSON            |
| 404    | `USER_NOT_FOUND`         | No user with that id              |
| 404    | `ROUTE_NOT_FOUND`        | Unknown route                     |
| 409    | `EMAIL_ALREADY_EXISTS`   | Duplicate user email (unique)     |
| 409    | `PRODUCT_ALREADY_EXISTS` | Duplicate product name (unique)   |
| 413    | `PAYLOAD_TOO_LARGE`      | Body too large                    |
| 500    | `INTERNAL_ERROR`         | Unexpected (details never leaked) |

## Try it (curl)

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/users
curl http://localhost:3000/api/users/1
curl http://localhost:3000/api/products

# Create a user -> 201
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@example.com","age":22}'

# Same email again -> 409 EMAIL_ALREADY_EXISTS
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@example.com"}'

# Invalid body -> 400 VALIDATION_ERROR with per-field details
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"T","email":"not-an-email","isAdmin":true}'

# Malformed JSON -> 400 MALFORMED_JSON
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" -d '{bad json'
```

## Project structure

```
server.js              Express app, routes, validation, error handling
src/db.js              SQLite connection + migration runner
migrations/            001_create_users.sql, 002_create_products.sql
scripts/migrate.js     npm run migrate
scripts/seed.js        npm run seed
data/app.db            SQLite file (created by migrate, gitignored)
```
