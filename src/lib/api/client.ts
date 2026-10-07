/** Lire des réponses JSON de l'API sans exposer les détails techniques de ses erreurs. */
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || "/api").replace(/\/+$/, "");
export const REQUEST_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function getApiJson(path: string, signal?: AbortSignal): Promise<unknown> {
  // Relayer l'annulation de TanStack Query et borner l'attente, y compris si le réseau se bloque.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const timeout = setTimeout(cancel, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      // Le corps d'erreur peut contenir des détails internes : ne pas le présenter à l'utilisateur.
      throw new ApiError("Le service Crin Serein est indisponible.", response.status);
    }
    return (await response.json()) as unknown;
  } catch (error: unknown) {
    if (error instanceof ApiError) throw error;
    if (signal?.aborted) throw error;
    throw new ApiError("La connexion au service Crin Serein a échoué.");
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}
