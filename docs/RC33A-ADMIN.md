# SAMI RC3.3A — Administration sans migration

Base : main 1225b0a. Le correctif ajoute des routes GET seulement, sans modification de Prisma, du SQL, des variables, des QR ni des comptes. Connexion avec le compte admin existant et sa MFA. Six menus : tableau de bord (périodes et comparaison, CSV, PDF par impression), utilisateurs (recherche et lecture), demandes (existant), journal des consultations (filtrage et CSV de la page, sans motif libre ni identité patient), messages (existant), sécurité (indicateurs et gestion de ses propres sessions). Les quatre rôles spécialisés, promotion super-admin, tickets complets, maintenance et audit administratif exhaustif ne sont pas inclus. Aucune modification de la base Neon requise.

## Validation avant fusion

Sur un clone séparé et une base fictive isolée : `cd backend`, `npm ci`, `npx prisma generate`, `node --test`. Vérifier `node --check src/admin-readonly.js`, `node --check src/rc3-api.js`, `node --check ../frontend/app.js`. Démarrer `node src/server.js`. Vérifier les accès sans connexion, patient, professionnel, admin sans MFA, admin avec MFA ; toutes les routes ajoutées refusent les accès non autorisés. Vérifier les comptes existants, les QR, la validation professionnelle, les messages et les six menus sur ordinateur et téléphone. Les tests isolés des cinq handlers avec doubles Prisma ont réussi lors de la préparation ; les tests Node/Express/PostgreSQL et navigateur restent à exécuter. Ne pas utiliser de données réelles.

## Déploiement après validation

Vérifier la branche suivie par Render et le commit avant fusion. Redéployer le commit fusionné, sans migration, sans modifier DATABASE_URL ni JWT_SECRET. Actualiser le navigateur puis ouvrir /admin et utiliser le compte existant. En cas de problème, revenir au déploiement précédent dans Render (ou annuler le commit par revert) sans changer la base. Ne jamais utiliser prisma migrate reset ou db push sur la base de démo existante.
