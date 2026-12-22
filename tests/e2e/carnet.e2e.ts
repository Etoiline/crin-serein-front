/**
 * Suivre un carnet de l'ouverture des inscriptions à la fermeture de session.
 * Les étapes dépendent volontairement des mêmes données. Un seul test garde
 * ce parcours autonome, même si les contrôles HTTP sont lancés séparément.
 */
import { expect, test } from "@playwright/test";
import { publishTerms, register } from "./compte";

test("ouvrir les inscriptions, remplir un carnet et se déconnecter", async ({
  browser,
  page,
  request,
  baseURL,
}) => {
  await test.step("Publier les premières CGU dans une session indépendante", async () => {
    await page.goto("/inscription");
    await expect(page.getByRole("heading", { name: "Inscriptions indisponibles" })).toBeVisible();
    // Un contexte distinct empêche le compte ordinaire de récupérer le cookie
    // de l'administrateur, même quand les deux pages utilisent la même origine.
    const admin = await browser.newPage({ baseURL });
    try {
      await publishTerms(admin);
    } finally {
      await admin.close();
    }
  });

  await test.step("Confirmer l’email, accepter les CGU et se connecter", async () => {
    await register(page, request);
    await expect(page.getByRole("link", { name: "Administration" })).toHaveCount(0);
  });

  const horse = "Étoile du matin";
  await test.step("Créer un cheval et modifier sa fiche", async () => {
    await page.getByRole("button", { name: "Ajouter un cheval" }).click();
    const dialog = page.getByRole("dialog", { name: "Ajouter un cheval" });
    await dialog.getByLabel("Nom du cheval").fill("Étoile");
    await dialog.getByRole("button", { name: "Ajouter ce cheval" }).click();
    await expect(page.getByRole("heading", { name: "Étoile", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Modifier la fiche" }).click();
    await page.getByLabel("Nom du cheval").fill(horse);
    await page.getByRole("button", { name: "Enregistrer les modifications" }).click();
    await expect(page.getByRole("heading", { name: horse })).toBeVisible();

    // Recharger la route profonde force Caddy à servir index.html, React à
    // restaurer la session et l'API à relire le cheval enregistré en base.
    await page.reload();
    await expect(page.getByRole("heading", { name: horse })).toBeVisible();
  });

  await test.step("Ajouter un soin puis relire l’historique", async () => {
    await page.getByRole("tab", { name: "Soins" }).click();
    await page.getByRole("button", { name: "Ajouter un soin" }).click();
    const dialog = page.getByRole("dialog", { name: "Ajouter un soin" });
    await dialog.getByLabel("Type de soin").selectOption({ label: "Dentiste" });
    const date = await dialog.getByLabel("Date du soin").inputValue();
    await dialog.getByRole("button", { name: "Enregistrer le soin" }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    const history = page.getByRole("list", { name: "Historique des soins" });
    const care = history.getByRole("link", { name: /Voir le soin Dentiste/ });
    await expect(care).toHaveAccessibleName(/pour Étoile du matin/);
    await expect(care.locator("time")).toHaveAttribute("datetime", date);
  });

  await test.step("Enregistrer un rappel ponctuel lié au même cheval", async () => {
    await page.getByRole("tab", { name: "Rappels" }).click();
    await page.getByRole("button", { name: "Ajouter un rappel" }).click();
    const dialog = page.getByRole("dialog", { name: "Ajouter un rappel" });
    await dialog.getByRole("radio", { name: "Ponctuel" }).check();
    await dialog.getByLabel("Type de soin").selectOption({ label: "Vaccin" });
    // Une échéance future évite que la validité du scénario dépende du jour
    // d'exécution ou du changement de mois et d'année.
    const nextWeek = new Date();
    nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
    const due = nextWeek.toISOString().slice(0, 10);
    await dialog.getByLabel("Date du prochain soin").fill(due);
    await dialog.getByRole("button", { name: "Enregistrer le rappel" }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    const reminder = page.getByRole("button", { name: `Modifier le rappel Vaccin de ${horse}` });
    await expect(reminder.locator("time")).toHaveAttribute("datetime", due);
  });

  await test.step("Refuser une déconnexion sans preuve CSRF", async () => {
    // page.request partage le cookie de la page. Envoyer la bonne origine
    // et du JSON pour que seul le jeton du formulaire manque à cette requête.
    const refused = await page.request.post("/api/auth/logout", {
      headers: { Origin: new URL(page.url()).origin },
      data: {},
    });
    expect(refused.status()).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "csrf_failed" } });
    expect((await page.request.get("/api/auth/me")).status()).toBe(200);
  });

  await test.step("Fermer la session et refuser le retour au carnet", async () => {
    const privateURL = page.url();
    const logout = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/logout" &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    expect((await logout).status()).toBe(204);
    // Conserver le même contexte HTTP. Un contexte neuf renverrait aussi
    // 401 si la session du navigateur était encore ouverte.
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
    await page.goto(privateURL);
    await expect(page).toHaveURL("/connexion");
    await expect(page.getByRole("heading", { name: horse })).toHaveCount(0);
  });
});
