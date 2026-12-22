/**
 * Préparer les premières CGU et confirmer l'adresse par le véritable lien SMTP.
 * Les seules lectures hors du site concernent la boîte Mailpit de cette pile.
 * Les cookies, jetons CSRF et accords sont gérés par l'application.
 */
import { randomBytes } from "node:crypto";
import { expect } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

const mailbox = "http://mailpit:8025/api/v1";
const version = "E2E-1";
const email = "cavaliere@example.com";

/** Une connexion réussie doit conduire au carnet, quel que soit le rôle. */
async function login(page: Page, address: string, password: string) {
  await page.getByLabel("Adresse email").fill(address);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Mes chevaux" })).toBeVisible();
}

/** Le compte opérateur a été créé sans CGU. Publier depuis l'interface d'administration. */
export async function publishTerms(page: Page) {
  const password = process.env.CRIN_E2E_ADMIN_PASSWORD;
  if (!password) throw new Error("Utilisez le lanceur du backend avec --e2e.");

  await page.goto("/connexion");
  await login(page, "admin@example.com", password);
  await page.goto("/admin/cgu");
  await page.getByRole("button", { name: "Créer une version" }).click();
  const dialog = page.getByRole("dialog", { name: "Créer une version" });
  await dialog.getByLabel("Numéro de version").fill(version);
  await dialog.getByLabel("Résumé des changements").fill("Première publication de test");
  await dialog.getByLabel("Texte des CGU").fill("Conditions fictives du carnet de test.");
  await dialog.getByRole("button", { name: "Enregistrer le brouillon" }).click();

  // La saisie précède une seconde confirmation portant sur la révision sauvegardée.
  await page.getByRole("checkbox", { name: /J’ai vérifié le texte/ }).check();
  await page.getByRole("button", { name: "Publier les CGU" }).click();
  await expect(page.getByRole("link", { name: `Version ${version}` })).toBeVisible();
}

type MailSummary = { ID: string; To: { Address: string }[] };

/** Attendre la livraison asynchrone, sans ouvrir un message destiné à un autre compte. */
async function verificationLink(request: APIRequestContext, origin: string) {
  let messageID: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(`${mailbox}/messages`);
        expect(response.status()).toBe(200);
        const { messages }: { messages: MailSummary[] } = await response.json();
        messageID = messages.find((item) => item.To.some(({ Address }) => Address === email))?.ID;
        return Boolean(messageID);
      },
      { message: "Mailpit doit recevoir le lien de confirmation", timeout: 15_000 },
    )
    .toBe(true);

  // L'URL est dans la partie texte du MIME. La vérifier en entier avant la
  // navigation évite de corriger accidentellement une mauvaise origine ou de
  // communiquer le jeton à un autre hôte. Ne pas afficher le contenu du mail.
  const response = await request.get(`${mailbox}/message/${messageID}`);
  expect(response.status()).toBe(200);
  const { Text }: { Text: string } = await response.json();
  const prefix = `${origin}/verifier-email#token=`;
  const link = Text.split(/\r?\n/).find((line) => line.startsWith(prefix));
  if (!link || !/^[A-Za-z0-9_-]{43}$/.test(link.slice(prefix.length))) {
    throw new Error("Le lien reçu ne correspond pas à la page locale de confirmation.");
  }
  return link;
}

/** Demander le lien, accepter la version publiée puis se connecter explicitement. */
export async function register(page: Page, request: APIRequestContext) {
  const password = randomBytes(24).toString("base64url");
  await page.goto("/inscription");
  await page.getByLabel("Adresse email").fill(email);
  await page.getByRole("button", { name: "Recevoir le lien" }).click();
  await expect(page.getByRole("heading", { name: "Consultez votre boîte email." })).toBeVisible();

  const origin = new URL(page.url()).origin;
  const link = await verificationLink(request, origin);
  // Une erreur de navigation Playwright recopie normalement l'URL complète.
  // Ne pas exposer le fragment dans le diagnostic, même pour un compte fictif.
  try {
    await page.goto(link);
  } catch {
    throw new Error("Impossible d’ouvrir le lien de confirmation reçu dans Mailpit.");
  }
  // L'application conserve la preuve en mémoire et retire le fragment de l'historique.
  await expect.poll(() => page.url() === `${origin}/verifier-email`).toBe(true);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByLabel("Confirmer le mot de passe", { exact: true }).fill(password);
  const confirm = page.getByRole("button", { name: "Confirmer mon compte" });
  const agreement = page.getByRole("checkbox", { name: /J’accepte les conditions/ });
  await expect(agreement).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  await agreement.check();
  await confirm.click();
  await expect(page.getByRole("heading", { name: "Votre email est vérifié." })).toBeVisible();
  await page.getByRole("link", { name: "Se connecter", exact: true }).click();
  await login(page, email, password);

  // Une nouvelle lecture doit retrouver la preuve enregistrée, indépendamment
  // de l'état du formulaire de confirmation qui vient d'être démonté.
  await page.goto("/mon-compte/cgu");
  await expect(page.getByRole("link", { name: `CGU version ${version}` })).toBeVisible();
  await page.getByRole("link", { name: "Mes chevaux" }).click();
}
