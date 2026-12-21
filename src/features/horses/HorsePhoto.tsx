/**
 * Afficher la photo privée ou un portrait local adapté au sexe, y compris après une panne.
 *
 * Le portrait local représente le sexe renseigné sans nécessiter de ressource distante.
 * L'erreur de chargement concerne la version affichée. Une nouvelle photo doit pouvoir
 * être essayée sans rester bloquée par l'échec de la précédente.
 *
 * En tête de fiche et dans le formulaire, le seul portrait peut être chargé dès
 * son insertion. La liste demande un chargement différé pour ses nombreuses cartes.
 * Les dimensions réservent la place de l'image pendant le décodage asynchrone.
 */
import { useState } from "react";

import { apiResourceUrl } from "../../lib/api/client";
import type { Horse, HorseSex } from "./api";

/** Garder un portrait neutre lorsque le sexe n'a pas été renseigné. */
function defaultHorsePhoto(sex: HorseSex | null): string {
  return `/horses/${sex ?? "unknown"}.svg`;
}

/** La nouvelle URL remplace un échec précédent sans bloquer les autres informations. */
export function HorsePhoto({
  horse,
  preview,
  className = "horse-photo",
  loading = "eager",
}: {
  horse: Pick<Horse, "name" | "sex" | "photo_url">;
  preview?: string | null | undefined;
  className?: string;
  loading?: "eager" | "lazy";
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const fallback = defaultHorsePhoto(horse.sex);
  // Un retrait explicite (null) ou un fichier local remplace immédiatement
  // l'image enregistrée. Seul un brouillon intact utilise encore l'URL privée.
  const source =
    preview !== undefined ? preview : horse.photo_url ? apiResourceUrl(horse.photo_url) : null;
  const isDefault = !source || failedSource === source;
  return (
    <img
      className={`${className}${isDefault ? " horse-photo-default" : ""}`}
      src={isDefault ? fallback : source}
      alt={isDefault ? `Illustration par défaut — ${horse.name}` : `Photo de ${horse.name}`}
      width={240}
      height={240}
      loading={loading}
      decoding="async"
      onError={isDefault ? undefined : () => setFailedSource(source)}
    />
  );
}
