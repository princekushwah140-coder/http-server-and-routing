// npm run seed — insert sample users/products.
// Idempotent: inserts only where the UNIQUE value (users.email,
// products.name), so running it twice creates no duplicates and no errors.
// All queries are parameterised (prepared statements with ? placeholders).
const { db, runMigrations } = require("../src/db");

// Make sure tables exist even if seed is run before migrate.
runMigrations();

const insertUser = db.prepare(
  "INSERT INTO users (name, email, age, role) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)"
);
const insertProduct = db.prepare(
  "INSERT INTO products (name, price, stock, category) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = ?)"
);

const seedUsers = [
  ["Prince Kushwaha", "princekushwah140@gmail.com", null, "Backend Developer Intern"],
  ["Aarav Sharma", "aarav.sharma@example.com", 24, "Frontend Developer"],
  ["Priya Singh", "priya.singh@example.com", 26, "Data Analyst"],
];

const seedProducts = [
  ["Mechanical Keyboard", 2499, 25, "Accessories"],
  ["Wireless Mouse", 999, 40, "Accessories"],
  ["USB-C Hub", 1799, 15, "Accessories"],
];

let usersInserted = 0;
let productsInserted = 0;

db.transaction(() => {
  for (const user of seedUsers) {
    usersInserted += insertUser.run(...user, user[1]).changes;
  }
  for (const product of seedProducts) {
    productsInserted += insertProduct.run(...product, product[0]).changes;
  }
})();

const userCount = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
const productCount = db.prepare("SELECT COUNT(*) AS c FROM products").get().c;

console.log(
  `Seed complete: ${usersInserted} user(s) and ${productsInserted} product(s) inserted ` +
    `(already-present rows skipped). Totals: ${userCount} users, ${productCount} products.`
);
db.close();
