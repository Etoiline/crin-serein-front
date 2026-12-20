/**
 * Associer la confirmation de suppression au nom et à la révision de la fiche consultée.
 * Les soins et rappels individuels partent avec elle dans la même transaction.
 */
import { DeleteAction } from "../../components/DeleteAction";
import type { Horse } from "./api";
import { useDeleteHorse } from "./queries";

/** Les effets sur le carnet et la navigation restent réservés au compte à l'origine de l'action. */
export function HorseDeleteAction({
  horse,
  onReload,
}: {
  horse: Horse;
  onReload: () => Promise<boolean>;
}) {
  const mutation = useDeleteHorse(horse.id);
  return (
    <div className="horse-delete-action">
      <DeleteAction
        trigger={{ label: "Supprimer le cheval", className: "danger-button" }}
        dialogClassName="horse-delete-dialog"
        actionsClassName="horse-delete-dialog-actions"
        confirmation={{
          title: `Supprimer « ${horse.name} » ?`,
          description: `La fiche de ${horse.name}, sa photo, ses rappels individuels et tout son historique de soins seront supprimés. Cette action est définitive.`,
          revision: horse.revision,
        }}
        mutation={mutation}
        conflictMessage="Les données du cheval ont changé. Rien n’a été supprimé. Rechargez la fiche et vérifiez les soins et les rappels avant de confirmer à nouveau."
        reloadLabel="Recharger la fiche"
        onReload={onReload}
      />
    </div>
  );
}
