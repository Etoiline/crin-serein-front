/**
 * Vérifier côté Node les règles avec les outils qui les appliquent. Les exemples privés
 * sont fictifs et les répertoires temporaires ne reçoivent aucun secret du poste.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { expect, onTestFinished, test } from "vitest";

// Inclure des fichiers placés dans src/ et public/ pour tester la priorité
// des refus sur les exceptions nécessaires à la compilation.
const privateFiles = [
  ".env",
  ".env.production",
  "api.env",
  "railway/web.env",
  "deploy/.env.example",
  ".npmrc",
  ".secrets/password",
  "credentials.json",
  "private.key",
  "keys/id_ed25519",
  "backups/latest.sql.gz",
  "latest.sql.gz",
  "data.dump.zst",
  "src/.env.local",
  "src/token.pem",
  "src/.secrets/token.ts",
  "src/features/backups/old.tsx",
  "src/config.local.ts",
  "src/features/private.pem.css",
  "public/backup.sql",
  "public/horses/extra.svg",
  "tests/e2e/credentials.ts",
  "test-results/parcours/trace.zip",
  "playwright-report/index.html",
  "playwright/.auth/session.json",
];
// Git doit conserver les règles nécessaires à la revue des contributions.
// Vérifier leur absence dès l'envoi du contexte à Docker. Les COPY ciblés du
// Dockerfile pourraient masquer une fuite en laissant ces fichiers hors de l'image.
const hostFiles = [
  ".env.example",
  ".github/dependabot.yml",
  ".github/rulesets/branches.json",
  ".github/workflows/ci.yml",
  // GitHub lit la politique et le formulaire privé directement dans le dépôt.
  // Aucun de ces fichiers ne doit entrer dans le build ou le site servi par Caddy.
  ".github/VULNERABILITY_REPORT.yml",
  "SECURITY.md",
  // Les formulaires publics et les consignes restent accessibles dans un clone.
  // Le contexte envoyé au constructeur du site doit les exclure dès le départ.
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/pull_request_template.md",
  "CONTRIBUTING.md",
  "AGENTS.md",
  "README.md",
];
const buildFiles = [
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "vite.config.ts",
  "tsconfig.json",
  "tsconfig.app.json",
  "tsconfig.node.json",
  "index.html",
  "Caddyfile",
  "tests/e2e/playwright.config.ts",
  "tests/e2e/carnet.e2e.ts",
  "src/main.tsx",
  "src/vite-env.d.ts",
  "src/features/horses/horses.css",
  "public/favicon.svg",
  "public/horses/gelding.svg",
  "public/horses/mare.svg",
  "public/horses/stallion.svg",
  "public/horses/unknown.svg",
];

/** Réserver un dossier neuf par scénario et nettoyer uniquement ce dossier. */
function temporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "crin-front-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Créer des fichiers neutres en conservant la profondeur réelle des chemins. */
function populate(root: string, files: string[]) {
  for (const file of files) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "test");
  }
}

test("Git ignore les fichiers privés et conserve les entrées du projet", () => {
  const cwd = temporaryDirectory();
  // Isoler le dépôt et les exclusions globales pour ne pas dépendre du compte
  // Git local. Tester aussi la sensibilité à la casse d'un runner Linux.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  // Un fichier vide ordinaire fonctionne aussi avec Git pour Windows, qui
  // n'accepte pas le chemin de périphérique nul fourni par Node sur ce système.
  const empty = join(cwd, "empty");
  writeFileSync(empty, "");
  const options = { cwd, env: { ...env, GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: "1" } };
  execFileSync("git", ["init", "--quiet", "--template="], options);
  copyFileSync(".gitignore", join(cwd, ".gitignore"));

  // Le séparateur nul évite toute conversion des fins de ligne sous Windows.
  const paths = [...privateFiles, ...hostFiles, ...buildFiles];
  const ignored = execFileSync(
    "git",
    [
      "-c",
      "core.excludesFile=" + empty,
      "-c",
      "core.ignoreCase=false",
      "check-ignore",
      "--no-index",
      "--stdin",
      "-z",
    ],
    { ...options, input: paths.join("\0") + "\0", encoding: "utf8" },
  );
  expect(ignored.split("\0").filter(Boolean).sort()).toEqual([...privateFiles].sort());
});

test("Vite refuse un export non suivi dans public/ avant de produire dist/", () => {
  const cwd = temporaryDirectory();
  populate(cwd, [
    ...buildFiles.filter((file) => file.startsWith("public/")),
    "index.html",
    "public/backup.sql",
  ]);

  // Utiliser la configuration réelle dans un projet jetable. Le message attendu
  // distingue un refus volontaire d'une simple erreur de compilation.
  const result = spawnSync(
    process.execPath,
    [resolve("node_modules/vite/bin/vite.js"), "build", "--config", resolve("vite.config.ts")],
    { cwd, encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("non autorisé dans public/");
  expect(existsSync(join(cwd, "dist"))).toBe(false);
}, 15000);

test.skipIf(process.env.CRIN_TEST_DOCKERIGNORE !== "1")(
  "Docker ne reçoit que les fichiers nécessaires aux images",
  () => {
    const root = temporaryDirectory();
    const cwd = join(root, "context");
    const output = join(root, "output");
    populate(cwd, [...privateFiles, ...hostFiles, ...buildFiles]);
    copyFileSync(".dockerignore", join(cwd, ".dockerignore"));

    // Un COPY global révèle les fichiers transmis à Docker même si le véritable
    // Dockerfile utilise des copies ciblées. Aucune image externe n'est requise.
    writeFileSync(join(cwd, "Dockerfile"), "FROM scratch\nCOPY . /\n");
    execFileSync(
      "docker",
      ["build", "--network=none", "--output", "type=local,dest=" + output, "."],
      { cwd, stdio: "pipe" },
    );
    const files = readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(output, join(entry.parentPath, entry.name)).split(sep).join("/"));
    expect(files.sort()).toEqual([...buildFiles].sort());
  },
  60000,
);
