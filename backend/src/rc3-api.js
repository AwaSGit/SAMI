"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const express = require("express");
const authenticateToken = require("./middlewares/auth.middleware");
const totp = require("./totp");
const QRCode = require(path.resolve(__dirname, "../vendor/QRCode"));
const QRError = require(path.resolve(__dirname, "../vendor/QRCode/QRErrorCorrectLevel"));

const SESSION_SECONDS = 8 * 60 * 60;
const FILE_LIMIT = 1875000;
const PHOTO_LIMIT = 300000;
const shortAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const digitAlphabet = "23456789";
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const requireUuid = (value) => {
  if (typeof value !== "string" || !uuidPattern.test(value)) fail(400, "Identifiant invalide.");
  return value;
};
const text = (value, limit = 200) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";
const json = (value, fallback) => value == null ? fallback : JSON.parse(value);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const namePattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function sendContactReceipt(to, { apiKey, from, fetchImpl }) {
  if (!apiKey || !from) return "not_configured";
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Nous avons bien reçu votre message à SAMI",
      text: "Bonjour,\n\nNous confirmons la réception de votre message à l’administration SAMI. Il a été enregistré et transmis à l’équipe.\n\nMerci,\nL’équipe SAMI",
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    console.error(`Échec Resend (HTTP ${response.status}).`);
    return "failed";
  }
  return "sent";
}

function randomCode() {
  const pick = (alphabet) => alphabet[crypto.randomInt(alphabet.length)];
  return `${Array.from({ length: 4 }, () => pick(shortAlphabet)).join("")}-${Array.from({ length: 3 }, () => pick(digitAlphabet)).join("")}`;
}

function tokenFor(kind, id, version) {
  if (!process.env.JWT_SECRET) throw Error("JWT_SECRET doit être configuré.");
  return crypto.createHmac("sha256", process.env.JWT_SECRET)
    .update(`${kind}:${id}:${version}`)
    .digest("base64url");
}

function mapStatus(status) {
  return status === "verified" ? "active" : status;
}

function parseList(value, key) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    return [{ [key]: value }];
  }
  return [];
}

function validateIdentity(value, account) {
  const identity = {
    first: text(value?.first, 80) || account.first_name,
    last: text(value?.last, 80) || account.last_name,
    birth: text(value?.birth, 10),
    useName: text(value?.useName, 80),
    birthSex: text(value?.birthSex, 40),
    gender: text(value?.gender, 60),
    address: text(value?.address, 200),
    postal: text(value?.postal, 20),
    city: text(value?.city, 100),
    country: text(value?.country, 100),
    phone: text(value?.phone, 35),
    language: text(value?.language, 80),
    otherLanguages: text(value?.otherLanguages, 200),
    kind: value?.kind === "represented" ? "represented" : "self",
    relationship: text(value?.relationship, 80),
  };
  if (!identity.first || !identity.last) fail(400, "Prénom et nom requis.");
  if (!identity.birth || !/^\d{4}-\d{2}-\d{2}$/.test(identity.birth) ||
      Number.isNaN(Date.parse(`${identity.birth}T00:00:00Z`)) ||
      new Date(`${identity.birth}T00:00:00Z`).toISOString().slice(0, 10) !== identity.birth ||
      identity.birth > new Date().toISOString().slice(0, 10)) {
    fail(400, "Date de naissance invalide.");
  }
  if (identity.kind === "represented") {
    fail(400, "La création de profils représentés n’est pas encore prise en charge.");
  }
  return identity;
}

