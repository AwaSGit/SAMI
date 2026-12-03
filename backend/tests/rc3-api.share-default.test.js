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
  const professionals = [];
  const accessLogs = [];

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
          (where.user_id && profile.user_id === where.user_id) ||
          (where.sami_id && profile.sami_id === where.sami_id)) || null,
      findFirst: async ({ where }) =>
        profiles.find((profile) => profile.id === where.id) || null,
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
      findMany: async () => professionals,
      findUnique: async ({ where }) =>
        professionals.find((professional) => professional.user_id === where.user_id) || null,
    },
    access_grants: {
      findFirst: async () => null,
    },
    access_logs: {
      create: async ({ data }) => {
        accessLogs.push(data);
        return data;
      },
    },
    $transaction: async (operation) => operation(prisma),
  };

  return { prisma, profiles, sessions, users, professionals, accessLogs };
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
  for (const [email, share] of [
    ["patient@example.test", undefined],
    ["legacy-form@example.test", false],
  ]) {
    const body = {
      role: "patient",
      first: "Camille",
      last: "Test",
      email,
      password: "mot-de-passe-test-123",
      accept: true,
      identity: { first: "Camille", last: "Test", birth: "1992-03-14", kind: "self" },
      medical: {},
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
  assert.equal(profiles[0].blood_type, null);
  assert.equal(JSON.parse(profiles[0].medical_json).blood, "Inconnu");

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

test("active sharing allows a validated professional to read the emergency summary, not full details", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
  const { prisma, profiles, users, professionals, accessLogs, sessions } = fakePrisma();
  const professionalUser = {
    id: crypto.randomUUID(),
    first_name: "Pro",
    last_name: "Test",
    email: "pro@example.test",
    role: "professional",
    professionals: null,
    user_totp: { enabled: true },
  };
  const professional = {
    id: crypto.randomUUID(),
    user_id: professionalUser.id,
    public_id: "PRO-ABCD-234",
    verification_status: "verified",
  };
  const patientUser = {
    id: crypto.randomUUID(),
    first_name: "Patient",
    last_name: "Test",
    email: "patient@example.test",
    role: "user",
  };
  const profile = {
    id: crypto.randomUUID(),
    user_id: patientUser.id,
    sami_id: "ABCD-234",
    share_mode: "on",
    qr_version: 1,
    identity_json: JSON.stringify({
      first: "Patient",
      last: "Test",
      birth: "1990-01-01",
      language: "Français",
    }),
    medical_json: JSON.stringify({
      blood: "A+",
      bloodSource: "Document disponible",
      allergyStatus: "known",
      allergies: [{ substance: "test", reaction: "test" }],
      conditions: [{ name: "test" }],
      medications: [{ name: "test" }],
      implants: [],
      emergency: "test",
      accessibility: "",
      doctor: "",
      doctorPhone: "",
      notes: "Détail réservé",
    }),
    contacts_json: "[]",
    blood_type: "A+",
    users: patientUser,
  };
  users.push(professionalUser, patientUser);
  professionals.push(professional);
  profiles.push(profile);
  const jti = crypto.randomBytes(24).toString("base64url");
  sessions.push({
    jti,
    mfa_verified: true,
    expires_at: new Date(Date.now() + 60_000),
    revoked_at: null,
  });

  const app = express();
  app.use(express.json());
  app.use("/api", createRc3Api(prisma, (req, res, next) => {
    req.user = { id: professionalUser.id, role: "professional", jti };
    next();
  }));
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const summaryResponse = await fetch(`${base}/rescue/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: profile.sami_id, purpose: "Consultation autorisée" }),
  });
  const summary = await summaryResponse.json();
  assert.equal(summaryResponse.status, 200, JSON.stringify(summary));
  assert.equal(summary.medical.blood, "A+");
  assert.equal(summary.medical.notes, undefined);
  assert.equal(accessLogs[0].outcome, "success");
  assert.equal(accessLogs[0].access_grant_id, null);

  const detailsResponse = await fetch(`${base}/rescue/details`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      profileId: profile.id,
      purpose: "Consultation autorisée",
    }),
  });
  assert.equal(detailsResponse.status, 403);
  assert.equal((await detailsResponse.json()).error, "Autorisation nominative active requise.");

  profile.share_mode = "off";
  const disabledResponse = await fetch(`${base}/rescue/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: profile.sami_id, purpose: "Consultation autorisée" }),
  });
  assert.equal(disabledResponse.status, 403);
  assert.equal((await disabledResponse.json()).error, "Le partage de ce dossier est désactivé.");
});
