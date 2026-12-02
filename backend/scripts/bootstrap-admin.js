"use strict";

const bcrypt = require("bcrypt");
const prisma = require("../src/prisma");
const { ask, askSecret, PromptError } = require("./console-prompts");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  const firstName = (await ask("Prénom : ")).trim();
  const lastName = (await ask("Nom : ")).trim();
  const email = (await ask("Adresse email : ")).trim().toLowerCase();
  if (!firstName || !lastName || !emailPattern.test(email)) {
    throw new PromptError("Prénom, nom ou adresse email invalide.");
  }

  const password = await askSecret("Mot de passe (12 à 128 caractères, saisie masquée) : ");
  const confirmation = await askSecret("Confirmez le mot de passe : ");
  if (password.length < 12 || password.length > 128) {
    throw new PromptError("Le mot de passe doit contenir entre 12 et 128 caractères.");
  }
  if (password !== confirmation) {
    throw new PromptError("Les mots de passe ne correspondent pas.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`LOCK TABLE public.users IN EXCLUSIVE MODE`;

    if (await tx.users.findFirst({ where: { role: "admin" }, select: { id: true } })) {
      throw new PromptError("Un compte administrateur existe déjà; création refusée.");
    }
    if (await tx.users.findUnique({ where: { email }, select: { id: true } })) {
      throw new PromptError("Cette adresse email est déjà utilisée.");
    }

    return tx.users.create({
      data: {
        first_name: firstName,
        last_name: lastName,
        email,
        password_hash: passwordHash,
        role: "admin",
      },
      select: { id: true, email: true },
    });
  });

  console.log(`Premier compte administrateur créé : ${admin.email}`);
  console.log("À la première connexion, configurez la double authentification.");
}

main()
  .catch((error) => {
    if (error instanceof PromptError) {
      console.error(error.message);
    } else {
      const code = typeof error.code === "string" ? ` (${error.code})` : "";
      console.error(`Échec technique lors de la création du compte${code}.`);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
