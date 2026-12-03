# RC3.3 — Correction du partage et du scanner

Le scan de la synthèse ne nécessite plus de grant nominatif. Le professionnel doit être validé, connecté avec MFA, fournir un motif et le partage patient doit être actif. Les refus et succès restent journalisés. Les détails nécessitent toujours un grant nominatif. Les durées sont affichées en minutes et la révocation transmet désormais le public_id attendu. Aucun changement de base, aucun changement des préférences existantes (off reste off), aucune migration. Le correctif inscription est conservé.

Avant fusion, tester sur données fictives : patient on sans grant, QR valide et identifiant court (succès), off et temporaire expiré (refus), professionnel non validé et sans MFA (refus), QR révoqué (refus), motif vide (refus), détails sans grant (refus), grant valide puis révoqué, journal et inscription groupe inconnu. Tests réels non exécutés lors de la préparation.
