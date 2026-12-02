# Intégration de SAMI RC3

## Architecture

La branche `integration-rc3` sert l’unique frontend RC3 depuis `frontend/`, avec le backend Express existant (`backend/src/server.js`). Les appels restent sur la même origine et sont traités par `backend/src/rc3-api.js`. PostgreSQL/Prisma reste la seule base de l’application ; le backend historique et ses routes sont conservés.

La spécification RC3 d’origine est conservée dans [`API.md`](./API.md), avec un avertissement : elle décrit le serveur source autonome et certaines de ses routes ne sont pas raccordées dans l’intégration.

## Base de données

Les ajouts Prisma et leur migration SQL sont dans :

- `backend/prisma/schema.prisma`
- `backend/migrations/20261202_rc3_additive.sql`
- `backend/migrations/20261202_rc31_share_default.sql`
- `backend/migrations/20261202_rc32_contact_messages.sql`

Ces migrations sont additives et ne sont pas exécutées automatiquement. La migration RC3 ajoute des colonnes/tables et des index. La migration RC3.1 change le défaut du partage pour les nouveaux profils uniquement ; elle ne met pas à jour les profils existants. La migration RC3.2 ajoute uniquement le stockage des messages « Contacter l’administration ». Vérifiez si elles ont déjà été appliquées avant de les exécuter. Ne les lancez que sur une base de développement isolée et sauvegardée, jamais sur la base de l’équipe ou de production sans validation et procédure de restauration vérifiée.

Le formulaire « Contacter l’administration » enregistre un message dans `contact_messages`, visible depuis le bouton « Messages de contact » de l’espace administrateur. Il peut envoyer à l’adresse du compte un accusé de réception générique via Resend ; le contenu du message n’est jamais inclus dans l’e-mail. Sans configuration valide, le message reste enregistré et l’interface indique que l’accusé n’a pas été envoyé. Ne saisissez pas de données médicales dans ce formulaire.

Pour activer l’envoi, configurez `RESEND_API_KEY` et `RESEND_FROM_EMAIL` dans l’environnement local (`backend/.env`, non suivi par Git) ou dans les variables secrètes de l’hébergeur. `RESEND_FROM_EMAIL` doit utiliser un expéditeur vérifié dans Resend. Ne partagez et ne commitez jamais la clé API.

Exemple PowerShell, après avoir configuré localement `DATABASE_URL` pour la base de développement visée :

```powershell
Set-Location .\backend
npx prisma db execute --file .\migrations\20261202_rc3_additive.sql
npx prisma db execute --file .\migrations\20261202_rc31_share_default.sql
npx prisma db execute --file .\migrations\20261202_rc32_contact_messages.sql
npx prisma generate
node .\src\server.js
```

Le serveur écoute sur `http://127.0.0.1:5000` par défaut. La racine sert le frontend, et `/api` sert les API historiques et RC3. Ne copiez pas de secrets dans les commandes, les fichiers suivis par Git ou les journaux.

## Premier compte administrateur

L’inscription publique ne permet pas de choisir le rôle administrateur. Pour créer le tout premier compte d’une base de développement, vérifiez d’abord que `DATABASE_URL` vise bien cette base, puis lancez depuis `backend/` :

```powershell
node .\scripts\bootstrap-admin.js
```

Le script refuse de créer un second administrateur ou de réutiliser une adresse déjà présente. Il demande les identifiants dans le terminal ; la saisie du mot de passe est masquée et celui-ci n’est ni affiché ni enregistré dans le code. Connectez-vous ensuite sur `/admin` et configurez la double authentification obligatoire.

Si le compte admin existe déjà mais que son mot de passe est inconnu, la réinitialisation locale cible une adresse admin précise et demande une confirmation explicite :

```powershell
node .\scripts\reset-admin-password.js
```

Cette opération change le mot de passe, révoque les sessions, efface la MFA et les codes de récupération actuels, puis impose de reconfigurer la MFA à la prochaine connexion. Utilisez-la uniquement sur une base de développement que vous administrez.

## Parcours principaux implémentés

