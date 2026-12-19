// Database connection + migration runner (same pattern as Task 03).
// Uses Node's built-in SQLite (node:sqlite, Node >= 22.5) instead of a
// native module, so `npm install` never needs a compiler toolchain and
// the test suite passes from a clean clone on any OS.
// Path configurable with DATABASE_PATH (default ./data/app.db);
// tests pass a temp file via createDb().
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function createDb(dbPath) {
  const resolved =
    dbPath ||
    process.env.DATABASE_PATH ||
    path.join(__dirname, "..", "data", "app.db");
  if (resolved !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(resolved)), { recursive: true });
  }
  const db = new DatabaseSync(resolved);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

// Apply every pending migration in filename order, exactly once.
// Recorded in schema_migrations, so re-running is a safe no-op.
function runMigrations(db) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id         INTEGER PRIMARY KEY AUTOINCREMENT,
       name       TEXT NOT NULL UNIQUE,
       applied_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`
  );
  const migrationsDir = path.join(__dirname, "..", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const alreadyApplied = new Set(
    db.prepare("SELECT name FROM schema_migrations").all().map((r) => r.name)
  );
  const record = db.prepare("INSERT INTO schema_migrations (name) VALUES (?)");
  const appliedNow = [];
  for (const file of files) {
    if (alreadyApplied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    // Migration + its record together: both happen or neither does.
    db.exec("BEGIN");
    try {
      db.exec(sql);
      record.run(file);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    appliedNow.push(file);
  }
  return appliedNow;
}

module.exports = { createDb, runMigrations };
