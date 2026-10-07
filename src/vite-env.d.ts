/// <reference types="vite/client" />
/** Décrire la seule configuration publique actuellement consommée par le navigateur. */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
