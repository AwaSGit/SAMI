# Contrat API effectivement implémenté — RC3 (contrat de base RC2 + extensions ci-dessous)

> **Référence de l’archive RC3 autonome, pas le contrat complet du backend intégré.** L’intégration Express expose les routes présentes dans [`backend/src/rc3-api.js`](../backend/src/rc3-api.js) ; plusieurs routes de cette spécification source ne sont pas encore raccordées. Voir [`RC3-INTEGRATION.md`](./RC3-INTEGRATION.md) pour les limites et le lancement.

**Correctif RC3.1 :** tout nouveau profil médical active le partage de la synthèse par défaut, sans case à cocher. Le patient peut le désactiver ; les profils préexistants conservent leur état. La consultation reste réservée aux professionnels connectés et validés, avec motif obligatoire.

Base : `/api`, JSON. Cookies HttpOnly, SameSite Strict (Secure en production). Les méthodes mutantes attendent `Content-Type: application/json`, y compris un corps `{}` pour les actions sans paramètres. Les autorisations sont évaluées côté serveur. Les paramètres `:id` sont les UUID. Les erreurs sont de forme `{ "error": "message" }`.

| Méthode | Route | Accès / entrée |
|---|---|---|
| GET | /health | Public : disponibilité, type de base |
| POST | /auth/register | Public : `role`, `first`, `last`, `email`, `password`, `accept`, `identity`, `medical`, `contacts`, `share` ou `professional` |
| POST | /auth/login | Public : `email`, `password` |
| GET | /auth/me | Session / null |
| POST | /auth/logout | Session |
| POST | /auth/password | Session : `current`, `password` |
| GET | /auth/sessions | Session : appareils et dates |
| DELETE | /auth/sessions/:id | Session : session propre |
| GET / POST | /profiles | Patient ou pro : liste / création (`identity`, `medical`, `contacts`, `share`) |
| GET / PATCH | /profiles/:id | Propriétaire : consultation / modification |
| GET | /profiles/:id/qr | Propriétaire : SVG QR |
| GET / PATCH | /profiles/:id/visibility | Propriétaire : `hidden` booléen |
| PATCH | /profiles/:id/share | Propriétaire : `mode` off/on/temporary, `minutes` 5/15/30/60 |
| POST | /profiles/:id/rotate | Propriétaire : remplace le jeton, conserve l’identifiant (60 jours ou exception) |
| GET | /profiles/:id/logs | Propriétaire : journal |
| POST | /professional/apply | Patient : `professional` |
| PATCH | /professional/profile | Pro : `first`, `last`, `professional` ; revérification |
| GET / POST | /professional/proofs | Pro : liste / dépôt (`filename`, `mime`, `content` base64) |
| GET | /proofs/:id | Pro propriétaire ou admin MFA : téléchargement privé |
| GET / PATCH | /professional/card | Pro : `hidden`, `enabled`, `rotate`, `photo` (objet fichier ou null) |
| GET | /professional/card/qr | Pro validé, carte active : SVG QR |
| GET | /verify/:token | Public : identité professionnelle validée uniquement |
| POST | /rescue/lookup | Pro validé avec MFA : `code`, `purpose`, partage patient actif ; synthèse d'urgence |
| POST | /rescue/details | Pro validé avec MFA : `profileId`, `purpose`, autorisation nominative active ; dossier complet |
| GET | /professional/history | Pro : journal d'accès sans données médicales |
| GET | /notifications | Session : notifications internes |
| POST | /contact-admin | Session : `message` |
| POST | /public/report | Public : `target`, `message` |
| GET / POST | /admin/mfa | Admin avec session : configuration / `code` TOTP |
| GET | /admin/professionals | Admin MFA : demandes |
| GET | /admin/professionals/:id/proofs | Admin MFA : justificatifs |
| PATCH | /admin/professionals/:id | Admin MFA : `status`, `verified`, `reason` |
| GET | /admin/logs | Admin MFA : journal |
| GET | /admin/messages | Admin MFA : messages et signalements |
| PATCH | /admin/messages/:id | Admin MFA : marquer traité |
| POST | /admin/invite | Super-admin MFA : `email`, retourne lien privé 24 h |
| POST | /admin/accept-invite | Public : `token`, `email`, `password`, invitation unique |

## Exemples

Patient : `identity = {"first":"Camille","last":"Test","birth":"1992-03-14","kind":"self"}`. `medical = {"blood":"A+","allergyStatus":"known","allergies":[{"substance":"Pénicilline","reaction":"Exemple fictif"}]}`. `contacts = [{"name":"Contact fictif","relationship":"Proche","phone":"0000000000"}]`.

Professionnel : `professional = {"profession":"Médecin fictif","rpps":"FICTIF-001","establishment":"Centre fictif","workEmail":"pro@example.test","country":"France"}`.

