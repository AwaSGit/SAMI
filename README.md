SAMI (Système d’Accès Médical Instantané) est une plateforme web qui facilite l'accès aux informations médicales essentielles en situation d'urgence grâce à un profil médical numérique sécurisé et un système d'identification par QR code.

Le projet vise à améliorer la prise en charge des personnes en situation d'urgence en facilitant l'accès des professionnels de santé autorisés aux informations nécessaires, tout en garantissant la confidentialité et la protection des données personnelles.

**Technologies :** React, Vite, Node.js, Express, PostgreSQL et Prisma.
# SAMI - Backend

Système d'Accès Médical Instantané.

## Technologies

- Node.js
- Express.js
- PostgreSQL
- Prisma
- JWT
- bcrypt

## Installation

1. Cloner le dépôt GitHub.
2. Ouvrir le dossier backend.
3. Exécuter npm install.
4. Créer une base PostgreSQL nommée SAMI.
5. Importer le fichier database.sql avec psql.
6. Copier .env.example vers .env.
7. Configurer les identifiants PostgreSQL.
8. Générer une clé secrète JWT personnelle.
9. Exécuter npx prisma generate.
10. Exécuter node src/server.js.

## API

Adresse : http://localhost:5000

| Méthode | Route | Accès |
|---|---|---|
| GET | / | Public |
| GET | /api/health | Public |
| POST | /api/login | Public |
| GET | /api/users | Admin |
| POST | /api/users | Admin |

## Sécurité

- Mots de passe hachés avec bcrypt.
- Authentification JWT.
- Gestion des rôles et permissions.
- Variables confidentielles exclues de Git.

## État du projet

Prototype en cours de développement.
Utiliser uniquement des données fictives.
Les comptes de test ne sont pas inclus dans database.sql.
L'initialisation du premier administrateur reste à documenter.
