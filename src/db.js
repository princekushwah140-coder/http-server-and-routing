// Database connection + migration runner.
// SQLite via better-sqlite3. DB file path is configurable with the
// DATABASE_PATH environment variable (default: ./data/app.db).
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const DB_PATH =
  process.env.DATABASE_PATH || path.join(__dirname, "..", "data", "app.db");

// Make sure the folder for the DB file exists (e.g. ./data)
fs.mkdirSync(path.dirname(path.resolve(DB_PATH)), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Apply every pending migration in filename order, exactly once.
// Applied migrations are recorded in the schema_migrations table,
// so running this again is a safe no-op (idempotent).
function runMigrations() {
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
    .sort(); // 001_..., 002_... -> applied in order

  const alreadyApplied = new Set(
    db.prepare("SELECT name FROM schema_migrations").all().map((r) => r.name)
  );

  const recordMigration = db.prepare(
    "INSERT INTO schema_migrations (name) VALUES (?)"
  );

  const appliedNow = [];
  for (const file of files) {
    if (alreadyApplied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    // Run the migration + its record together: both happen or neither does.
    db.transaction(() => {
      db.exec(sql);
      recordMigration.run(file);
    })();
    appliedNow.push(file);
  }
  return appliedNow;
}

module.exports = { db, runMigrations, DB_PATH };
