const express = require("express");
const { z } = require("zod");
const { db, runMigrations } = require("./src/db");

const app = express();
const PORT = process.env.PORT || 3000;

// Apply any pending migrations on startup so the API never runs
// against missing tables. (You can also run `npm run migrate` yourself;
// it is idempotent, so doing both is safe.)
runMigrations();

// ---------------------------------------------------------------------------
// Error helpers
// Every error response uses one consistent shape:
//   { "error": { "message": "...", "code": "...", "details": [...] } }
// ---------------------------------------------------------------------------

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Validation schemas (zod, .strict() rejects unknown/extra fields)
// ---------------------------------------------------------------------------

const createUserSchema = z
  .object({
    name: z
      .string({ required_error: "name is required" })
      .trim()
      .min(2, "name must be at least 2 characters")
      .max(100, "name must be at most 100 characters"),
    email: z
      .string({ required_error: "email is required" })
      .trim()
      .email("email must be a valid email address"),
    age: z
      .number()
      .int("age must be a whole number")
      .min(0, "age cannot be negative")
      .max(120, "age must be 120 or less")
      .optional(),
    role: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const createProductSchema = z
  .object({
    name: z
      .string({ required_error: "name is required" })
      .trim()
      .min(2, "name must be at least 2 characters")
      .max(100, "name must be at most 100 characters"),
    price: z
      .number({ required_error: "price is required" })
      .positive("price must be greater than 0"),
    stock: z
      .number()
      .int("stock must be a whole number")
      .min(0, "stock cannot be negative")
      .optional(),
    category: z.string().trim().min(1).max(50).optional(),
  })
  .strict();

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      return next(result.error);
    }
    req.body = result.data;
    return next();
  };
}

// Parse JSON bodies; malformed JSON -> clean 400 via central error handler.
app.use(express.json());

// ---------------------------------------------------------------------------
// Prepared statements — parameterised queries ONLY (? placeholders).
// User input is never interpolated into SQL, which prevents SQL injection.
// ---------------------------------------------------------------------------

const queries = {
  allUsers: db.prepare(
    "SELECT id, name, email, age, role, created_at FROM users ORDER BY id"
  ),
  userById: db.prepare(
    "SELECT id, name, email, age, role, created_at FROM users WHERE id = ?"
  ),
  insertUser: db.prepare(
    "INSERT INTO users (name, email, age, role) VALUES (?, ?, ?, ?)"
  ),
  allProducts: db.prepare(
    "SELECT id, name, price, stock, category, created_at FROM products ORDER BY id"
  ),
  productById: db.prepare(
    "SELECT id, name, price, stock, category, created_at FROM products WHERE id = ?"
  ),
  insertProduct: db.prepare(
    "INSERT INTO products (name, price, stock, category) VALUES (?, ?, ?, ?)"
  ),
};

// Route 1: Home — lists endpoints
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to the Database Layer API",
    endpoints: {
      home: "GET /",
      health: "GET /api/health",
      users: "GET /api/users",
      userById: "GET /api/users/:id",
      createUser: "POST /api/users",
      products: "GET /api/products",
      createProduct: "POST /api/products",
    },
  });
});

// Route 2: Health check (also confirms the database answers)
app.get("/api/health", (req, res) => {
  db.prepare("SELECT 1").get();
  res.status(200).json({
    success: true,
    status: "OK",
    database: "connected",
    message: "Server is running",
    timestamp: new Date().toISOString(),
  });
});

// Route 3: Get all users (from DB)
app.get("/api/users", (req, res) => {
  const users = queries.allUsers.all();
  res.status(200).json({ success: true, count: users.length, data: users });
});

// Route 4: Get a single user by ID (parameterised)
app.get("/api/users/:id", (req, res, next) => {
  const user = queries.userById.get(Number(req.params.id));
  if (!user) {
    return next(
      new ApiError(404, "USER_NOT_FOUND", `User with id ${req.params.id} not found`)
    );
  }
  return res.status(200).json({ success: true, data: user });
});

// Route 5: Create a user (validated, stored in DB; duplicate email -> 409)
app.post("/api/users", validate(createUserSchema), (req, res, next) => {
  const { name, email, age = null, role = null } = req.body;
  try {
    const info = queries.insertUser.run(name, email, age, role);
    const user = queries.userById.get(info.lastInsertRowid);
    return res.status(201).json({
      success: true,
      message: "User created successfully",
      data: user,
    });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return next(
        new ApiError(409, "EMAIL_ALREADY_EXISTS", `A user with email ${email} already exists`)
      );
    }
    return next(err);
  }
});

// Route 6: Get all products (from DB)
app.get("/api/products", (req, res) => {
  const products = queries.allProducts.all();
  res.status(200).json({ success: true, count: products.length, data: products });
});

// Route 7: Create a product (validated, stored in DB; duplicate name -> 409)
app.post("/api/products", validate(createProductSchema), (req, res, next) => {
  const { name, price, stock = 0, category = null } = req.body;
  try {
    const info = queries.insertProduct.run(name, price, stock, category);
    const product = queries.productById.get(info.lastInsertRowid);
    return res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: product,
    });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return next(
        new ApiError(409, "PRODUCT_ALREADY_EXISTS", `A product named ${name} already exists`)
      );
    }
    return next(err);
  }
});

// 404 handler — after all routes
app.use((req, res, next) => {
  next(
    new ApiError(404, "ROUTE_NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`)
  );
});

// ---------------------------------------------------------------------------
// Central error-handling middleware — one consistent shape, no stack traces.
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof z.ZodError) {
    return res.status(400).json({
      error: {
        message: "Validation failed",
        code: "VALIDATION_ERROR",
        details: err.issues.map((issue) => ({
          field: issue.path.join(".") || "(body)",
          message: issue.message,
          code: issue.code,
        })),
      },
    });
  }

  if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
    return res.status(400).json({
      error: { message: "Malformed JSON in request body", code: "MALFORMED_JSON" },
    });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      error: { message: "Request body too large", code: "PAYLOAD_TOO_LARGE" },
    });
  }

  if (err instanceof ApiError) {
    const error = { message: err.message, code: err.code };
    if (err.details) error.details = err.details;
    return res.status(err.status).json({ error });
  }

  console.error(err);
  return res.status(500).json({
    error: { message: "Internal server error", code: "INTERNAL_ERROR" },
  });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