Décision admin : `{"status":"active","verified":true,"checkIdentity":true,"checkQualification":true,"checkProof":true}` ; au moins un justificatif doit avoir été déposé. Pour le refus : `{"status":"rejected","reason":"Justificatif à compléter"}`.

Consultation : `{"code":"KEMA-482","purpose":"Prise en charge fictive"}`. Le QR médical contient une URL `/#scan=...` ; le QR professionnel `/#verify=...`.

## Codes HTTP

200/201 succès ; 400 saisie invalide ; 401 session manquante ou identifiants invalides ; 403 accès interdit ; 404 ressource non accessible ; 409 conflit ; 413 taille dépassée ; 415 format invalide ; 429 limite de fréquence ; 500 erreur interne.

## Routes ajoutées RC3 (contrat de base RC2 + extensions ci-dessous)

| Méthode | Route | Accès / entrée |
|---|---|---|
| GET | /admin/overview?days=30 | Admin MFA : compteurs, série par jour, alertes |
| GET | /admin/export?format=pdf&days=30 | Admin MFA : PDF ou CSV agrégé |
| GET | /admin/audit?format=csv | Admin MFA : journal, CSV facultatif |
| GET | /admin/accounts | Admin MFA : comptes sans dossiers médicaux |
| PATCH | /admin/accounts/:id | Super-admin : action disable/enable/revoke, reason |
| PATCH | /admin/maintenance | Super-admin : enabled booléen |
| GET | /admin/review/:id | Admin MFA : checklist et notes |
| GET / POST | /tickets | Session : liste / category, target, subject, message |
| GET / PATCH | /tickets/:id | Auteur ou admin : action reply, close, reject, approve-rotation et message (décisions admin seulement) |
| GET | /profiles/:id/pdf | Propriétaire : carte PDF portefeuille |
| GET / PATCH | /profiles/:id/photo | Propriétaire : photo facultative |
| GET | /professional/card/pdf | Pro validé : carte PDF portefeuille |

Les compteurs de comptes sont globaux ; la période filtre les inscriptions, consultations et refus. Le journal RC2 couvre notamment les mutations, téléchargements de justificatifs et accès médicaux (le motif complet de consultation reste dans le journal médical). Les listes sont plafonnées ; pagination à ajouter pour le déploiement.

## Extensions RC3
Session obligatoire sauf routes publiques ; TOTP obligatoire pour professionnels et admins. Rôle admin spécialisé vérifié côté serveur. Les paramètres `days` acceptent 7/30/90/365/all/custom ; custom requiert `from` et `to` au format YYYY-MM-DD (fin incluse).

| Méthode | Route (préfixe /api) | Accès / entrée |
|---|---|---|
| GET / POST | /auth/mfa | Session : setup / code TOTP ou récupération |
| POST | /auth/recovery-codes | Session MFA : huit codes nouveaux, anciens invalidés |
| GET | /auth/export | Utilisateur : export JSON partiel |
| GET / POST / DELETE | /profiles/:id/delegates | Propriétaire : email, permission summary/detail ; suppression delegateId |
| GET | /delegated | Utilisateur : dossiers délégués en lecture seule |
| GET / POST | /profiles/:id/documents | Propriétaire : liste/dépôt fichier |
| GET | /profiles/:id/documents/:fileId | Propriétaire : téléchargement privé |
| GET / POST / DELETE | /profiles/:id/detail-grant | Propriétaire : professionalId, minutes ; suppression par UUID professionnel |
| POST | /rescue/details | Pro validé + partage actif + autorisation nominative : profileId, purpose |
| GET / POST | /tickets/:id/files | Auteur ou admin assistance/super : liste/dépôt fichier |
| GET | /tickets/:id/files/:fileId | Auteur ou admin assistance/super : fichier privé |
| PATCH | /tickets/:id | Actions supplémentaires : assign, in_progress, waiting, resolved, reopen, selon rôle |
| PATCH | /admin/professionals/:id/queue | Vérification/super : priority normal/urgent, assignedTo facultatif |
| POST | /admin/invite | Super : email, scope verification/support/audit |
| GET | /admin/overview | Admin : périodes, current, previous, delays, series |
| GET | /admin/export | Admin : mêmes paramètres de période + format pdf/csv |
| GET | /admin/audit | Audit/super : q, category, result, from, to, format=csv facultatif |

Fichiers : `{filename,mime,content}` (base64 sans préfixe data). PDF/PNG/JPEG max 1 875 000 octets ; photos 300 000 octets. Vérification de signature simple. Les identifiants courts sont normalisés ; le jeton QR reste sensible à la casse. Les listes sont bornées et les documents binaires ne sont pas inclus dans l'export JSON.

Les formulaires de dépôt affichent la taille maximale avant sélection : 1,875 Mo par document (1 875 000 octets), 300 Ko par photo (300 000 octets). Un dépassement est signalé immédiatement et bloque l’envoi ; le serveur contrôle également la taille et renvoie HTTP 413 avec la limite applicable. Le scanner d’images local ne transmet pas de fichier.
