"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const { test } = require("node:test");
const createRc3Api = require("../src/rc3-api");

test("contact messages are stored and only admins can review or close them", async (t) => {
  const member = {
    id: crypto.randomUUID(),
    email: "member@example.test",
    role: "user",
    user_totp: null,
  };
  const admin = {
    id: crypto.randomUUID(),
    email: "admin@example.test",
    role: "admin",
    user_totp: { enabled: true },
  };
  const accounts = new Map([[member.id, member], [admin.id, admin]]);
  const adminJti = crypto.randomUUID();
  const messages = [];
  const prisma = {
    users: {
      findUnique: async ({ where }) => accounts.get(where.id) || null,
    },
    auth_sessions: {
      findUnique: async ({ where }) =>
        where.jti === adminJti
          ? { mfa_verified: true, revoked_at: null, expires_at: new Date(Date.now() + 60_000) }
          : null,
    },
    contact_messages: {
      create: async ({ data }) => {
        const row = {
          id: crypto.randomUUID(),
          ...data,
          status: "open",
          created_at: new Date(),
          updated_at: new Date(),
          users: accounts.get(data.user_id),
        };
        messages.push(row);
        return row;
      },
      findMany: async () => messages.slice().reverse(),
      findUnique: async ({ where }) => messages.find((row) => row.id === where.id) || null,
      update: async ({ where, data }) => {
        const row = messages.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
  };
  const authMiddleware = (req, res, next) => {
    const account = accounts.get(req.get("x-test-user"));
    if (!account) return res.status(401).json({ error: "Non autorisé." });
    req.user = { id: account.id, jti: account.role === "admin" ? adminJti : undefined };
    return next();
  };
  const app = express();
  app.use(express.json());
  app.use("/api", createRc3Api(prisma, authMiddleware, {
    resendApiKey: "",
    resendFromEmail: "",
    fetchImpl: async () => assert.fail("Resend ne doit pas être appelé sans configuration."),
  }));
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const emptyResponse = await fetch(`${base}/contact-admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-user": member.id },
    body: JSON.stringify({ message: "   " }),
  });
  assert.equal(emptyResponse.status, 400);

  const longResponse = await fetch(`${base}/contact-admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-user": member.id },
    body: JSON.stringify({ message: "a".repeat(2001) }),
  });
  assert.equal(longResponse.status, 400);

  const submitResponse = await fetch(`${base}/contact-admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-user": member.id },
    body: JSON.stringify({ message: "Demande de support" }),
  });
  assert.equal(submitResponse.status, 201);
  const submitBody = await submitResponse.json();
  assert.equal(submitBody.ok, true);
  assert.equal(submitBody.emailReceipt, "not_configured");

  const forbiddenResponse = await fetch(`${base}/admin/messages`, {
    headers: { "x-test-user": member.id },
  });
  assert.equal(forbiddenResponse.status, 403);

  const listResponse = await fetch(`${base}/admin/messages`, {
    headers: { "x-test-user": admin.id },
  });
  assert.equal(listResponse.status, 200);
  const [message] = await listResponse.json();
  assert.equal(message.email, member.email);
  assert.equal(message.message, "Demande de support");
  assert.equal(message.status, "open");

  const closeResponse = await fetch(`${base}/admin/messages/${message.id}`, {
    method: "PATCH",
    headers: { "x-test-user": admin.id },
  });
  assert.equal(closeResponse.status, 200);
  assert.equal(messages[0].status, "closed");
});

test("contact receipt sends a generic Resend email and reports provider failure", async (t) => {
  const member = {
    id: crypto.randomUUID(),
    email: "member@example.test",
    role: "user",
    professionals: null,
    user_totp: null,
  };
  const messages = [];
  const prisma = {
    users: {
      findUnique: async ({ where }) => where.id === member.id ? member : null,
    },
    contact_messages: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        messages.push(row);
        return row;
      },
    },
  };
  const authMiddleware = (req, res, next) => {
    req.user = { id: member.id };
    return next();
  };
  let providerStatus = 200;
  let sentEmail;
  const fetchImpl = async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer test-api-key");
    sentEmail = JSON.parse(options.body);
    return { ok: providerStatus === 200, status: providerStatus };
  };
  const app = express();
  app.use(express.json());
  app.use("/api", createRc3Api(prisma, authMiddleware, {
    resendApiKey: "test-api-key",
    resendFromEmail: "SAMI <noreply@example.test>",
    fetchImpl,
  }));
  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/contact-admin`;
  const submit = () => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Demande confidentielle de test" }),
  });

  const sentResponse = await submit();
  assert.equal(sentResponse.status, 201);
  assert.equal((await sentResponse.json()).emailReceipt, "sent");
  assert.deepEqual(sentEmail.to, [member.email]);
  assert.equal(sentEmail.text.includes("Demande confidentielle de test"), false);

  providerStatus = 503;
  const failedResponse = await submit();
  assert.equal(failedResponse.status, 201);
  assert.equal((await failedResponse.json()).emailReceipt, "failed");
  assert.equal(messages.length, 2);
});
