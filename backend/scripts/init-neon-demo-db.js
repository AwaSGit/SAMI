"use strict";

const fs = require("node:fs");
const path = require("node:path");

const CONFIRMATION = "--confirm-empty-sami-demo";
const BASE_DIR = path.resolve(__dirname, "..");
const SCHEMA_FILES = [
  path.join(BASE_DIR, "database.sql"),
  path.join(BASE_DIR, "migrations", "20261202_rc3_additive.sql"),
  path.join(BASE_DIR, "migrations", "20261202_rc31_share_default.sql"),
  path.join(BASE_DIR, "migrations", "20261202_rc32_contact_messages.sql"),
];

function normalizeSql(sql) {
  return sql.split(/\r?\n/)
    .filter((line) =>
      !/^\\(?:restrict|unrestrict)\b/.test(line) &&
      !/^SET transaction_timeout\s*=/i.test(line) &&
      !/^\s*(?:BEGIN|COMMIT);\s*$/i.test(line))
    .join("\n");
}

async function initializeNeonDemoDatabase({
  client,
  databaseUrl,
  confirmation,
  schemaFiles,
}) {
  if (confirmation !== CONFIRMATION) {
    throw new Error(`Relancez avec ${CONFIRMATION} après avoir vérifié la base cible.`);
  }
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("NEON_DEMO_DATABASE_URL est invalide.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname.endsWith(".neon.tech")) {
    throw new Error("La base cible doit être hébergée sur Neon.");
  }
  if (!Array.isArray(schemaFiles) || schemaFiles.length !== SCHEMA_FILES.length) {
    throw new Error("Les fichiers de schéma attendus sont incomplets.");
  }

  await client.connect();
  try {
    const result = await client.query(`
      SELECT COUNT(*)::int AS relation_count
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
    `);
    if (Number(result.rows[0]?.relation_count) !== 0) {
      throw new Error("Le schéma public de la base Neon n’est pas vide; aucune modification appliquée.");
    }

    await client.query("BEGIN");
    try {
      for (const sql of schemaFiles) {
        await client.query(normalizeSql(sql));
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
}

async function main() {
  require("dotenv").config({ path: path.join(BASE_DIR, ".env") });
  const databaseUrl = process.env.NEON_DEMO_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Ajoutez NEON_DEMO_DATABASE_URL dans backend/.env sans remplacer DATABASE_URL.");
  }

  const { Client } = require("pg");
  const schemaFiles = SCHEMA_FILES.map((file) => fs.readFileSync(file, "utf8"));
  const client = new Client({ connectionString: databaseUrl });
  await initializeNeonDemoDatabase({
    client,
    databaseUrl,
    confirmation: process.argv[2],
    schemaFiles,
  });
  console.log("Schéma SAMI initialisé sur la base Neon vide.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { initializeNeonDemoDatabase, normalizeSql };
