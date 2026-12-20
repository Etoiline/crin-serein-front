/**
 * Nommer précisément le soin avant sa suppression et conserver la révision correspondante.
 * La date, le type ou le cheval affiché ne doivent pas changer au milieu de la confirmation.
 */
import { DeleteAction } from "../../components/DeleteAction";
import { careDateLabel } from "./api";
import type { CareEvent } from "./api";
import { useDeleteCareEvent } from "./queries";

/** Rendre le focus à l'action de modification si le déclencheur du dialogue a disparu. */
export function CareDeleteAction({
  care,
  label,
  horseName,
  disabled = false,
  fallbackFocus,
  onReload,
  onDeleted,
}: {
  care: CareEvent;
  label: string;
  horseName: string;
  disabled?: boolean;
  fallbackFocus: () => void;
  onReload: () => Promise<boolean>;
  onDeleted?: (() => void) | undefined;
}) {
  const mutation = useDeleteCareEvent(care.horse_id, care.id, onDeleted);
  const summary = `${label} du ${careDateLabel(care.care_date)}`;
  return (
    <DeleteAction
      trigger={{
        label: "Supprimer",
        ariaLabel: `Supprimer le soin ${summary}`,
        className: "care-secondary-button care-delete-button",
        disabled,
      }}
      dialogClassName="care-delete-dialog"
      actionsClassName="care-actions"
      confirmation={{
        title: "Supprimer ce soin ?",
        description: `Le soin ${summary} pour ${horseName} sera supprimé. Cette action est définitive.`,
        revision: care.revision,
      }}
      mutation={mutation}
      conflictMessage="Ce soin a été modifié ailleurs. Rien n’a été supprimé. Rechargez le soin avant de confirmer à nouveau."
      reloadLabel="Recharger le soin"
      onReload={onReload}
      fallbackFocus={fallbackFocus}
    />
  );
}
