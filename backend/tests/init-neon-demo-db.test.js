"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  initializeNeonDemoDatabase,
  normalizeSql,
} = require("../scripts/init-neon-demo-db");

const databaseUrl =
  "postgresql://demo:secret@ep-example.eu-central-1.aws.neon.tech/neondb?sslmode=require";
const schemaFiles = [
  "\\restrict token\nSET transaction_timeout = 0;\nCREATE TABLE public.users (id uuid);\n\\unrestrict token",
  "BEGIN;\nALTER TABLE public.users ADD COLUMN name text;\nCOMMIT;",
  "BEGIN;\nALTER TABLE public.users ALTER COLUMN name SET DEFAULT '';\nCOMMIT;",
  "BEGIN;\nCREATE TABLE public.contact_messages (id uuid);\nCOMMIT;",
];

function fakeClient(relationCount = 0, failOnSchema = false) {
  const queries = [];
  let connected = false;
  let closed = false;
  return {
    queries,
    get connected() { return connected; },
    get closed() { return closed; },
    connect: async () => { connected = true; },
    query: async (sql) => {
      queries.push(sql);
      if (sql.includes("FROM pg_catalog.pg_class")) {
        return { rows: [{ relation_count: relationCount }] };
      }
      if (failOnSchema && sql.includes("CREATE TABLE public.contact_messages")) {
        throw new Error("synthetic schema failure");
      }
      return { rows: [] };
    },
    end: async () => { closed = true; },
  };
}

test("Neon demo schema initialization requires explicit confirmation and a Neon URL", async () => {
  const client = fakeClient();
  const args = { client, schemaFiles };

  await assert.rejects(
    initializeNeonDemoDatabase({ ...args, databaseUrl, confirmation: "" }),
    /Relancez avec/,
  );
  await assert.rejects(
    initializeNeonDemoDatabase({
      ...args,
      databaseUrl: "postgresql://local/sami",
      confirmation: "--confirm-empty-sami-demo",
    }),
    /hébergée sur Neon/,
  );
  assert.equal(client.connected, false);
});

test("Neon demo schema initialization refuses non-empty databases", async () => {
  const client = fakeClient(1);
  await assert.rejects(
    initializeNeonDemoDatabase({
      client,
      databaseUrl,
      confirmation: "--confirm-empty-sami-demo",
      schemaFiles,
    }),
    /n’est pas vide/,
  );
  assert.equal(client.queries.some((sql) => sql === "BEGIN"), false);
  assert.equal(client.closed, true);
});

test("Neon demo schema is applied transactionally with dump-only commands removed", async () => {
  const client = fakeClient();
  await initializeNeonDemoDatabase({
    client,
    databaseUrl,
    confirmation: "--confirm-empty-sami-demo",
    schemaFiles,
  });

  assert.equal(client.queries[1], "BEGIN");
  assert.equal(client.queries.at(-1), "COMMIT");
  const appliedSql = client.queries.slice(2, -1);
  assert.equal(appliedSql.length, schemaFiles.length);
  assert.equal(appliedSql[0].includes("\\restrict"), false);
  assert.equal(appliedSql[0].includes("transaction_timeout"), false);
  assert.equal(appliedSql.some((sql) => /^\s*(?:BEGIN|COMMIT);/im.test(sql)), false);
  assert.equal(client.closed, true);
});

test("Neon demo schema rolls back when any schema file fails", async () => {
  const client = fakeClient(0, true);
  await assert.rejects(
    initializeNeonDemoDatabase({
      client,
      databaseUrl,
      confirmation: "--confirm-empty-sami-demo",
      schemaFiles,
    }),
    /synthetic schema failure/,
  );
  assert.equal(client.queries.at(-1), "ROLLBACK");
  assert.equal(client.closed, true);
});

test("SQL normalization only removes psql and dump-specific commands", () => {
  const sql = normalizeSql(
    "\\restrict token\nSET transaction_timeout = 0;\nCREATE TABLE public.demo (id uuid);\n\\unrestrict token",
  );
  assert.equal(sql.includes("CREATE TABLE public.demo"), true);
  assert.equal(sql.includes("\\restrict"), false);
  assert.equal(sql.includes("transaction_timeout"), false);
});
