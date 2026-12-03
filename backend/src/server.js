const crypto = require("crypto");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const authorizeRoles = require("./middlewares/role.middleware");
const authenticateToken = require("./middlewares/auth.middleware");
const express = require("express");
const cors = require("cors");
const prisma = require("./prisma"); // Importation de l'instance Prisma depuis le fichier prisma.js
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST ||
  (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const trustProxy = process.env.TRUST_PROXY === "1";
if (trustProxy) app.set("trust proxy", 1);
const jwt = require("jsonwebtoken");
const frontendPath = path.resolve(__dirname, "../../frontend");
const createRc3Api = require("./rc3-api");

app.use(cors());
app.use(express.json({ limit: "3mb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  next();
});

// Accueil de l'API
app.get("/", (req, res) => {
  if (req.accepts("html")) return res.sendFile(path.join(frontendPath, "index.html"));
  res.json({
    message: "Bienvenue sur le serveur SAMI !",
    status: "En fonctionnement",
  });
});
app.get("/admin", (req, res) => res.sendFile(path.join(frontendPath, "index.html")));

// Vérification de la connexion à PostgreSQL
app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.json({
      status: "OK",
      database: "Connectée",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      status: "Erreur",
      database: "Déconnectée",
    });
  }
});


// Récupérer les utilisateurs depuis PostgreSQL
app.get("/api/users", authenticateToken, authorizeRoles("admin"), async (req, res) => {  
  try {
    const users = await prisma.users.findMany({
      select: {
        id: true,
        first_name: true,
        last_name: true,
        role: true,
      },
    });

    res.json(users);
  } catch (error) {
    console.error("Erreur :", error.message);

    res.status(500).json({
      message: "Erreur lors de la récupération des utilisateurs",
    });
  }
});


const bcrypt = require("bcrypt");

// Créer un utilisateur
app.post("/api/users", authenticateToken, authorizeRoles("admin"), async (req, res) => {
    try {
    const { first_name, last_name, email, password } = req.body;

    if (!first_name || !last_name || !email || !password) {
      return res.status(400).json({
        message: "Tous les champs sont obligatoires",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Le mot de passe doit contenir au moins 8 caractères",
      });
    }

    const existingUser = await prisma.users.findUnique({
      where: { email },
    });

    if (existingUser) {
      return res.status(409).json({
        message: "Cette adresse email est déjà utilisée",
      });
    }

    const password_hash = await bcrypt.hash(password, 12);

    const user = await prisma.users.create({
      data: {
        first_name,
        last_name,
        email,
        password_hash,
      },
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        role: true,
      },
    });

    res.status(201).json({
      message: "Utilisateur créé avec succès",
      user,
    });
  } catch (error) {
    console.error("Erreur création utilisateur :", error.message);

    res.status(500).json({
      message: "Erreur lors de la création de l'utilisateur",
    });
  }
});

// Connexion d'un utilisateur
app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Vérifier les champs obligatoires
    if (!email || !password) {
      return res.status(400).json({
        message: "Email et mot de passe obligatoires",
      });
    }

    // Rechercher l'utilisateur
    const user = await prisma.users.findUnique({
      where: { email },
    });

    if (!user) {
      return res.status(401).json({
        message: "Identifiants incorrects",
      });
    }

    // Vérifier le mot de passe
    const validPassword = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!validPassword) {
      return res.status(401).json({
        message: "Identifiants incorrects",
      });
    }

    // Générer le token JWT
    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    res.status(200).json({
      message: "Connexion réussie",
      token,
      user: {
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Erreur serveur",
    });
  }
});


// Récupérer le dossier médical du patient connecté
app.get("/api/medical-profile", authenticateToken, async (req, res) => {
  try {
    const profile = await prisma.medical_profiles.findUnique({
      where: {
        user_id: req.user.id,
      },
    });

    if (!profile) {
      return res.status(404).json({
        message: "Aucun dossier médical trouvé",
      });
    }

    res.json(profile);

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Erreur lors de la récupération du dossier médical",
    });
  }
});

// Créer ou modifier son dossier médical
app.put("/api/medical-profile", authenticateToken, async (req, res) => {
  try {
    const {
      blood_type,
      allergies,
      medications,
      medical_conditions,
      medical_notes
    } = req.body;

    const data = {
      blood_type,
      allergies,
      medications,
      medical_conditions,
      medical_notes,
      updated_at: new Date()
    };

    const profile = await prisma.medical_profiles.upsert({
      where: {
        user_id: req.user.id
      },
      update: data,
      create: {
        user_id: req.user.id,
        ...data
      }
    });

    res.status(200).json(profile);

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Erreur lors de l'enregistrement du dossier médical"
    });
  }
});