function validateMedical(value) {
  const allowedBlood = ["Inconnu", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
  const medical = {
    blood: text(value?.blood, 10),
    bloodSource: text(value?.bloodSource, 80),
    height: text(value?.height, 15),
    weight: text(value?.weight, 15),
    weightDate: text(value?.weightDate, 10),
    pregnancy: text(value?.pregnancy, 40),
    emergency: text(value?.emergency, 2000),
    accessibility: text(value?.accessibility, 1000),
    doctor: text(value?.doctor, 200),
    doctorPhone: text(value?.doctorPhone, 35),
    notes: text(value?.notes, 2000),
    allergyStatus: ["known", "none", "unknown"].includes(value?.allergyStatus)
      ? value.allergyStatus : "unknown",
  };
  medical.blood = allowedBlood.includes(medical.blood) ? medical.blood : "Inconnu";
  const entries = (items, keys, max = 30) => Array.isArray(items)
    ? items.slice(0, max).map((item) => Object.fromEntries(
      keys.map(([key, limit]) => [key, text(item?.[key], limit)]),
    )).filter((item) => Object.values(item).some(Boolean))
    : [];
  medical.allergies = entries(value?.allergies, [
    ["substance", 160], ["category", 80], ["reaction", 300], ["severity", 40], ["details", 300],
  ]).filter((item) => item.substance);
  medical.conditions = entries(value?.conditions, [["name", 180], ["details", 500]]);
  medical.history = entries(value?.history, [["name", 180], ["details", 500]]);
  medical.medications = entries(value?.medications, [["name", 180], ["details", 500]]);
  medical.surgeries = entries(value?.surgeries, [["name", 180], ["details", 500]]);
  medical.implants = entries(value?.implants, [["name", 180], ["details", 500]]);
  medical.vaccinations = entries(value?.vaccinations, [["name", 180], ["details", 500]]);
  if (medical.allergies.length) medical.allergyStatus = "known";
  return medical;
}

function validateProfessional(value) {
  const professional = {
    profession: text(value?.profession, 100),
    specialty: text(value?.specialty, 100),
    establishment: text(value?.establishment, 160),
    rpps: text(value?.rpps, 40),
    workEmail: text(value?.workEmail, 254).toLowerCase(),
    country: text(value?.country, 100) || "France",
  };
  if (!professional.profession || !professional.establishment ||
      !emailPattern.test(professional.workEmail)) {
    fail(400, "Profession, établissement et email professionnel requis.");
  }
  return professional;
}

function userView(account, professional, session, totpEnabled) {
  const role = account.role === "user" ? "patient" : account.role;
  return {
    id: account.id,
    first: account.first_name,
    last: account.last_name,
    email: account.email,
    role,
    status: professional ? mapStatus(professional.verification_status) : "active",
    professional: professional ? json(professional.professional_json, {
      profession: professional.professional_number || "",
      establishment: professional.organization || "",
      rpps: professional.professional_number || "",
      country: "France",
    }) : undefined,
    mfaRequired: ["professional", "admin"].includes(role) &&
      (!totpEnabled || !session?.mfa_verified),
    adminScope: role === "admin" ? "super" : undefined,
  };
}

function profileView(profile, contacts) {
  const account = profile.users;
  const identity = json(profile.identity_json, {
    first: account.first_name,
    last: account.last_name,
    birth: profile.birth_date?.toISOString().slice(0, 10) || "",
    kind: "self",
  });
  const medical = json(profile.medical_json, {
    blood: profile.blood_type || "Inconnu",
    allergyStatus: profile.allergies ? "known" : "unknown",
    allergies: parseList(profile.allergies, "substance"),
    medications: parseList(profile.medications, "name"),
    conditions: parseList(profile.medical_conditions, "name"),
    notes: profile.medical_notes || "",
  });
  const activeTemporary = profile.share_mode === "temporary" &&
    profile.share_until && profile.share_until > new Date();
  return {
    id: profile.id,
    samiId: profile.sami_id || "",
    identity,
    medical,
    contacts,
    shareMode: profile.share_mode === "on" || activeTemporary ? profile.share_mode : "off",
    shareUntil: profile.share_until,
    updatedAt: profile.updated_at,
  };
}

function normalizeCode(raw) {
  let code = text(raw, 500);
  try {
    const parsed = new URL(code);
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    code = hashParams.get("scan") || hashParams.get("code") || code;
  } catch {}
  code = code.trim();
  if (namePattern.test(code)) return code;
  const shortId = code.toUpperCase().replace(/[\s-]/g, "").match(/^([A-Z]{4})([2-9]{3})$/);
  return shortId ? `${shortId[1]}-${shortId[2]}` : code;
}

function validateFile(value, photo) {
  if (!value || typeof value !== "object") fail(400, "Fichier requis.");
  const filename = text(value.filename, 120).replace(/[\\/\r\n"]/g, "_") || "document";
  const mime = text(value.mime, 80);
  const content = typeof value.content === "string" ? value.content : "";
  const accepted = photo
    ? ["image/jpeg", "image/png"]
    : ["application/pdf", "image/jpeg", "image/png"];
  const limit = photo ? PHOTO_LIMIT : FILE_LIMIT;
  if (content.length > Math.ceil(limit / 3) * 4) {
    fail(413, `Fichier trop volumineux. Limite : ${photo ? "300 Ko" : "1,875 Mo"}.`);
  }
  if (!accepted.includes(mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
    fail(415, "Format de fichier non accepté.");
  }
  const bytes = Buffer.from(content, "base64");
  if (bytes.length > limit) fail(413, `Fichier trop volumineux. Limite : ${photo ? "300 Ko" : "1,875 Mo"}.`);
  const validSignature = mime === "application/pdf"
    ? bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
    : mime === "image/png"
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes[0] === 255 && bytes[1] === 216;
  if (!validSignature) fail(400, "Signature du fichier invalide.");
  return { filename, mime, bytes };
}

function createQrSvg(value, res) {
  const qr = new QRCode(-1, QRError.M);
  qr.addData(value);
  qr.make();
  const size = qr.getModuleCount();
  let pathData = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (qr.isDark(y, x)) pathData += `M${x + 4} ${y + 4}h1v1h-1z`;
    }
  }
  res.type("image/svg+xml").send(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 8} ${size + 8}" shape-rendering="crispEdges"><path fill="white" d="M0 0h${size + 8}v${size + 8}H0z"/><path fill="#0b2137" d="${pathData}"/></svg>`,
  );
}

function cookieName() {
  return process.env.NODE_ENV === "production" ? "__Host-sami" : "sami";
}

function setSessionCookie(req, res, token, maxAge = SESSION_SECONDS) {
  res.cookie(cookieName(), token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production" || req.secure,
    path: "/",
    maxAge: maxAge * 1000,
  });
}

function optionalAuth(req, res, next) {
  const hasBearer = req.headers.authorization?.startsWith("Bearer ");
  const hasCookie = authenticateToken.sessionCookie(req);
  if (!hasBearer && !hasCookie) {
    req.user = null;
    return next();
  }
  return authenticateToken(req, res, next);
}

