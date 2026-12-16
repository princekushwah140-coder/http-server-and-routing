const express = require("express");
const { z } = require("zod");

const app = express();
const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------------------------
// Error helpers
// Every error response in this API uses one consistent shape:
//   { "error": { "message": "...", "code": "...", "details": [...] } }
// "details" is only present when there is extra structured info (validation).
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
// Validation schemas (zod)
// .strict() rejects unknown / extra fields instead of silently ignoring them.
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

// Validation middleware factory: validates req.body against a zod schema.
// On success, req.body is replaced with the parsed (cleaned) data.
// On failure, the ZodError is passed to the central error handler.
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

// Parse JSON request bodies. Malformed JSON throws here and is converted
// into a clean 400 response by the central error handler below.
app.use(express.json());

// Sample in-memory data (from Task 01)
const users = [
  { id: 1, name: "Prince Kushwaha", role: "Backend Developer Intern" },
  { id: 2, name: "Aarav Sharma", role: "Frontend Developer" },
  { id: 3, name: "Priya Singh", role: "Data Analyst" },
];

const products = [
  { id: 1, name: "Mechanical Keyboard", price: 2499, category: "Accessories" },
  { id: 2, name: "Wireless Mouse", price: 999, category: "Accessories" },
  { id: 3, name: "USB-C Hub", price: 1799, category: "Accessories" },
];

let nextUserId = users.length + 1;
let nextProductId = products.length + 1;

// Route 1: Home route — lists the available endpoints
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to the Validation and Error Handling API",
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

// Route 2: Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "OK",
    message: "Server is running",
    timestamp: new Date().toISOString(),
  });
});

// Route 3: Get all users
app.get("/api/users", (req, res) => {
  res.status(200).json({
    success: true,
    count: users.length,
    data: users,
  });
});

// Route 4: Get a single user by ID (dynamic route)
app.get("/api/users/:id", (req, res, next) => {
  const id = Number(req.params.id);
  const user = users.find((u) => u.id === id);

  if (!user) {
    return next(
      new ApiError(404, "USER_NOT_FOUND", `User with id ${req.params.id} not found`)
    );
  }

  return res.status(200).json({
    success: true,
    data: user,
  });
});

// Route 5: Create a user (validated)
app.post("/api/users", validate(createUserSchema), (req, res) => {
  const user = { id: nextUserId++, ...req.body };
  users.push(user);

  res.status(201).json({
    success: true,
    message: "User created successfully",
    data: user,
  });
});

// Route 6: Get all products
app.get("/api/products", (req, res) => {
  res.status(200).json({
    success: true,
    count: products.length,
    data: products,
  });
});

// Route 7: Create a product (validated)
app.post("/api/products", validate(createProductSchema), (req, res) => {
  const product = { id: nextProductId++, stock: 0, ...req.body };
  products.push(product);

  res.status(201).json({
    success: true,
    message: "Product created successfully",
    data: product,
  });
});

// 404 handler — runs when no route above matches.
// This must stay AFTER all other routes.
app.use((req, res, next) => {
  next(
    new ApiError(404, "ROUTE_NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`)
  );
});

// ---------------------------------------------------------------------------
// Central error-handling middleware
// Catches every error passed to next(err) or thrown in a route, and replies
// with the same consistent shape. Internal details / stack traces are never
// sent to the client.
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // 1. Validation errors from zod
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

  // 2. Malformed JSON body (thrown by express.json() / body-parser)
  if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
    return res.status(400).json({
      error: {
        message: "Malformed JSON in request body",
        code: "MALFORMED_JSON",
      },
    });
  }

  // 3. Request body too large
  if (err.type === "entity.too.large") {
    return res.status(413).json({
      error: {
        message: "Request body too large",
        code: "PAYLOAD_TOO_LARGE",
      },
    });
  }

  // 4. Errors we created on purpose (404s etc.)
  if (err instanceof ApiError) {
    const error = { message: err.message, code: err.code };
    if (err.details) error.details = err.details;
    return res.status(err.status).json({ error });
  }

  // 5. Anything unexpected: log it on the server, hide it from the client
  console.error(err);
  return res.status(500).json({
    error: {
      message: "Internal server error",
      code: "INTERNAL_ERROR",
    },
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
