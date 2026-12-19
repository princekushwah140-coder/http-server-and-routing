// Test suite: proves the auth + ownership rules hold.
// Each run uses a fresh temp DB file; migrations auto-run via createApp().
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const request = require("supertest");
const { createDb } = require("../src/db");
const { createApp } = require("../src/app");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-api-test-"));
const db = createDb(path.join(tmpDir, "test.db"));
const app = createApp(db);

after(() => {
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const alice = { name: "Alice", email: "alice@example.com", password: "alice-password-1" };
const bob = { name: "Bob", email: "bob@example.com", password: "bob-password-123" };
let aliceToken;
let bobToken;
let aliceNoteId;

test("health check works", async () => {
  const res = await request(app).get("/api/health").expect(200);
  assert.equal(res.body.status, "OK");
});

test("register creates a user and returns a token, never the password", async () => {
  const res = await request(app).post("/api/auth/register").send(alice).expect(201);
  assert.equal(res.body.data.user.email, alice.email);
  assert.ok(res.body.data.token);
  assert.equal(res.body.data.user.password, undefined);
  assert.equal(res.body.data.user.password_hash, undefined);
  aliceToken = res.body.data.token;
  // Password is stored hashed, not plaintext.
  const row = db.prepare("SELECT password_hash FROM users WHERE email = ?").get(alice.email);
  assert.notEqual(row.password_hash, alice.password);
  assert.match(row.password_hash, /^\$2[aby]\$/);
});

test("register with duplicate email -> 409", async () => {
  const res = await request(app).post("/api/auth/register").send(alice).expect(409);
  assert.equal(res.body.error.code, "EMAIL_ALREADY_EXISTS");
});

test("register with invalid body -> 400 validation error", async () => {
  const res = await request(app)
    .post("/api/auth/register")
    .send({ name: "Al", email: "not-an-email", password: "short" })
    .expect(400);
  assert.equal(res.body.error.code, "VALIDATION_ERROR");
  assert.ok(res.body.error.details.length >= 2);
});

test("login with correct password returns a token", async () => {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ email: alice.email, password: alice.password })
    .expect(200);
  assert.ok(res.body.data.token);
  aliceToken = res.body.data.token;
});

test("login with wrong password -> 401", async () => {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ email: alice.email, password: "wrong-password" })
    .expect(401);
  assert.equal(res.body.error.code, "INVALID_CREDENTIALS");
});

test("login with unknown email -> same 401 (no user enumeration)", async () => {
  await request(app)
    .post("/api/auth/login")
    .send({ email: "nobody@example.com", password: "whatever-123" })
    .expect(401);
});

test("protected route without token -> 401", async () => {
  const res = await request(app).get("/api/notes").expect(401);
  assert.equal(res.body.error.code, "UNAUTHORIZED");
});

test("protected route with invalid token -> 401", async () => {
  await request(app).get("/api/notes").set("Authorization", "Bearer not-a-real-token").expect(401);
});

test("own CRUD works: create, list, read, update", async () => {
  const created = await request(app)
    .post("/api/notes")
    .set("Authorization", `Bearer ${aliceToken}`)
    .send({ title: "Alice note", body: "private" })
    .expect(201);
  aliceNoteId = created.body.data.id;

  const list = await request(app)
    .get("/api/notes")
    .set("Authorization", `Bearer ${aliceToken}`)
    .expect(200);
  assert.equal(list.body.count, 1);
  assert.equal(list.body.data[0].id, aliceNoteId);

  const read = await request(app)
    .get(`/api/notes/${aliceNoteId}`)
    .set("Authorization", `Bearer ${aliceToken}`)
    .expect(200);
  assert.equal(read.body.data.title, "Alice note");

  const updated = await request(app)
    .put(`/api/notes/${aliceNoteId}`)
    .set("Authorization", `Bearer ${aliceToken}`)
    .send({ title: "Alice note v2" })
    .expect(200);
  assert.equal(updated.body.data.title, "Alice note v2");
  assert.equal(updated.body.data.body, "private");
});

test("cross-user access is rejected: Bob cannot read/update/delete Alice's note", async () => {
  const reg = await request(app).post("/api/auth/register").send(bob).expect(201);
  bobToken = reg.body.data.token;

  await request(app).get(`/api/notes/${aliceNoteId}`).set("Authorization", `Bearer ${bobToken}`).expect(404);
  await request(app)
    .put(`/api/notes/${aliceNoteId}`)
    .set("Authorization", `Bearer ${bobToken}`)
    .send({ title: "hacked" })
    .expect(404);
  await request(app).delete(`/api/notes/${aliceNoteId}`).set("Authorization", `Bearer ${bobToken}`).expect(404);

  // Bob's list does not contain Alice's note, and the note is unchanged.
  const bobList = await request(app).get("/api/notes").set("Authorization", `Bearer ${bobToken}`).expect(200);
  assert.equal(bobList.body.count, 0);
  const stillThere = await request(app)
    .get(`/api/notes/${aliceNoteId}`)
    .set("Authorization", `Bearer ${aliceToken}`)
    .expect(200);
  assert.equal(stillThere.body.data.title, "Alice note v2");
});

test("owner can delete own note; afterwards it is 404", async () => {
  await request(app).delete(`/api/notes/${aliceNoteId}`).set("Authorization", `Bearer ${aliceToken}`).expect(200);
  await request(app).get(`/api/notes/${aliceNoteId}`).set("Authorization", `Bearer ${aliceToken}`).expect(404);
});

test("GET /api/auth/me returns the token's user", async () => {
  const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${bobToken}`).expect(200);
  assert.equal(res.body.data.email, bob.email);
});

test("unknown route -> structured 404", async () => {
  const res = await request(app).get("/api/nope").expect(404);
  assert.equal(res.body.error.code, "ROUTE_NOT_FOUND");
});
