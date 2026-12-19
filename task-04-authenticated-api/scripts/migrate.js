const { createDb, runMigrations } = require("../src/db");
const applied = runMigrations(createDb());
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database already up to date");
