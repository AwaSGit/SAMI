Oui ! Voici le récapitulatif technique de tout ce qu'on a réalisé jusqu'à maintenant pour SAMI, avec les clés, les identifiants, les configurations et les routes API. Tu pourras t'en servir comme référence pendant le développement.

# **SAMI — Récapitulatif technique V1**

## **1. Technologies utilisées**

| Technologie          | Utilité                        | État    |
| -------------------- | ------------------------------ | ------- |
| Visual Studio Code   | Développement                  | ✅       |
| Node.js              | Exécution du backend           | ✅       |
| Express.js           | Création des routes API        | ✅       |
| PostgreSQL           | Base de données                | ✅       |
| pgAdmin              | Gestion de la BDD              | ✅       |
| Prisma ORM           | Communication avec PostgreSQL  | ✅       |
| bcrypt               | Hachage des mots de passe      | ✅       |
| JSON Web Token (JWT) | Authentification               | ✅       |
| dotenv               | Variables d'environnement      | ✅       |
| CORS                 | Communication frontend/backend | ✅       |
| Postman              | Tests API                      | ✅       |
| Git                  | Gestion des versions           | ✅       |
| GitHub               | Travail collaboratif           | ✅       |
| React + Vite         | Frontend prévu                 | À faire |

## **2. Informations générales du projet**

