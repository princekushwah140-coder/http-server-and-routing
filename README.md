# Validation and Error Handling

UpStartInterns Backend Development (Node.js) — **Task 02**

This project extends Task 01 (HTTP server and routing) with:

- **Request validation with [zod](https://zod.dev)** — every request body is checked against a schema before the route handler runs. Schemas use `.strict()`, so unknown/extra fields are rejected instead of silently ignored.
- **A central error-handling middleware** — every error (validation failure, malformed JSON, unknown route, unexpected crash) is caught in one place and returned in one consistent shape. Stack traces and internal details are never sent to the client.

## How to run

### Prerequisites

- Node.js (v18 or later) — check with `node --version`
- npm

### Steps

```bash
# 1. Clone the repository
git clone <your-repo-url>
cd <repo-folder>

# 2. Install dependencies (express + zod)
npm install

# 3. Start the server
npm start
```

The server runs at **http://localhost:3000**

## Endpoints

| Method | Route             | Description                              |
| ------ | ----------------- | ---------------------------------------- |
| GET    | `/`               | Welcome message and endpoint list        |
| GET    | `/api/health`     | Server health check                      |
| GET    | `/api/users`      | List of users                            |
| GET    | `/api/users/:id`  | Single user by ID (e.g. `/api/users/1`)  |
| POST   | `/api/users`      | Create a user (validated) → `201`        |
| GET    | `/api/products`   | List of products                         |
| POST   | `/api/products`   | Create a product (validated) → `201`     |
| *      | any other route   | `404` in the standard error format       |

Data is stored in memory, so created users/products reset when the server restarts.

## Validation rules

### `POST /api/users`

| Field   | Type   | Required | Rules                                  |
| ------- | ------ | -------- | -------------------------------------- |
| `name`  | string | yes      | 2–100 characters (trimmed)             |
| `email` | string | yes      | must be a valid email address          |
| `age`   | number | no       | whole number, 0–120                    |

### `POST /api/products`

| Field      | Type   | Required | Rules                          |
| ---------- | ------ | -------- | ------------------------------ |
| `name`     | string | yes      | 2–100 characters (trimmed)     |
| `price`    | number | yes      | must be greater than 0         |
| `stock`    | number | no       | whole number, 0 or more (default `0`) |
| `category` | string | no       | 1–50 characters                |

Any field not listed above is rejected (`.strict()` schemas). For example, sending `{ "name": "A", "email": "a@b.com", "isAdmin": true }` fails validation because `isAdmin` is not an allowed field.

## Error format

Every error response uses the same shape:

```json
{
  "error": {
    "message": "Human-readable summary",
    "code": "MACHINE_READABLE_CODE",
    "details": [
      { "field": "email", "message": "email must be a valid email address", "code": "invalid_string" }
    ]
  }
}
```

`details` is included for validation errors and lists every problem found, one entry per field.

| Situation                     | Status | `code`              |
| ----------------------------- | ------ | ------------------- |
| Validation failed             | 400    | `VALIDATION_ERROR`  |
| Malformed JSON body           | 400    | `MALFORMED_JSON`    |
| User id not found             | 404    | `USER_NOT_FOUND`    |
| Unknown route                 | 404    | `ROUTE_NOT_FOUND`   |
| Request body too large        | 413    | `PAYLOAD_TOO_LARGE` |
| Unexpected server error       | 500    | `INTERNAL_ERROR`    |

## Try it (curl examples)

### Existing GET routes (from Task 01)

```bash
curl http://localhost:3000/
curl http://localhost:3000/api/health
curl http://localhost:3000/api/users
curl http://localhost:3000/api/users/1
curl http://localhost:3000/api/products
```

### Valid requests → `201 Created`

```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name": "Rahul Verma", "email": "rahul@example.com", "age": 21}'

curl -X POST http://localhost:3000/api/products \
  -H "Content-Type: application/json" \
  -d '{"name": "Laptop Stand", "price": 1499, "stock": 25, "category": "Accessories"}'
```

Response:

```json
{
  "success": true,
  "message": "User created successfully",
  "data": { "id": 4, "name": "Rahul Verma", "email": "rahul@example.com", "age": 21 }
}
```

### Invalid body → `400 VALIDATION_ERROR`

```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name": "R", "email": "not-an-email", "age": -5}'
```

```json
{
  "error": {
    "message": "Validation failed",
    "code": "VALIDATION_ERROR",
    "details": [
      { "field": "name", "message": "name must be at least 2 characters", "code": "too_small" },
      { "field": "email", "message": "email must be a valid email address", "code": "invalid_string" },
      { "field": "age", "message": "age cannot be negative", "code": "too_small" }
    ]
  }
}
```

### Extra / unknown field → `400 VALIDATION_ERROR`

```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name": "Rahul Verma", "email": "rahul@example.com", "isAdmin": true}'
```

```json
{
  "error": {
    "message": "Validation failed",
    "code": "VALIDATION_ERROR",
    "details": [
      { "field": "(body)", "message": "Unrecognized key(s) in object: 'isAdmin'", "code": "unrecognized_keys" }
    ]
  }
}
```

### Malformed JSON → `400 MALFORMED_JSON`

```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name": "Rahul", '
```

```json
{
  "error": {
    "message": "Malformed JSON in request body",
    "code": "MALFORMED_JSON"
  }
}
```

### Unknown route → `404 ROUTE_NOT_FOUND`

```bash
curl http://localhost:3000/unknown-route
```

```json
{
  "error": {
    "message": "Route not found: GET /unknown-route",
    "code": "ROUTE_NOT_FOUND"
  }
}
```

## How it works

1. `validate(schema)` middleware runs before each POST handler. It parses `req.body` with zod's `safeParse`; on success the handler receives clean, typed data, on failure the `ZodError` is passed to `next()`.
2. Route handlers signal expected errors (like a missing user) with `next(new ApiError(404, "USER_NOT_FOUND", "..."))` instead of formatting responses themselves.
3. One central error-handling middleware at the end converts every error type — `ZodError`, body-parser `SyntaxError` (malformed JSON), `ApiError`, and anything unexpected — into the standard `{ error: { message, code, details? } }` shape. Unexpected errors are logged on the server and returned as a generic `500 INTERNAL_ERROR` with no stack trace or internal details.

## Tech stack

- Node.js
- Express
- zod

## Author

Prince Kushwaha