- Inscription et connexion, sessions cookie HttpOnly révocables et compatibilité avec les JWT historiques.
- Profil médical, carte et QR patient, masquage/rotation du QR. Les nouveaux profils partagent la synthèse par défaut ; un patient peut couper ce partage à tout moment. Les profils déjà existants gardent leur réglage.
- Validation professionnelle, justificatifs privés, carte professionnelle et QR distinct.
- Scan caméra (HTTPS ou localhost), image QR ou saisie manuelle ; synthèse d’urgence et journalisation.
- Consultation complémentaire conditionnée par un partage actif et une autorisation nominative temporaire ; révocation.
- MFA TOTP et codes de récupération pour les rôles privilégiés, gestion des sessions et déconnexion.

Les identifiants de test doivent être fictifs. L’activation d’une carte professionnelle reste conditionnée à la décision administrative via l’API ; l’interface n’accorde pas cette validation.

## Vérifications et limites

- Les 2 tests du prototype autonome RC3 ont réussi avant son retrait, mais ne constituent pas un test de l’intégration Express/PostgreSQL.
- Aucune base n’a été connectée, aucune migration exécutée et aucun parcours intégré de bout en bout n’a été testé contre PostgreSQL.
- Prisma validate/generate, les vérifications de syntaxe, les tests HTTP du frontend servi et `git diff --check` ont réussi.
- La caméra sur appareil physique, les certificats TLS, le déploiement public, les sauvegardes et la restauration n’ont pas été testés.
- Les routes de génération PDF et plusieurs fonctions non prioritaires de RC3 ne sont pas présentes dans l’API intégrée et ne sont donc pas exposées par les écrans principaux.

## HTTPS

En local, les navigateurs acceptent généralement `localhost` pour la caméra. Le serveur peut terminer TLS directement avec `TLS_CERT` et `TLS_KEY`. Derrière un proxy HTTPS de confiance, configurez `NODE_ENV=production`, `HOST=0.0.0.0` et `TRUST_PROXY=1`; le proxy termine TLS et Express ne fait confiance qu’à un seul saut. N’activez `TRUST_PROXY=1` que lorsque l’accès public passe par ce proxy.

### Démo gratuite Render + Neon

Cette configuration est destinée à une démonstration avec des données fictives uniquement :

- Render héberge le backend Express et sert aussi le frontend. Laissez le répertoire racine vide/par défaut (racine du dépôt) afin que `frontend/` soit accessible. Commandes : `cd backend && npm ci --include=dev && npx prisma generate` pour le build, puis `cd backend && node src/server.js` pour le démarrage. Configurez `DATABASE_URL` avant le premier build, car Prisma la lit depuis `prisma.config.ts`.
- Dans Render, configurez `NODE_ENV=production`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, une clé `JWT_SECRET` aléatoire et forte, l’URL `DATABASE_URL` de Neon, ainsi que `RESEND_API_KEY` et `RESEND_FROM_EMAIL` si l’accusé Resend est activé. Render fournit `PORT`. Ne configurez pas `TLS_CERT`/`TLS_KEY` pour le proxy Render.
- Créez une base Neon distincte pour la démo. Ne réutilisez pas l’URL PostgreSQL locale ou celle de l’équipe. Pour initialiser uniquement une base Neon vide, ajoutez sa chaîne de connexion à `NEON_DEMO_DATABASE_URL` dans `backend/.env` sans remplacer `DATABASE_URL`, puis exécutez depuis `backend/` : `node .\scripts\init-neon-demo-db.js --confirm-empty-sami-demo`. Le script refuse les hôtes non-Neon et les schémas publics non vides; il applique la base et les migrations dans une transaction et ne copie aucune donnée. Il n’a pas encore été exécuté sur le projet Neon.
- Les services gratuits peuvent s’endormir et ralentir la première requête; le système de fichiers du service Render est éphémère. Neon Free conserve les données selon les limites de son offre, mais son calcul se met en veille. Cette configuration n’est pas adaptée à des données médicales réelles ni à un service avec disponibilité garantie.

Aucun hébergement public n’a encore été créé. Les changements doivent être commités et publiés sur `integration-rc3` avant que Render puisse les déployer.

RC3 est une version de recette, pas un service médical certifié. Ne l’utilisez pas avec des données de santé réelles avant les validations sécurité, légales, conformité, exploitation et sauvegarde nécessaires.