| Information             | Valeur                                                                 |
| ----------------------- | ---------------------------------------------------------------------- |
| Nom du projet           | SAMI                                                                   |
| Signification           | Système d'Accès Médical Instantané                                     |
| Dépôt GitHub            | [AwaSGit/SAMI](https://github.com/AwaSGit/SAMI?utm_source=chatgpt.com) |
| Branche principale      | `main`                                                                 |
| Commit backend          | `bae3255`                                                              |
| Serveur local           | `http://localhost:5000`                                                |
| Port backend            | `5000`                                                                 |
| Port PostgreSQL         | `5432`                                                                 |
| Utilisateur PostgreSQL  | `postgres`                                                             |
| Type d'identifiant      | UUID                                                                   |
| Format des échanges API | JSON                                                                   |

**Emplacement du projet sur ton ordinateur :**

```
C:\Users\Utilisateur\Documents\Projetsweb\SAMI
```

## **3. Architecture actuelle du projet**

&#x20;**SAMI/**

&#x20;.gitignore

&#x20;README.md

&#x20;**backend/**

&#x20;.env Privé

&#x20;.env.example

&#x20;.gitignore

&#x20;database.sql

&#x20;package.json

&#x20;package-lock.json

&#x20;prisma.config.ts

&#x20;node_modules/ Local

&#x20;prisma/

&#x20;schema.prisma

&#x20;src/

&#x20;server.js

&#x20;prisma.js

&#x20;middlewares/

&#x20;auth.middleware.js

&#x20;role.middleware.js

&#x20;frontend/ À initialiser

## **4. Les clés et variables d'environnement**

### **Fichier&#x20;**`.env`

C'est ton fichier confidentiel. Il contient les véritables informations de connexion.

| Variable         | Utilité                             |
| ---------------- | ----------------------------------- |
| `DATABASE_URL`   | Connexion à PostgreSQL              |
| `JWT_SECRET`     | Clé secrète de signature des tokens |
| `JWT_EXPIRES_IN` | Durée de validité du token          |
| `PORT`           | Port du serveur                     |

### **Fichier&#x20;**`.env.example`

C'est le fichier partagé sur GitHub pour tes collègues.

```
DATABASE_URL="postgresql://UTILISATEUR:MOT_DE_PASSE@localhost:5432/sami"
JWT_SECRET="REMPLACER_PAR_UNE_CLE_SECRETE"
JWT_EXPIRES_IN=1h
PORT=5000
```

### **Génération d'une clé JWT**

La commande que nous avons utilisée :

```
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

| Caractéristique          | Configuration  |
| ------------------------ | -------------- |
| Taille de la clé générée | 64 octets      |
| Format                   | Hexadécimal    |
| Longueur                 | 128 caractères |
| Algorithme JWT           | HS256          |
| Expiration du token      | 1 heure        |

Je ne reproduis pas ta véritable clé JWT ni ton mot de passe PostgreSQL dans ce récapitulatif. Ils doivent rester dans ton `.env` local.

**Attention :** ton export PostgreSQL a été effectué avec le nom `SAMI` en majuscules, alors que ton `.env.example` indique `sami`. Il faudra harmoniser le nom utilisé lors de l'installation.

## **5. Base de données PostgreSQL**

Nous avons créé **9 tables**.

| Table                   | Fonction                        |
| ----------------------- | ------------------------------- |
| `users`                 | Comptes utilisateurs            |
| `medical_profiles`      | Dossiers médicaux               |
| `emergency_contacts`    | Contacts d'urgence              |
| `professionals`         | Profils des soignants           |
| `qr_codes`              | QR codes médicaux               |
| `access_grants`         | Autorisations d'accès           |
| `access_logs`           | Historique des consultations    |
| `invitations`           | Invitations à créer un compte   |
| `legal_representatives` | Représentants légaux et aidants |

### **Les clés primaires et étrangères**

Une clé primaire (PK) identifie un enregistrement de manière unique. Une clé étrangère (FK) permet de relier deux tables.

| Table                   | Clé primaire | Clés étrangères                                            |
| ----------------------- | ------------ | ---------------------------------------------------------- |
| `users`                 | `id`         | Aucune                                                     |
| `medical_profiles`      | `id`         | `user_id`                                                  |
| `emergency_contacts`    | `id`         | `user_id`                                                  |
| `professionals`         | `id`         | `user_id`                                                  |
| `qr_codes`              | `id`         | `medical_profile_id`                                       |
| `access_grants`         | `id`         | `medical_profile_id`, `professional_id`                    |
| `access_logs`           | `id`         | `medical_profile_id`, `professional_id`, `access_grant_id` |
| `invitations`           | `id`         | `invited_by`                                               |
| `legal_representatives` | `id`         | `representative_user_id`, `represented_user_id`            |

### **Schéma des relations**

Relations entre les neuf tables de SAMI.

## **6. Les routes API déjà développées**

Adresse principale : `http://localhost:5000`

| Méthode | Route         | Fonction                  | Autorisation |
| ------- | ------------- | ------------------------- | ------------ |
| GET     | `/`           | Accueil du serveur        | Public       |
| GET     | `/api/health` | Vérification de la BDD    | Public       |
| GET     | `/api/users`  | Liste des utilisateurs    | Admin        |
| POST    | `/api/users`  | Création d'un utilisateur | Admin        |
| POST    | `/api/login`  | Connexion                 | Public       |

Ces cinq routes ont été mises en place. La prochaine, `/api/me`, n'a pas encore été ajoutée.

## **7. Authentification et sécurité**

Voici le fonctionnement que nous avons développé.

**Utilisateur**

Email + mot de passe

**POST /api/login**

Recherche dans PostgreSQL

**bcrypt.compare()**

Vérification du mot de passe

**Génération du token JWT**

Identifiant + rôle + expiration

**auth.middleware.js**

Vérification du token

**role.middleware.js**

Vérification des permissions

**Accès à la route protégée**

### **Règles de sécurité actuellement intégrées**

| Règle                             | Configuration    |
| --------------------------------- | ---------------- |
| Longueur minimale du mot de passe | 8 caractères     |
| Hachage                           | bcrypt           |
| Facteur de coût bcrypt            | 12               |
| Email unique                      | Oui              |
| Mot de passe renvoyé par l'API    | Non              |
| Authentification                  | Bearer Token     |
| Contrôle des rôles                | Middleware       |
| Création des comptes              | Admin uniquement |
| Protection du `.env` dans Git     | Oui              |

## **8. Comptes de test**

Nous avons créé des comptes fictifs pour tester les permissions.

| Compte       | Email              | Rôle  |
| ------------ | ------------------ | ----- |
| Marie Dupont | `marie@sami.local` | user  |
| Admin SAMI   | `admin@sami.local` | admin |
| Lucas Martin | `lucas@sami.local` | user  |

Les mots de passe ne sont pas reproduits ici. Ces comptes sont destinés uniquement aux tests locaux et ne sont pas inclus dans l'export SQL partagé.

## **9. Tests Postman effectués**

| Test                                    | Résultat |
| --------------------------------------- | -------- |
| Connexion à PostgreSQL                  | ✅ Réussi |
| Disponibilité du serveur                | ✅ Réussi |
| Connexion utilisateur                   | ✅ 200    |
| Création d'un utilisateur par un admin  | ✅ 201    |
| Consultation sans token                 | ✅ 401    |
| Consultation avec un utilisateur normal | ✅ 403    |
| Consultation avec un administrateur     | ✅ 200    |
| Création sans token                     | ✅ 401    |
| Création par un utilisateur normal      | ✅ 403    |

### **Codes HTTP à retenir**

| Code | Signification                          |
| ---- | -------------------------------------- |
| 200  | Succès                                 |
| 201  | Création réussie                       |
| 400  | Requête incorrecte                     |
| 401  | Authentification manquante ou invalide |
| 403  | Accès interdit                         |
| 404  | Ressource introuvable                  |
| 409  | Conflit ou doublon                     |
| 500  | Erreur du serveur                      |

## **10. Les commandes importantes**

| Commande                  | Utilité                           |
| ------------------------- | --------------------------------- |
| `npm install`             | Installer les dépendances         |
| `npx.cmd prisma db pull`  | Récupérer la structure PostgreSQL |
| `npx.cmd prisma generate` | Générer le client Prisma          |
| `node src/server.js`      | Démarrer le backend               |
| `git status`              | Vérifier les modifications        |
| `git add .`               | Préparer les modifications        |
| `git commit -m "message"` | Enregistrer les modifications     |
| `git push origin main`    | Envoyer sur GitHub                |
| `git pull origin main`    | Récupérer les modifications       |
| `git clone URL`           | Récupérer le projet               |

## **11. Ce qu'il reste pour notre version basique**

**Checklist MVP**

0/13

Récupération du profil connecté — GET /api/me

Modification du profil utilisateur

Création du dossier médical

Modification du dossier médical

Gestion des contacts d'urgence

Génération du QR code sécurisé

Validation des professionnels

Vérification du QR code après un scan

Consultation médicale autorisée

Historique des consultations

Initialisation du premier admin chez les collègues

Tests de sécurité

Connexion avec le frontend

**Notre point de sauvegarde actuel :** le socle technique du backend est opérationnel et publié sur GitHub. Les tables existent, mais les fonctionnalités médicales restent à programmer. La sécurité actuelle est celle d'un prototype, pas d'une application médicale prête pour la production.

Ce récapitulatif repose sur notre travail précédent et les résultats de tes tests, sans nouvel audit intégral du dépôt.

Je te conseille de conserver ce récapitulatif dans un fichier `DOCUMENTATION_TECHNIQUE.md` à la racine de SAMI, pour que tes collègues disposent également de toutes ces informations. Ensuite, nous reprendrons avec la route `/api/me`.