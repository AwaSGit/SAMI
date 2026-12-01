const authorizeRoles = require("./middlewares/role.middleware");
const authenticateToken = require("./middlewares/auth.middleware");
const express = require("express");
const cors = require("cors");
const prisma = require("./prisma"); // Importation de l'instance Prisma depuis le fichier prisma.js
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5000;
const jwt = require("jsonwebtoken");

app.use(cors());
app.use(express.json());

// Accueil de l'API
app.get("/", (req, res) => {
  res.json({
    message: "Bienvenue sur le serveur SAMI !",
    status: "En fonctionnement",
  });
});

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

app.listen(PORT, () => {
  console.log(`Serveur SAMI démarré sur http://localhost:${PORT}`);
});
