/**
 * Ouvrir l'ajout d'un cheval en modale depuis chaque page du carnet, sans quitter son contexte.
 *
 * L'action garde la page de départ montée pendant la saisie. Elle confie le brouillon à
 * HorseForm et le cadre à FormDialog, ce qui conserve une même procédure
 * d'enregistrement et de fermeture depuis les différents points d'ajout.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { HorseForm } from "./HorseForm";
import "./horses.css";

/** Une navigation abandonne la saisie ; une réponse confirmée ouvre la nouvelle fiche. */
export function AddHorseAction() {
  const location = useLocation();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const adding = openedAt === location.key;
  const trigger = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (!adding && wasAdding.current) trigger.current?.focus();
    wasAdding.current = adding;
  }, [adding]);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="primary-button"
        disabled={adding}
        onClick={() => setOpenedAt(location.key)}
      >
        Ajouter un cheval
      </button>
      {adding && <HorseForm onCancel={() => setOpenedAt(null)} />}
    </>
  );
}