// Générer un QR code pour le patient connecté
app.post("/api/qr-code", authenticateToken, async (req, res) => {
  try {
    const profile = await prisma.medical_profiles.findUnique({
      where: {
        user_id: req.user.id
      }
    });

    if (!profile) {
      return res.status(404).json({
        message: "Créez d'abord votre dossier médical"
      });
    }

    // Générer un identifiant sécurisé
    const token = crypto.randomBytes(32).toString("hex");

    // Hacher le token avant son stockage
    const token_hash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    await prisma.$transaction([
      // Désactiver les anciens QR codes
      prisma.qr_codes.updateMany({
        where: {
          medical_profile_id: profile.id,
          is_active: true
        },
        data: {
          is_active: false
        }
      }),

      // Enregistrer le nouveau QR code
      prisma.qr_codes.create({
        data: {
          medical_profile_id: profile.id,
          token_hash,
          is_active: true
        }
      })
    ]);

    res.status(201).json({
      message: "QR code généré avec succès",
      token
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Erreur lors de la génération du QR code"
    });
  }
});

// Scanner un QR code patient
app.post("/api/scan", authenticateToken, async (req, res) => {
  try {
    const { token, reason } = req.body;

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/.test(token) ||
      typeof reason !== "string" ||
      !reason.trim()
    ) {
      return res.status(400).json({
        message: "QR code et motif obligatoires",
      });
    }

    // Vérifier le professionnel
    const professional = await prisma.professionals.findUnique({
      where: { user_id: req.user.id },
    });

    if (
      !professional ||
      professional.verification_status !== "verified"
    ) {
      return res.status(403).json({
        message: "Professionnel non autorisé",
      });
    }

    // Rechercher le QR code
    const token_hash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const qr = await prisma.qr_codes.findUnique({
      where: { token_hash },
    });

    if (
      !qr ||
      !qr.is_active ||
      (qr.expires_at && qr.expires_at <= new Date())
    ) {
      return res.status(404).json({
        message: "QR code invalide ou expiré",
      });
    }

    // Vérifier l'autorisation d'accès
    const grant = await prisma.access_grants.findFirst({
      where: {
        medical_profile_id: qr.medical_profile_id,
        professional_id: professional.id,
        status: "active",
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
    });

    // Enregistrer les refus
    if (!grant) {
      await prisma.access_logs.create({
        data: {
          medical_profile_id: qr.medical_profile_id,
          professional_id: professional.id,
          action: "scan",
          outcome: "denied",
          reason: reason.trim(),
        },
      });

      return res.status(403).json({
        message: "Autorisation patient nécessaire",
      });
    }

    // Récupérer la fiche médicale d'urgence
    const profile = await prisma.medical_profiles.findUnique({
      where: { id: qr.medical_profile_id },
      select: {
        blood_type: true,
        allergies: true,
        medications: true,
        medical_conditions: true,
        users: {
          select: {
            first_name: true,
            last_name: true,
          },
        },
      },
    });

    // Enregistrer la consultation
    await prisma.access_logs.create({
      data: {
        medical_profile_id: qr.medical_profile_id,
        professional_id: professional.id,
        access_grant_id: grant.id,
        action: "scan",
        outcome: "success",
        reason: reason.trim(),
      },
    });

    res.status(200).json({
      message: "Accès autorisé",
      profile,
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Erreur lors du scan",
    });
  }
});

app.use("/api", createRc3Api(prisma));
app.use(express.static(frontendPath, { index: false }));

const tlsCert = process.env.TLS_CERT;
const tlsKey = process.env.TLS_KEY;
if (!!tlsCert !== !!tlsKey) {
  throw new Error("TLS_CERT et TLS_KEY doivent être configurés ensemble.");
}
if (process.env.NODE_ENV === "production" && !tlsCert && !trustProxy) {
  throw new Error("En production, configurez TLS_CERT/TLS_KEY ou TRUST_PROXY=1 derrière un proxy HTTPS fiable.");
}
const server = tlsCert
  ? https.createServer({
    cert: fs.readFileSync(tlsCert),
    key: fs.readFileSync(tlsKey),
  }, app)
  : app;

server.listen(PORT, HOST, () => {
  console.log(`Serveur SAMI démarré sur ${tlsCert ? "https" : "http"}://${HOST}:${PORT}`);
});
