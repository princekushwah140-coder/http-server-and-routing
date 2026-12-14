const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON request bodies (useful if routes are extended later)
app.use(express.json());

// Sample in-memory data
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

// Route 1: Home route — lists the available endpoints
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to the HTTP Server and Routing API",
    endpoints: {
      home: "GET /",
      health: "GET /api/health",
      users: "GET /api/users",
      userById: "GET /api/users/:id",
      products: "GET /api/products",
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
app.get("/api/users/:id", (req, res) => {
  const id = Number(req.params.id);
  const user = users.find((u) => u.id === id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: `User with id ${req.params.id} not found`,
    });
  }

  return res.status(200).json({
    success: true,
    data: user,
  });
});

// Route 5: Get all products
app.get("/api/products", (req, res) => {
  res.status(200).json({
    success: true,
    count: products.length,
    data: products,
  });
});

// 404 handler — runs when no route above matches.
// This must stay AFTER all other routes.
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
