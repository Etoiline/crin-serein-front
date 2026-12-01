/// <reference types="vite/client" />
/**
 * Décrire la seule configuration publique actuellement consommée par le navigateur.
 *
 * La déclaration complète les types Vite pour import.meta.env sans fournir de valeur au
 * runtime. Toute variable VITE_ est publique une fois compilée ; ce contrat ne doit donc
 * décrire ni mot de passe SMTP ni secret de base ou de relais.
 */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_DEMO_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
