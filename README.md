# SAMI

SAMI facilite l’accès aux informations médicales essentielles en situation d’urgence. Le projet utilise Express, PostgreSQL, Prisma, JWT et bcrypt.

## Frontend RC3

Le frontend RC3 est dans [`frontend/`](./frontend/) et servi par l’unique backend Express existant. PostgreSQL reste la base de données ; il n’y a pas de serveur RC3 autonome à lancer.

Le backend intégré nécessite les migrations manuelles [`20261202_rc3_additive.sql`](./backend/migrations/20261202_rc3_additive.sql) puis [`20261202_rc31_share_default.sql`](./backend/migrations/20261202_rc31_share_default.sql). Elles n’ont pas été appliquées ici. La seconde change seulement la valeur par défaut des nouveaux profils ; elle ne modifie pas les profils existants. Testez-les sur une base PostgreSQL de développement sauvegardée, jamais sur la base de l’équipe sans validation préalable.

### Lancement local

1. Configurez les variables du backend dans un fichier `.env` local, avec `DATABASE_URL` pointant vers une base PostgreSQL de développement et un `JWT_SECRET` robuste. Ne partagez et ne versionnez pas ces valeurs.
2. Depuis PowerShell, appliquez la migration RC3 de base si elle n’a pas déjà été appliquée, puis la migration RC3.1, uniquement sur cette base de développement après vérification et sauvegarde :

   ```powershell
   Set-Location .\backend
   npx prisma db execute --file .\migrations\20261202_rc3_additive.sql
   npx prisma db execute --file .\migrations\20261202_rc31_share_default.sql
   ```

3. Générez le client Prisma et démarrez l’API :

   ```powershell
   npx prisma generate
   node .\src\server.js
   ```

Le serveur écoute sur `http://127.0.0.1:5000` par défaut. L’interface et l’API partagent la même origine.

### HTTPS et déploiement

Pour terminer TLS directement dans Node, définissez `TLS_CERT` et `TLS_KEY` vers des certificats valides et `NODE_ENV=production`. Derrière un proxy HTTPS de confiance (par exemple Render), définissez plutôt `TRUST_PROXY=1` et `HOST=0.0.0.0`; le proxy termine TLS et Express fait confiance à un seul saut. Aucune infrastructure publique ni procédure de déploiement n’a été configurée ou testée. Ne déployez pas avec des données médicales réelles avant une revue indépendante de sécurité, conformité, sauvegarde et restauration.

## Tests et limites connues

- Les 2 tests du prototype autonome RC3 ont réussi avant le nettoyage, mais ils ne valident pas l’intégration Express/PostgreSQL et leur serveur SQLite n’est pas conservé.
- Aucune migration n’a été exécutée sur une base. Les parcours intégrés nécessitent une base PostgreSQL de test et n’ont pas encore fait l’objet de tests d’intégration de bout en bout.
- Les nouveaux dossiers activent le partage de la synthèse par défaut ; les profils déjà présents gardent leur réglage. Le patient peut désactiver le partage dans Confidentialité.
- Le frontend ne présente pas les contrôles d’interface dont les routes backend ne sont pas prises en charge. La génération PDF et l’hébergement réel ne sont pas inclus.
- Utilisez exclusivement des données fictives.
