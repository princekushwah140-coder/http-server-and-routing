// npm run migrate — apply pending migrations in order (idempotent).
const { db, runMigrations, DB_PATH } = require("../src/db");

const applied = runMigrations();
if (applied.length === 0) {
  console.log("No pending migrations. Database is up to date.");
} else {
  for (const name of applied) console.log(`Applied migration: ${name}`);
}
console.log(`Database: ${DB_PATH}`);
db.close();