module.exports = function createRc3Api(
  prisma,
  authMiddleware = authenticateToken,
  options = {},
) {
  const router = express.Router();
  const emailOptions = {
    apiKey: options.resendApiKey ?? process.env.RESEND_API_KEY,
    from: options.resendFromEmail ?? process.env.RESEND_FROM_EMAIL,
    fetchImpl: options.fetchImpl || globalThis.fetch,
  };
  const asyncRoute = (handler) => (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

  async function accountFor(id) {
    const account = await prisma.users.findUnique({
      where: { id },
      include: { professionals: true, user_totp: true },
    });
    if (!account) fail(401, "Session invalide.");
    return account;
  }

  async function requireAdmin(req) {
    if ((await accountFor(req.user.id)).role !== "admin") {
      fail(403, "Accès administrateur requis.");
    }
  }

  async function sessionFor(jti) {
    if (!jti) return null;
    return prisma.auth_sessions.findUnique({ where: { jti } });
  }

  async function createSession(req, res, account) {
    if (!process.env.JWT_SECRET) fail(500, "JWT_SECRET doit être configuré.");
    const jti = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
    await prisma.auth_sessions.create({
      data: {
        user_id: account.id,
        jti,
        user_agent: text(req.get("user-agent"), 200) || "Navigateur",
        expires_at: expiresAt,
      },
    });
    const token = jwt.sign(
      { id: account.id, role: account.role, jti },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: SESSION_SECONDS },
    );
    setSessionCookie(req, res, token);
    return sessionFor(jti);
  }

  async function ownedProfile(id, userId) {
    requireUuid(id);
    const profile = await prisma.medical_profiles.findFirst({
      where: { id, user_id: userId },
      include: { users: true },
    });
    if (!profile) fail(404, "Dossier introuvable.");
    return profile;
  }

  async function contactsFor(userId) {
    return prisma.emergency_contacts.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "asc" },
    }).then((rows) => rows.map((row) => ({
      name: `${row.first_name} ${row.last_name}`.trim(),
      relationship: row.relationship || "",
      phone: row.phone,
    })));
  }

  async function profileResponse(profile) {
    const ensured = await ensurePatientCode(prisma, profile);
    return profileView(ensured.profile, await contactsFor(ensured.profile.user_id));
  }

  async function ensurePatientCode(db, profile) {
    let samiId = profile.sami_id;
    if (!samiId) {
      samiId = randomCode();
      profile = await db.medical_profiles.update({
        where: { id: profile.id },
        data: { sami_id: samiId },
        include: { users: true },
      });
    }
    const token = tokenFor("patient", profile.id, profile.qr_version);
    const tokenHash = hash(token);
    const existing = await db.qr_codes.findUnique({ where: { token_hash: tokenHash } });
    if (!existing) {
      await db.qr_codes.updateMany({
        where: { medical_profile_id: profile.id, is_active: true },
        data: { is_active: false },
      });
      await db.qr_codes.create({
        data: { medical_profile_id: profile.id, token_hash: tokenHash, is_active: true },
      });
    }
    return { profile, token };
  }

  async function saveProfile(db, userId, account, input, create = false) {
    const identity = validateIdentity(input.identity, account);
    const medical = validateMedical(input.medical);
    const contacts = Array.isArray(input.contacts)
      ? input.contacts.slice(0, 10).map((entry) => ({
        name: text(entry?.name, 100),
        relationship: text(entry?.relationship, 80),
        phone: text(entry?.phone, 35),
      })).filter((entry) => entry.name && entry.phone)
      : [];
    const now = new Date();
    const data = {
      birth_date: identity.birth ? new Date(`${identity.birth}T00:00:00.000Z`) : null,
      // PostgreSQL blood_type is nullable varchar(5); keep the full UI value in medical_json.
      blood_type: medical.blood === "Inconnu" ? null : medical.blood,
      allergies: JSON.stringify(medical.allergies),
      medications: JSON.stringify(medical.medications),
      medical_conditions: JSON.stringify(medical.conditions),
      medical_notes: medical.notes,
      identity_json: JSON.stringify(identity),
      medical_json: JSON.stringify(medical),
      contacts_json: JSON.stringify(contacts),
      share_mode: create ? "on" : (input.share === true ? "on" : undefined),
      updated_at: now,
    };
    if (data.share_mode === undefined) delete data.share_mode;
    let profile = create
      ? await db.medical_profiles.create({
        data: {
          ...data,
          user_id: userId,
          sami_id: randomCode(),
          qr_version: 1,
          qr_rotated_at: now,
        },
        include: { users: true },
      })
      : await db.medical_profiles.upsert({
        where: { user_id: userId },
        update: data,
        create: {
          ...data,
          user_id: userId,
          sami_id: randomCode(),
          qr_version: 1,
          qr_rotated_at: now,
        },
        include: { users: true },
      });
    if (create || !profile.qr_codes?.length) await ensurePatientCode(db, profile);
    await db.emergency_contacts.deleteMany({ where: { user_id: userId } });
    if (contacts.length) {
      await db.emergency_contacts.createMany({
        data: contacts.map((contact) => {
          const parts = contact.name.split(/\s+/);
          return {
            user_id: userId,
            first_name: parts.shift() || "",
            last_name: parts.join(" "),
            relationship: contact.relationship || null,
            phone: contact.phone,
          };
        }),
      });
    }
    profile = await db.medical_profiles.findUnique({
      where: { id: profile.id },
      include: { users: true },
    });
    return profile;
  }

  async function createProfessional(db, userId, data) {
    const professional = validateProfessional(data);
    const publicId = `PRO-${randomCode()}`;
    const version = 1;
    const record = await db.professionals.create({
      data: {
        user_id: userId,
        professional_number: professional.rpps || null,
        organization: professional.establishment,
        professional_json: JSON.stringify(professional),
        public_id: publicId,
        qr_version: version,
        qr_rotated_at: new Date(),
        qr_token_hash: hash(tokenFor("professional", userId, version)),
        verification_status: "pending",
      },
    });
    return record;
  }

  async function ensureProfessionalCard(professional) {
    if (professional.public_id && professional.qr_token_hash) return professional;
    const data = {};
    if (!professional.public_id) data.public_id = `PRO-${randomCode()}`;
    if (!professional.qr_token_hash) {
      data.qr_token_hash = hash(tokenFor(
        "professional",
        professional.user_id,
        professional.qr_version || 1,
      ));
    }
    return prisma.professionals.update({
      where: { id: professional.id },
      data,
    });
  }

  async function activeProfessional(userId) {
    const account = await accountFor(userId);
    if (account.role !== "professional") fail(403, "Un compte professionnel validé est nécessaire.");
    const professional = await prisma.professionals.findUnique({
      where: { user_id: userId },
    });
    if (!professional || professional.verification_status !== "verified") {
      fail(403, "Un compte professionnel validé est nécessaire.");
    }
    return professional;
  }

  function profileAllowed(profile) {
    return profile.share_mode === "on" ||
      (profile.share_mode === "temporary" && profile.share_until > new Date());
  }

  async function activeGrant(profileId, professionalId) {
    return prisma.access_grants.findFirst({
      where: {
        medical_profile_id: profileId,
        professional_id: professionalId,
        status: "active",
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      orderBy: { granted_at: "desc" },
    });
  }

  async function logAccess(profile, professionalId, action, outcome, reason, grantId) {
    return prisma.access_logs.create({
      data: {
        medical_profile_id: profile?.id || null,
        professional_id: professionalId,
        access_grant_id: grantId || null,
        action,
        outcome,
        reason: text(reason, 500),
      },
    });
  }

  async function createProfileAccount(userId, account, payload) {
    return prisma.$transaction(async (tx) => {
      const profile = await saveProfile(tx, userId, account, payload, true);
      await ensurePatientCode(tx, profile);
      return tx.medical_profiles.findUnique({
        where: { id: profile.id },
        include: { users: true },
      });
    });
  }

  router.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin && new URL(origin).host !== req.get("host")) {
      return res.status(403).json({ error: "Origine non autorisée." });
    }
    if (req.get("sec-fetch-site") === "cross-site") {
      return res.status(403).json({ error: "Requête intersite interdite." });
    }
    return next();
  });

  router.post("/auth/register", asyncRoute(async (req, res) => {
    const body = req.body || {};
    const email = text(body.email, 254).toLowerCase();
    const first = text(body.first, 80);
    const last = text(body.last, 80);
    if (!emailPattern.test(email) || !first || !last ||
        typeof body.password !== "string" || body.password.length < 12 ||
        body.password.length > 128 || body.accept !== true ||
        !["patient", "professional"].includes(body.role)) {
      fail(400, "Vérifiez les champs requis, le mot de passe (12 caractères) et votre acceptation.");
    }
    if (await prisma.users.findUnique({ where: { email } })) {
      fail(409, "Cette adresse email est déjà utilisée.");
    }
    if (body.role === "patient") validateIdentity(body.identity, { first_name: first, last_name: last });
    else validateProfessional(body.professional);

    const passwordHash = await bcrypt.hash(body.password, 12);
    let account;
    try {
      account = await prisma.$transaction(async (tx) => {
        const user = await tx.users.create({
          data: {
            first_name: first,
            last_name: last,
            email,
            password_hash: passwordHash,
            role: body.role === "patient" ? "user" : "professional",
          },
        });
        if (body.role === "patient") {
          const profile = await saveProfile(tx, user.id, user, body, true);
          await ensurePatientCode(tx, profile);
        } else {
          await createProfessional(tx, user.id, body.professional);
        }
        return user;
      });
    } catch (error) {
      if (error.code === "P2002") fail(409, "Cette adresse email ou cet identifiant existe déjà.");
      throw error;
    }
    const fresh = await accountFor(account.id);
    const session = await createSession(req, res, fresh);
    return res.status(201).json(userView(fresh, fresh.professionals, session, false));
  }));

  router.post("/auth/login", asyncRoute(async (req, res) => {
    const email = text(req.body?.email, 254).toLowerCase();
    const password = req.body?.password;
    if (!emailPattern.test(email) || typeof password !== "string" || password.length > 128) {
      fail(401, "Identifiants incorrects.");
    }
    const account = await prisma.users.findUnique({
      where: { email },
      include: { professionals: true, user_totp: true },
    });
    if (!account || !(await bcrypt.compare(password, account.password_hash))) {
      fail(401, "Identifiants incorrects.");
    }
    const session = await createSession(req, res, account);
    return res.json(userView(account, account.professionals, session, account.user_totp?.enabled));
  }));

  router.get("/auth/me", optionalAuth, asyncRoute(async (req, res) => {
    if (!req.user) return res.json(null);
    const account = await accountFor(req.user.id);
    return res.json(userView(
      account,
      account.professionals,
      await sessionFor(req.user.jti),
      account.user_totp?.enabled,
    ));
  }));

  router.get("/verify/:token", asyncRoute(async (req, res) => {
    if (!namePattern.test(req.params.token)) fail(404, "Carte professionnelle non valide.");
    const professional = await prisma.professionals.findFirst({
      where: {
        qr_token_hash: hash(req.params.token),
        card_enabled: true,
        verification_status: "verified",
      },
      include: { users: true },
    });
    if (!professional || !professional.verified_at) fail(404, "Carte professionnelle non valide.");
    const data = json(professional.professional_json, {});
    return res.json({
      publicId: professional.public_id,
      first: professional.users.first_name,
      last: professional.users.last_name,
      profession: data.profession || "",
      specialty: data.specialty || "",
      establishment: data.establishment || "",
      rpps: data.rpps || "",
      country: data.country || "",
      verifiedAt: professional.verified_at,
      status: "active",
    });
  }));

  router.use(authMiddleware);

  router.get("/auth/mfa", asyncRoute(async (req, res) => {
    const account = await accountFor(req.user.id);
    if (!["professional", "admin"].includes(account.role)) {
      fail(403, "La double authentification n’est pas requise pour ce compte.");
    }
    let setup = await prisma.user_totp.findUnique({ where: { user_id: account.id } });
    if (!setup) {
      setup = await prisma.user_totp.create({
        data: { user_id: account.id, secret: totp.generate() },
      });
    }
    return res.json({ setup: !setup.enabled, secret: setup.enabled ? undefined : setup.secret });
  }));

  router.post("/auth/mfa", asyncRoute(async (req, res) => {
    const account = await accountFor(req.user.id);
    if (!["professional", "admin"].includes(account.role)) {
      fail(403, "La double authentification n’est pas requise pour ce compte.");
    }
    const setup = await prisma.user_totp.findUnique({ where: { user_id: account.id } });
    if (!setup) fail(400, "Initialisez d’abord la configuration TOTP.");
    const counter = totp.match(setup.secret, req.body?.code, Number(setup.last_counter));
    if (counter === null) {
      if (!setup.enabled || typeof req.body?.code !== "string" || !req.user.jti) {
        fail(401, "Code TOTP ou de récupération invalide.");
      }
      const recovery = await prisma.user_recovery_codes.deleteMany({
        where: { user_id: account.id, code_hash: hash(req.body.code) },
      });
      if (recovery.count !== 1) fail(401, "Code TOTP ou de récupération invalide.");
      await prisma.auth_sessions.update({
        where: { jti: req.user.jti },
        data: { mfa_verified: true },
      });
      return res.json({ ok: true });
    }
    const updated = await prisma.user_totp.updateMany({
      where: { user_id: account.id, last_counter: { lt: BigInt(counter) } },
      data: { enabled: true, last_counter: BigInt(counter) },
    });
    if (updated.count !== 1) fail(401, "Code TOTP déjà utilisé.");
    if (!req.user.jti) fail(401, "Reconnectez-vous pour activer la session.");
    await prisma.auth_sessions.update({
      where: { jti: req.user.jti },
      data: { mfa_verified: true },
    });
    return res.json({ ok: true });
  }));

  router.post("/auth/recovery-codes", asyncRoute(async (req, res) => {
    const account = await accountFor(req.user.id);
    const session = await sessionFor(req.user.jti);
    if (!session?.mfa_verified || !account.user_totp?.enabled) fail(403, "Double authentification requise.");
    const codes = Array.from({ length: 8 }, () => crypto.randomBytes(6).toString("hex").toUpperCase());
    await prisma.$transaction(async (tx) => {
      await tx.user_recovery_codes.deleteMany({ where: { user_id: account.id } });
      await tx.user_recovery_codes.createMany({
        data: codes.map((code) => ({ user_id: account.id, code_hash: hash(code) })),
      });
    });
    return res.json({ codes });
  }));

  router.post("/auth/logout", asyncRoute(async (req, res) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      fail(400, "Un objet JSON est requis.");
    }
    if (req.user.jti) {
      await prisma.auth_sessions.updateMany({
        where: { jti: req.user.jti, revoked_at: null },
        data: { revoked_at: new Date() },
      });
    }
    res.clearCookie(cookieName(), {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production" || req.secure,
      path: "/",
    });
    return res.json({ ok: true });
  }));

  router.use(asyncRoute(async (req, res, next) => {
    const account = await accountFor(req.user.id);
    if (!["professional", "admin"].includes(account.role)) return next();
    if (req.path === "/auth/mfa" || req.path === "/auth/logout") return next();
    const session = await sessionFor(req.user.jti);
    if (!account.user_totp?.enabled || !session?.mfa_verified) {
      return res.status(403).json({ error: "Double authentification requise." });
    }
    return next();
  }));

  router.post("/contact-admin", asyncRoute(async (req, res) => {
    const rawMessage = req.body?.message;
    if (typeof rawMessage !== "string" ||
        !rawMessage.trim() || rawMessage.length > 2000) {
      fail(400, "Écrivez un message de 1 à 2000 caractères, sans données médicales.");
    }
    const message = rawMessage.trim();
    const account = await prisma.users.findUnique({
      where: { id: req.user.id },
      select: { email: true },
    });
    if (!account?.email) fail(500, "Adresse e-mail du compte indisponible.");
    const created = await prisma.contact_messages.create({
      data: { user_id: req.user.id, message },
    });
    let emailReceipt;
    try {
      emailReceipt = await sendContactReceipt(account.email, emailOptions);
    } catch (error) {
      console.error("Échec de l’envoi de l’accusé Resend :", error.name);
      emailReceipt = "failed";
    }
    return res.status(201).json({ ok: true, id: created.id, emailReceipt });
  }));

  router.get("/admin/messages", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const rows = await prisma.contact_messages.findMany({
      include: { users: { select: { email: true } } },
      orderBy: { created_at: "desc" },
      take: 100,
    });
    return res.json(rows.map((row) => ({
      id: row.id,
      kind: "message",
      email: row.users.email,
      message: row.message,
      status: row.status,
      created_at: row.created_at,
    })));
  }));

  router.patch("/admin/messages/:id", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const id = requireUuid(req.params.id);
    const message = await prisma.contact_messages.findUnique({ where: { id } });
    if (!message) fail(404, "Message introuvable.");
    await prisma.contact_messages.update({
      where: { id },
      data: { status: "closed" },
    });
    return res.json({ ok: true });
  }));

  router.post("/auth/password", asyncRoute(async (req, res) => {
    const account = await prisma.users.findUnique({ where: { id: req.user.id } });
    if (!account || typeof req.body?.current !== "string" ||
        !(await bcrypt.compare(req.body.current, account.password_hash))) {
      fail(401, "Mot de passe actuel incorrect.");
    }
    if (typeof req.body.password !== "string" ||
        req.body.password.length < 12 || req.body.password.length > 128) {
      fail(400, "Le nouveau mot de passe doit contenir 12 à 128 caractères.");
    }
    await prisma.users.update({
      where: { id: account.id },
      data: { password_hash: await bcrypt.hash(req.body.password, 12) },
    });
    await prisma.auth_sessions.updateMany({
      where: { user_id: account.id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    res.clearCookie(cookieName(), { httpOnly: true, sameSite: "strict", path: "/" });
    return res.json({ ok: true });
  }));

  router.get("/auth/sessions", asyncRoute(async (req, res) => {
    const sessions = await prisma.auth_sessions.findMany({
      where: { user_id: req.user.id, revoked_at: null, expires_at: { gt: new Date() } },
      orderBy: { created_at: "desc" },
      select: { id: true, jti: true, user_agent: true, created_at: true, expires_at: true, mfa_verified: true },
    });
    return res.json(sessions.map((session) => ({
      id: session.id,
      current: session.jti === req.user.jti,
      device: session.user_agent || "Navigateur",
      created_at: session.created_at,
      expires_at: session.expires_at,
    })));
  }));

  router.delete("/auth/sessions/:id", asyncRoute(async (req, res) => {
    const result = await prisma.auth_sessions.updateMany({
      where: { id: req.params.id, user_id: req.user.id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    if (!result.count) fail(404, "Session introuvable.");
    return res.json({ ok: true });
  }));

  router.get("/profiles", asyncRoute(async (req, res) => {
    const rows = await prisma.medical_profiles.findMany({
      where: { user_id: req.user.id },
      include: { users: true },
      orderBy: { created_at: "asc" },
    });
    return res.json(await Promise.all(rows.map(profileResponse)));
  }));

  router.post("/profiles", asyncRoute(async (req, res) => {
    if (await prisma.medical_profiles.findUnique({ where: { user_id: req.user.id } })) {
      fail(409, "Un seul dossier médical peut être associé à ce compte.");
    }
    const account = await accountFor(req.user.id);
    const profile = await createProfileAccount(req.user.id, account, req.body || {});
    return res.status(201).json(await profileResponse(profile));
  }));

  router.get("/profiles/:id", asyncRoute(async (req, res) => {
    return res.json(await profileResponse(await ownedProfile(req.params.id, req.user.id)));
  }));

  router.patch("/profiles/:id", asyncRoute(async (req, res) => {
    const existing = await ownedProfile(req.params.id, req.user.id);
    const account = await accountFor(req.user.id);
    const profile = await prisma.$transaction((tx) =>
      saveProfile(tx, req.user.id, account, req.body || {}, false));
    return res.json(await profileResponse(profile || existing));
  }));

  router.get("/profiles/:id/visibility", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const nextRotation = profile.qr_rotated_at
      ? new Date(profile.qr_rotated_at.getTime() + 60 * 86400000)
      : null;
    return res.json({ hidden: profile.qr_hidden, nextRotation });
  }));

  router.patch("/profiles/:id/visibility", asyncRoute(async (req, res) => {
    if (typeof req.body?.hidden !== "boolean") fail(400, "Valeur hidden booléenne requise.");
    const profile = await ownedProfile(req.params.id, req.user.id);
    await prisma.medical_profiles.update({
      where: { id: profile.id },
      data: { qr_hidden: req.body.hidden },
    });
    return res.json({ hidden: req.body.hidden });
  }));

  router.get("/profiles/:id/qr", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    if (profile.qr_hidden) fail(404, "QR masqué.");
    const { token } = await ensurePatientCode(prisma, profile);
    return createQrSvg(token, res);
  }));

  router.post("/profiles/:id/rotate", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const earliest = profile.qr_rotated_at
      ? profile.qr_rotated_at.getTime() + 60 * 86400000
      : 0;
    if (Date.now() < earliest) {
      fail(429, `Renouvellement possible à partir du ${new Date(earliest).toLocaleDateString("fr-FR")}.`);
    }
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.medical_profiles.update({
        where: { id: profile.id },
        data: { qr_version: profile.qr_version + 1, qr_rotated_at: now },
        include: { users: true },
      });
      await tx.qr_codes.updateMany({
        where: { medical_profile_id: profile.id, is_active: true },
        data: { is_active: false },
      });
      const token = tokenFor("patient", profile.id, row.qr_version);
      await tx.qr_codes.create({
        data: { medical_profile_id: profile.id, token_hash: hash(token), is_active: true },
      });
      await tx.access_grants.updateMany({
        where: { medical_profile_id: profile.id, status: "active", revoked_at: null },
        data: { status: "revoked", revoked_at: now },
      });
      return row;
    });
    return res.json(await profileResponse(updated));
  }));

  router.patch("/profiles/:id/share", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const mode = req.body?.mode;
    if (!["off", "on", "temporary"].includes(mode)) fail(400, "Mode de partage invalide.");
    let shareUntil = null;
    if (mode === "temporary") {
      const minutes = Number(req.body.minutes);
      if (![5, 15, 30, 60].includes(minutes)) fail(400, "Durée temporaire invalide.");
      shareUntil = new Date(Date.now() + minutes * 60000);
    }
    await prisma.$transaction(async (tx) => {
      await tx.medical_profiles.update({
        where: { id: profile.id },
        data: { share_mode: mode, share_until: shareUntil },
      });
      if (mode === "off") {
        await tx.access_grants.updateMany({
          where: { medical_profile_id: profile.id, status: "active", revoked_at: null },
          data: { status: "revoked", revoked_at: new Date() },
        });
      }
    });
    return res.json({ mode, shareUntil });
  }));

  router.get("/profiles/:id/detail-grant", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const grants = await prisma.access_grants.findMany({
      where: {
        medical_profile_id: profile.id,
        status: "active",
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      include: { professionals: { include: { users: true } } },
      orderBy: { expires_at: "asc" },
    });
    return res.json(grants.map((grant) => ({
      professional_id: grant.professional_id,
      public_id: grant.professionals.public_id,
      expires_at: grant.expires_at,
    })));
  }));

  router.post("/profiles/:id/detail-grant", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const professionalId = text(req.body?.professionalId, 20).toUpperCase().replace(/[\s-]/g, "");
    const minutes = Number(req.body?.minutes);
    if (![5, 15, 30, 60].includes(minutes)) fail(400, "Durée d’autorisation invalide.");
    if (!profileAllowed(profile)) fail(403, "Activez d’abord le partage du dossier.");
    const professionals = await prisma.professionals.findMany({
      where: { verification_status: "verified", public_id: { not: null } },
    });
    const professional = professionals.find((item) =>
      item.public_id.toUpperCase().replace(/[\s-]/g, "") === professionalId);
    if (!professional) fail(404, "Professionnel vérifié introuvable.");
    const expiresAt = new Date(Date.now() + minutes * 60000);
    const grant = await prisma.access_grants.create({
      data: {
        medical_profile_id: profile.id,
        professional_id: professional.id,
        reason: "Autorisation nominative du patient",
        status: "active",
        expires_at: expiresAt,
      },
    });
    return res.status(201).json({ id: grant.id, expires_at: grant.expires_at });
  }));

  router.delete("/profiles/:id/detail-grant", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const publicId = text(req.body?.professionalId, 20).toUpperCase().replace(/[\s-]/g, "");
    const professional = await prisma.professionals.findMany({
      where: { public_id: { not: null } },
    }).then((rows) => rows.find((row) =>
      row.public_id.toUpperCase().replace(/[\s-]/g, "") === publicId));
    if (!professional) fail(404, "Professionnel introuvable.");
    const result = await prisma.access_grants.updateMany({
      where: {
        medical_profile_id: profile.id,
        professional_id: professional.id,
        status: "active",
        revoked_at: null,
      },
      data: { status: "revoked", revoked_at: new Date() },
    });
    if (!result.count) fail(404, "Autorisation active introuvable.");
    return res.json({ ok: true });
  }));

  router.get("/profiles/:id/logs", asyncRoute(async (req, res) => {
    const profile = await ownedProfile(req.params.id, req.user.id);
    const rows = await prisma.access_logs.findMany({
      where: { medical_profile_id: profile.id },
      include: { professionals: { include: { users: true } } },
      orderBy: { accessed_at: "desc" },
      take: 200,
    });
    return res.json(rows.map((row) => ({
      action: row.outcome === "success" ? "Consultation" : "Accès refusé",
      actor_label: row.professionals?.users
        ? `${row.professionals.users.first_name} ${row.professionals.users.last_name}`
        : "Professionnel",
      purpose: row.reason,
      created_at: row.accessed_at,
    })));
  }));

  router.post("/professional/apply", asyncRoute(async (req, res) => {
    const account = await accountFor(req.user.id);
    const data = validateProfessional(req.body?.professional);
    let professional = await prisma.professionals.findUnique({ where: { user_id: account.id } });
    professional = professional
      ? await prisma.professionals.update({
        where: { id: professional.id },
        data: {
          professional_number: data.rpps || null,
          organization: data.establishment,
          professional_json: JSON.stringify(data),
          verification_status: "pending",
          verified_at: null,
        },
      })
      : await createProfessional(prisma, account.id, data);
    await ensureProfessionalCard(professional);
    if (account.role !== "professional") {
      await prisma.users.update({ where: { id: account.id }, data: { role: "professional" } });
    }
    return res.status(201).json({ status: "pending" });
  }));

  router.patch("/professional/profile", asyncRoute(async (req, res) => {
    const account = await accountFor(req.user.id);
    const professional = await prisma.professionals.findUnique({
      where: { user_id: account.id },
    });
    if (!professional) fail(404, "Profil professionnel introuvable.");
    const data = validateProfessional(req.body?.professional);
    await prisma.$transaction([
      prisma.users.update({
        where: { id: account.id },
        data: {
          first_name: text(req.body.first, 100),
          last_name: text(req.body.last, 100),
        },
      }),
      prisma.professionals.update({
        where: { id: professional.id },
        data: {
          professional_number: data.rpps || null,
          organization: data.establishment,
          professional_json: JSON.stringify(data),
          verification_status: "pending",
          verified_at: null,
        },
      }),
    ]);
    return res.json({ ok: true });
  }));

  router.get("/professional/proofs", asyncRoute(async (req, res) => {
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });
    if (!professional) fail(404, "Profil professionnel introuvable.");
    const rows = await prisma.professional_proofs.findMany({
      where: { professional_id: professional.id },
      orderBy: { created_at: "desc" },
      select: { id: true, filename: true, mime: true, created_at: true },
    });
    return res.json(rows);
  }));

  router.post("/professional/proofs", asyncRoute(async (req, res) => {
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });
    if (!professional) fail(404, "Profil professionnel introuvable.");
    const file = validateFile(req.body, false);
    const proof = await prisma.professional_proofs.create({
      data: {
        professional_id: professional.id,
        filename: file.filename,
        mime: file.mime,
        content: file.bytes,
      },
    });
    return res.status(201).json({
      id: proof.id, filename: proof.filename, mime: proof.mime, created_at: proof.created_at,
    });
  }));

  router.get("/proofs/:id", asyncRoute(async (req, res) => {
    requireUuid(req.params.id);
    const proof = await prisma.professional_proofs.findUnique({
      where: { id: req.params.id },
      include: { professionals: { include: { users: true } } },
    });
    if (!proof) fail(404, "Justificatif introuvable.");
    const account = await accountFor(req.user.id);
    if (account.role !== "admin" && proof.professionals.user_id !== req.user.id) {
      fail(404, "Justificatif introuvable.");
    }
    res.set({
      "Content-Type": proof.mime,
      "Content-Disposition": `attachment; filename="${proof.filename.replace(/["\\\r\n]/g, "_")}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.send(Buffer.from(proof.content));
  }));

  router.get("/professional/card", asyncRoute(async (req, res) => {
    let professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });
    if (!professional) fail(404, "Carte professionnelle introuvable.");
    professional = await ensureProfessionalCard(professional);
    return res.json({
      publicId: professional.public_id,
      enabled: professional.card_enabled,
      hidden: professional.card_hidden,
      verifiedAt: professional.verified_at,
      photo: "",
      nextRotation: professional.qr_rotated_at
        ? new Date(professional.qr_rotated_at.getTime() + 60 * 86400000) : null,
    });
  }));

  router.patch("/professional/card", asyncRoute(async (req, res) => {
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });
    if (!professional) fail(404, "Carte professionnelle introuvable.");
    const update = {};
    if (typeof req.body.hidden === "boolean") update.card_hidden = req.body.hidden;
    if (typeof req.body.enabled === "boolean") update.card_enabled = req.body.enabled;
    if (req.body.rotate === true) {
      const earliest = professional.qr_rotated_at
        ? professional.qr_rotated_at.getTime() + 60 * 86400000 : 0;
      if (Date.now() < earliest) fail(429, "La rotation du QR est limitée à une fois tous les 60 jours.");
      update.qr_version = professional.qr_version + 1;
      update.qr_rotated_at = new Date();
      update.qr_token_hash = hash(tokenFor("professional", req.user.id, professional.qr_version + 1));
    }
    if (Object.keys(update).length) {
      await prisma.professionals.update({
        where: { id: professional.id },
        data: update,
      });
    }
    return res.json({ ok: true });
  }));

  router.get("/professional/card/qr", asyncRoute(async (req, res) => {
    const professional = await ensureProfessionalCard(await activeProfessional(req.user.id));
    if (!professional.card_enabled || professional.card_hidden) fail(404, "Carte masquée ou désactivée.");
    if (!professional.public_id) fail(404, "Carte professionnelle indisponible.");
    const token = tokenFor("professional", req.user.id, professional.qr_version);
    return createQrSvg(`${req.protocol}://${req.get("host")}/#verify=${token}`, res);
  }));

  router.post("/rescue/lookup", asyncRoute(async (req, res) => {
    const professional = await activeProfessional(req.user.id);
    const code = normalizeCode(req.body?.code);
    const purpose = text(req.body?.purpose, 500);
    if (!code || !purpose) fail(400, "Identifiant et motif de consultation obligatoires.");
    let profile;
    if (namePattern.test(code)) {
      const qr = await prisma.qr_codes.findUnique({
        where: { token_hash: hash(code) },
        include: { medical_profiles: { include: { users: true } } },
      });
      if (qr?.is_active && (!qr.expires_at || qr.expires_at > new Date())) {
        profile = qr.medical_profiles;
      }
    } else {
      profile = await prisma.medical_profiles.findUnique({
        where: { sami_id: code },
        include: { users: true },
      });
    }
    if (!profile) fail(404, "Carte médicale introuvable ou révoquée.");
    const grant = await activeGrant(profile.id, professional.id);
    if (!profileAllowed(profile) || !grant) {
      await logAccess(profile, professional.id, "scan", "denied", purpose);
      fail(403, "Partage actif et autorisation nominative du patient requis.");
    }
    await logAccess(profile, professional.id, "scan", "success", purpose, grant.id);
    const result = await profileResponse(profile);
    result.identity = {
      first: result.identity.first,
      last: result.identity.last,
      birth: result.identity.birth,
      language: result.identity.language,
    };
    result.medical = {
      blood: result.medical.blood,
      bloodSource: result.medical.bloodSource,
      allergyStatus: result.medical.allergyStatus,
      allergies: result.medical.allergies,
      conditions: result.medical.conditions,
      medications: result.medical.medications,
      implants: result.medical.implants,
      emergency: result.medical.emergency,
      accessibility: result.medical.accessibility,
      doctor: result.medical.doctor,
      doctorPhone: result.medical.doctorPhone,
    };
    return res.json(result);
  }));

  router.post("/rescue/details", asyncRoute(async (req, res) => {
    const professional = await activeProfessional(req.user.id);
    requireUuid(req.body?.profileId);
    const profile = await prisma.medical_profiles.findFirst({
      where: { id: req.body?.profileId },
      include: { users: true },
    });
    if (!profile || !profileAllowed(profile)) fail(404, "Dossier indisponible.");
    const purpose = text(req.body?.purpose, 500);
    if (!purpose) fail(400, "Un motif est obligatoire.");
    const grant = await activeGrant(profile.id, professional.id);
    if (!grant) {
      await logAccess(profile, professional.id, "details", "denied", purpose);
      fail(403, "Autorisation nominative active requise.");
    }
    await logAccess(profile, professional.id, "details", "success", purpose, grant.id);
    return res.json(await profileResponse(profile));
  }));

  router.get("/professional/history", asyncRoute(async (req, res) => {
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });
    if (!professional) fail(404, "Profil professionnel introuvable.");
    const rows = await prisma.access_logs.findMany({
      where: { professional_id: professional.id },
      include: { medical_profiles: { include: { users: true } } },
      orderBy: { accessed_at: "desc" },
      take: 200,
    });
    return res.json(rows.map((row) => ({
      action: row.outcome === "success" ? row.action : "Accès refusé",
      actor_label: row.medical_profiles
        ? `${row.medical_profiles.users.first_name} ${row.medical_profiles.users.last_name}`
        : "Dossier indisponible",
      purpose: row.reason,
      created_at: row.accessed_at,
    })));
  }));

  router.get("/admin/professionals", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const rows = await prisma.professionals.findMany({
      include: { users: true },
      orderBy: [{ verification_status: "asc" }, { created_at: "asc" }],
    });
    return res.json(rows.map((row) => ({
      id: row.user_id,
      first: row.users.first_name,
      last: row.users.last_name,
      email: row.users.email,
      status: mapStatus(row.verification_status),
      professional: json(row.professional_json, {
        profession: row.professional_number || "",
        establishment: row.organization || "",
        rpps: row.professional_number || "",
      }),
      priority: row.priority,
      assignedTo: row.assigned_to,
    })));
  }));

  router.get("/admin/professionals/:id/proofs", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.params.id },
    });
    if (!professional) fail(404, "Demande professionnelle introuvable.");
    const proofs = await prisma.professional_proofs.findMany({
      where: { professional_id: professional.id },
      orderBy: { created_at: "asc" },
      select: { id: true, filename: true, mime: true, created_at: true },
    });
    return res.json(proofs);
  }));

  router.get("/admin/review/:id", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.params.id },
    });
    if (!professional) fail(404, "Demande professionnelle introuvable.");
    return res.json({
      checklist: professional.review_checklist,
      notes: professional.review_notes,
    });
  }));

  router.patch("/admin/professionals/:id", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.params.id },
    });
    if (!professional) fail(404, "Demande professionnelle introuvable.");
    const status = req.body?.status;
    if (!["pending", "active", "rejected"].includes(status)) {
      fail(400, "Statut de validation invalide.");
    }
    const checklist = {
      identity: req.body.checkIdentity === true,
      qualification: req.body.checkQualification === true,
      proof: req.body.checkProof === true,
    };
    if (status === "active") {
      const proofCount = await prisma.professional_proofs.count({
        where: { professional_id: professional.id },
      });
      if (!req.body.verified || !checklist.identity || !checklist.qualification ||
          !checklist.proof || proofCount < 1) {
        fail(400, "Avant validation, confirmez les contrôles d’identité/qualification et examinez un justificatif.");
      }
    }
    if (status === "rejected" && !text(req.body.reason, 1000)) {
      fail(400, "Un motif de refus est obligatoire.");
    }
    const version = professional.qr_version || 1;
    const updated = await prisma.professionals.update({
      where: { id: professional.id },
      data: {
        verification_status: status === "active" ? "verified" : status,
        verified_at: status === "active" ? new Date() : null,
        review_checklist: JSON.stringify(checklist),
        review_notes: text(req.body.notes, 2000),
        card_enabled: status === "active",
        public_id: professional.public_id || `PRO-${randomCode()}`,
        qr_token_hash: hash(tokenFor("professional", professional.user_id, version)),
        qr_version: version,
        qr_rotated_at: professional.qr_rotated_at || new Date(),
      },
    });
    return res.json({ status: mapStatus(updated.verification_status) });
  }));

  router.patch("/admin/professionals/:id/queue", asyncRoute(async (req, res) => {
    await requireAdmin(req);
    if (!["normal", "urgent"].includes(req.body?.priority)) fail(400, "Priorité invalide.");
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.params.id },
    });
    if (!professional) fail(404, "Demande professionnelle introuvable.");
    const assignedTo = text(req.body.assignedTo, 36) || null;
    await prisma.professionals.update({
      where: { id: professional.id },
      data: { priority: req.body.priority, assigned_to: assignedTo },
    });
    return res.json({ ok: true });
  }));

  // RC3.3A: routes administratives en lecture seule après auth et MFA.
  require("./admin-readonly")(router, prisma, { asyncRoute, accountFor, sessionFor });

  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error("Erreur API RC3 :", error.message);
    return res.status(status).json({
      error: status >= 500 ? "Erreur serveur." : error.message,
    });
  });

  return router;
};
