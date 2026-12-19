// Authenticated API — UpStartInterns Task 04 (capstone).
//
// Security rules this app enforces (and the test suite proves):
//  1. Passwords are stored only as bcrypt hashes, never plaintext.
//     bcryptjs is the pure-JavaScript bcrypt implementation, so
//     `npm install` needs no native compiler toolchain on any OS —
//     that keeps "tests pass from a clean clone" true everywhere.
//  2. Login returns a signed JWT; protected routes require
//     `Authorization: Bearer <token>` (missing/invalid/expired -> 401).
//  3. Notes belong to a user (owner_id). Every note query is scoped
//     by the token's user id, so another user's note is invisible:
//     read/update/delete of someone else's note -> 404, exactly like
//     a note that does not exist (no information leak about ids).
//  4. All SQL is parameterised (? placeholders) — no string building.
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { createDb, runMigrations } = require("./db");

const JWT_SECRET = process.env.JWT_SECRET || "dev-only-secret-change-me";
if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET environment variable must be set in production");
}
const TOKEN_TTL = "1h";
const BCRYPT_ROUNDS = 10;

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(8, "password must be at least 8 characters").max(128),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1),
  })
  .strict();

const noteSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().max(10000).optional().default(""),
  })
  .strict();

const noteUpdateSchema = noteSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  { message: "provide at least one field to update" }
);

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) return next(result.error);
    req.body = result.data;
    return next();
  };
}

