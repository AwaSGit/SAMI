"use strict";

const bcrypt = require("bcrypt");
const prisma = require("../src/prisma");
const { ask, askSecret, PromptError } = require("./console-prompts");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  const email = (await ask("Adresse email du compte administrateur : "))
    .trim()
    .toLowerCase();
  if (!emailPattern.test(email)) {
    throw new PromptError("Adresse email invalide.");
  }

  const existing = await prisma.users.findUnique({
    where: { email },
    select: { id: true, role: true, email: true },
  });
  if (!existing || existing.role !== "admin") {
    throw new PromptError("Aucun compte administrateur trouvé pour cette adresse.");
  }

  console.log(`Compte ciblé : ${existing.email}`);
  console.log("Cette opération changera son mot de passe, révoquera ses sessions");
  console.log("et effacera sa MFA et ses codes de récupération pour les reconfigurer.");
  if ((await ask("Tapez RESET pour confirmer : ")).trim() !== "RESET") {
    throw new PromptError("Réinitialisation annulée.");
  }

  const password = await askSecret("Nouveau mot de passe (12 à 128 caractères, saisie masquée) : ");
  const confirmation = await askSecret("Confirmez le mot de passe : ");
  if (password.length < 12 || password.length > 128) {
    throw new PromptError("Le mot de passe doit contenir entre 12 et 128 caractères.");
  }
  if (password !== confirmation) {
    throw new PromptError("Les mots de passe ne correspondent pas.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`LOCK TABLE public.users IN EXCLUSIVE MODE`;
    const admin = await tx.users.findUnique({
      where: { email },
      select: { id: true, role: true },
    });
    if (!admin || admin.role !== "admin") {
      throw new PromptError("Le compte n’est plus administrateur; réinitialisation refusée.");
    }

    await tx.users.update({
      where: { id: admin.id },
      data: { password_hash: passwordHash },
    });
    await tx.auth_sessions.updateMany({
      where: { user_id: admin.id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    await tx.user_totp.deleteMany({ where: { user_id: admin.id } });
    await tx.user_recovery_codes.deleteMany({ where: { user_id: admin.id } });
  });

  console.log("Mot de passe réinitialisé; toutes les sessions ont été révoquées.");
  console.log("Connectez-vous sur /admin et configurez à nouveau la double authentification.");
}

main()
  .catch((error) => {
    if (error instanceof PromptError) {
      console.error(error.message);
    } else {
      const code = typeof error.code === "string" ? ` (${error.code})` : "";
      console.error(`Échec technique de la réinitialisation${code}.`);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
