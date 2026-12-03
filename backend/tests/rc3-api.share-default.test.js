"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const { test } = require("node:test");
const jwt = require("jsonwebtoken");
const createRc3Api = require("../src/rc3-api");

function fakePrisma() {
  const users = [];
  const profiles = [];
  const qrCodes = [];
  const sessions = [];
  const contacts = [];

  const prisma = {
    users: {
      findUnique: async ({ where }) =>
        users.find((user) => user.id === where.id || user.email === where.email) || null,
      create: async ({ data }) => {
        const user = {
          id: crypto.randomUUID(),
          ...data,
          professionals: null,
          user_totp: null,
        };
        users.push(user);
        return user;
      },
    },
    medical_profiles: {
      create: async ({ data }) => {
        // Match PostgreSQL varchar(5), so an unknown blood group cannot silently pass in mocks.
        if (typeof data.blood_type === "string" && data.blood_type.length > 5) {
          throw Object.assign(new Error("blood_type exceeds varchar(5)"), { code: "P2000" });
        }
        const profile = {
          id: crypto.randomUUID(),
          ...data,
          users: users.find((user) => user.id === data.user_id),
          qr_codes: [],
        };
        profiles.push(profile);
        return profile;
      },
      findUnique: async ({ where }) =>
        profiles.find((profile) =>
          (where.id && profile.id === where.id) ||
          (where.user_id && profile.user_id === where.user_id)) || null,
    },
    qr_codes: {
      findUnique: async ({ where }) =>
        qrCodes.find((qr) => qr.token_hash === where.token_hash) || null,
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        qrCodes.push(data);
        return data;
      },
    },
    emergency_contacts: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async ({ data }) => {
        contacts.push(...data);
        return { count: data.length };
      },
      findMany: async () => contacts,
    },
    auth_sessions: {
      create: async ({ data }) => {
        const session = { id: crypto.randomUUID(), ...data, mfa_verified: false };
        sessions.push(session);
        return session;
      },
      findUnique: async ({ where }) =>
        sessions.find((session) => session.jti === where.jti) || null,
    },
    professionals: {
      findMany: async () => [],
    },
    $transaction: async (operation) => operation(prisma),
  };

  return { prisma, profiles, sessions, users };
}

test("new patient profiles enable summary sharing without opt-in", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
  const { prisma, profiles, users } = fakePrisma();
  const app = express();
  app.use(express.json());
  app.use("/api", createRc3Api(prisma));
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  await new Promise((resolve) => server.once("listening", resolve));

  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/api/auth/register`;
  for (const [email, share, blood] of [
    ["patient@example.test", undefined, undefined],
    ["legacy-form@example.test", false, "Inconnu"],
  ]) {
    const body = {
      role: "patient",
      first: "Camille",
      last: "Test",
      email,
      password: "mot-de-passe-test-123",
      accept: true,
      identity: { first: "Camille", last: "Test", birth: "1992-03-14", kind: "self" },
      medical: blood === undefined ? {} : { blood },
      contacts: [],
    };
    if (share !== undefined) body.share = share;

    const response = await fetch(base, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    assert.equal(response.status, 201);
    assert.equal((await response.json()).role, "patient");
  }

  assert.equal(profiles.length, 2);
  assert.deepEqual(profiles.map((profile) => profile.share_mode), ["on", "on"]);
  assert.deepEqual(profiles.map((profile) => profile.blood_type), [null, null]);
  assert.deepEqual(profiles.map((profile) => JSON.parse(profile.medical_json).blood), ["Inconnu", "Inconnu"]);

  const emptyPatient = {
    id: crypto.randomUUID(),
    first_name: "Alex",
    last_name: "Test",
    email: "empty-patient@example.test",
    role: "user",
    professionals: null,
    user_totp: null,
  };
  users.push(emptyPatient);
  const token = jwt.sign(
    { id: emptyPatient.id, role: emptyPatient.role },
    process.env.JWT_SECRET,
  );
  const profileResponse = await fetch(
    `http://127.0.0.1:${address.port}/api/profiles`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        identity: { first: "Alex", last: "Test", birth: "1992-03-14", kind: "self" },
      }),
    },
  );

  assert.equal(profileResponse.status, 201);
  assert.equal((await profileResponse.json()).shareMode, "on");
  assert.equal(profiles[2].share_mode, "on");
  assert.equal(profiles[2].blood_type, null);
  assert.equal((JSON.parse(profiles[2].medical_json)).blood, "Inconnu");

  const known = await fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      role: "patient", first: "Camille", last: "Test", email: "known-blood@example.test",
      password: "mot-de-passe-test-123", accept: true,
      identity: { first: "Camille", last: "Test", birth: "1992-03-14", kind: "self" },
      medical: { blood: "AB+" }, contacts: [],
    }),
  });
  assert.equal(known.status, 201);
  assert.equal(profiles[3].blood_type, "AB+");
  assert.equal(JSON.parse(profiles[3].medical_json).blood, "AB+");
});

test("admin queue loads for an administrator", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
  const { prisma, sessions, users } = fakePrisma();
  const admin = {
    id: crypto.randomUUID(),
    first_name: "Admin",
    last_name: "Test",
    email: "admin@example.test",
    role: "admin",
    professionals: null,
    user_totp: { enabled: true },
  };
  users.push(admin);
  const jti = crypto.randomBytes(24).toString("base64url");
  sessions.push({
    jti,
    mfa_verified: true,
    expires_at: new Date(Date.now() + 60_000),
    revoked_at: null,
  });

  const app = express();
  app.use(express.json());
  const authMiddleware = (req, res, next) => {
    try {
      req.user = jwt.verify(
        req.get("authorization").slice("Bearer ".length),
        process.env.JWT_SECRET,
      );
      return next();
    } catch {
      return res.status(401).json({ error: "Token invalide." });
    }
  };
  app.use("/api", createRc3Api(prisma, authMiddleware));
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  await new Promise((resolve) => server.once("listening", resolve));

  const token = jwt.sign(
    { id: admin.id, role: admin.role, jti },
    process.env.JWT_SECRET,
  );
  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/admin/professionals`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});
