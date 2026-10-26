/// <reference types="vite/client" />
/** Décrire la seule configuration publique actuellement consommée par le navigateur. */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_DEMO_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
