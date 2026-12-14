# HTTP Server and Routing

UpStartInterns Backend Development (Node.js) — **Task 01**

A small Node.js server built with **Express** that exposes several routes returning JSON, plus a 404 handler for unknown routes.

## Routes

| Method | Route             | Description                          |
| ------ | ----------------- | ------------------------------------ |
| GET    | `/`               | Welcome message and endpoint list    |
| GET    | `/api/health`     | Server health check                  |
| GET    | `/api/users`      | List of users                        |
| GET    | `/api/users/:id`  | Single user by ID (e.g. `/api/users/1`) |
| GET    | `/api/products`   | List of products                     |
| *      | any other route   | Returns `404` with a JSON error      |

## How to run

### Prerequisites

- Node.js (v18 or later) — check with `node --version`
- npm

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/princekushwah140-coder/http-server-and-routing.git
cd http-server-and-routing

# 2. Install dependencies
npm install

# 3. Start the server
npm start
```

The server runs at **http://localhost:3000**

### Try it

Open these URLs in your browser, or use curl:

```bash
curl http://localhost:3000/
curl http://localhost:3000/api/health
curl http://localhost:3000/api/users
curl http://localhost:3000/api/users/1
curl http://localhost:3000/api/products
curl http://localhost:3000/unknown-route   # returns 404 JSON
```

## Example response

`GET /api/users`

```json
{
  "success": true,
  "count": 3,
  "data": [
    { "id": 1, "name": "Prince Kushwaha", "role": "Backend Developer Intern" },
    { "id": 2, "name": "Aarav Sharma", "role": "Frontend Developer" },
    { "id": 3, "name": "Priya Singh", "role": "Data Analyst" }
  ]
}
```

## Tech stack

- Node.js
- Express

## Author

Prince Kushwaha