function createApp(db = createDb()) {
  runMigrations(db);
  const app = express();
  app.use(express.json());

  const q = {
    userByEmail: db.prepare(
      "SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?"
    ),
    userById: db.prepare(
      "SELECT id, name, email, created_at FROM users WHERE id = ?"
    ),
    insertUser: db.prepare(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)"
    ),
    // Every note statement is owner-scoped: id AND owner_id must match.
    ownNotes: db.prepare(
      "SELECT id, owner_id, title, body, created_at, updated_at FROM notes WHERE owner_id = ? ORDER BY id"
    ),
    ownNoteById: db.prepare(
      "SELECT id, owner_id, title, body, created_at, updated_at FROM notes WHERE id = ? AND owner_id = ?"
    ),
    insertNote: db.prepare(
      "INSERT INTO notes (owner_id, title, body) VALUES (?, ?, ?)"
    ),
    updateNote: db.prepare(
      "UPDATE notes SET title = ?, body = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?"
    ),
    deleteNote: db.prepare("DELETE FROM notes WHERE id = ? AND owner_id = ?"),
  };

  function issueToken(user) {
    return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
      expiresIn: TOKEN_TTL,
    });
  }

  // Auth middleware: Bearer token required on protected routes.
  function requireAuth(req, res, next) {
    const header = req.get("authorization") || "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) {
      return next(new ApiError(401, "UNAUTHORIZED", "Missing or malformed Authorization header"));
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = q.userById.get(payload.sub);
      if (!user) throw new Error("user no longer exists");
      req.user = user;
      return next();
    } catch {
      return next(new ApiError(401, "UNAUTHORIZED", "Invalid or expired token"));
    }
  }

  function ownNoteOr404(req) {
    const note = q.ownNoteById.get(Number(req.params.id), req.user.id);
    if (!note) {
      // Same response for "not yours" and "does not exist".
      throw new ApiError(404, "NOTE_NOT_FOUND", `Note with id ${req.params.id} not found`);
    }
    return note;
  }

  app.get("/", (req, res) => {
    res.json({
      success: true,
      message: "Welcome to the Authenticated API",
      endpoints: {
        health: "GET /api/health",
        register: "POST /api/auth/register",
        login: "POST /api/auth/login",
        me: "GET /api/auth/me (Bearer token)",
        notes: "GET|POST /api/notes (Bearer token)",
        noteById: "GET|PUT|DELETE /api/notes/:id (Bearer token, own notes only)",
      },
    });
  });

  app.get("/api/health", (req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ success: true, status: "OK", database: "connected", timestamp: new Date().toISOString() });
  });

  // --- Auth -------------------------------------------------------------
  app.post("/api/auth/register", validate(registerSchema), async (req, res, next) => {
    const { name, email, password } = req.body;
    try {
      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      const info = q.insertUser.run(name, email, passwordHash);
      const user = q.userById.get(info.lastInsertRowid);
      return res.status(201).json({
        success: true,
        message: "Registered successfully",
        data: { user, token: issueToken(user) },
      });
    } catch (err) {
      if (String(err.message).includes("UNIQUE constraint failed")) {
        return next(new ApiError(409, "EMAIL_ALREADY_EXISTS", `A user with email ${email} already exists`));
      }
      return next(err);
    }
  });

  app.post("/api/auth/login", validate(loginSchema), async (req, res, next) => {
    const { email, password } = req.body;
    const row = q.userByEmail.get(email);
    // Same 401 for unknown email and wrong password (no user enumeration).
    const ok = row ? await bcrypt.compare(password, row.password_hash) : false;
    if (!ok) {
      return next(new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password"));
    }
    const user = q.userById.get(row.id);
    return res.json({
      success: true,
      message: "Logged in successfully",
      data: { user, token: issueToken(user) },
    });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ success: true, data: req.user });
  });

  // --- Notes (protected, owner-scoped CRUD) ------------------------------
  app.get("/api/notes", requireAuth, (req, res) => {
    const notes = q.ownNotes.all(req.user.id);
    res.json({ success: true, count: notes.length, data: notes });
  });

  app.post("/api/notes", requireAuth, validate(noteSchema), (req, res) => {
    const info = q.insertNote.run(req.user.id, req.body.title, req.body.body);
    const note = q.ownNoteById.get(info.lastInsertRowid, req.user.id);
    res.status(201).json({ success: true, message: "Note created successfully", data: note });
  });

  app.get("/api/notes/:id", requireAuth, (req, res, next) => {
    try {
      return res.json({ success: true, data: ownNoteOr404(req) });
    } catch (err) {
      return next(err);
    }
  });

  app.put("/api/notes/:id", requireAuth, validate(noteUpdateSchema), (req, res, next) => {
    try {
      const existing = ownNoteOr404(req);
      q.updateNote.run(
        req.body.title ?? existing.title,
        req.body.body ?? existing.body,
        existing.id,
        req.user.id
      );
      return res.json({
        success: true,
        message: "Note updated successfully",
        data: q.ownNoteById.get(existing.id, req.user.id),
      });
    } catch (err) {
      return next(err);
    }
  });

  app.delete("/api/notes/:id", requireAuth, (req, res, next) => {
    try {
      const existing = ownNoteOr404(req);
      q.deleteNote.run(existing.id, req.user.id);
      return res.json({ success: true, message: "Note deleted successfully" });
    } catch (err) {
      return next(err);
    }
  });

  // 404 + central error handler: one consistent shape, no stack traces.
  app.use((req, res, next) => {
    next(new ApiError(404, "ROUTE_NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({
        error: {
          message: "Validation failed",
          code: "VALIDATION_ERROR",
          details: err.issues.map((i) => ({
            field: i.path.join(".") || "(body)",
            message: i.message,
            code: i.code,
          })),
        },
      });
    }
    if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
      return res.status(400).json({ error: { message: "Malformed JSON in request body", code: "MALFORMED_JSON" } });
    }
    if (err instanceof ApiError) {
      const error = { message: err.message, code: err.code };
      if (err.details) error.details = err.details;
      return res.status(err.status).json({ error });
    }
    console.error(err);
    return res.status(500).json({ error: { message: "Internal server error", code: "INTERNAL_ERROR" } });
  });

  return app;
}

module.exports = { createApp, ApiError };
