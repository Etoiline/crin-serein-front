/**
 * Présenter les règles communes, y compris lorsqu'elles sont remplacées sur chaque cheval.
 *
 * Ces réglages décrivent les fréquences du compte, et non une liste de toutes les
 * échéances héritées. Le bouton transmet aussi son élément déclencheur au parent pour que
 * le formulaire puisse restaurer le focus après fermeture.
 */
import type { CareType } from "../care/api";
import { frequencyUnitLabel } from "./api";
import type { GeneralReminder } from "./api";

/**
 * Présenter les réglages du compte sans les dupliquer pour chaque cheval.
 * onEdit reçoit la règle et le bouton déclencheur ; disabled bloque les actions pendant une écriture.
 */
export function GeneralReminderSettings({
  rules,
  types,
  disabled,
  onEdit,
}: {
  rules: GeneralReminder[];
  types: CareType[];
  disabled: boolean;
  onEdit: (rule: GeneralReminder, trigger: HTMLButtonElement) => void;
}) {
  if (!rules.length) return null;
  return (
    <div className="general-reminder-settings">
      <p>
        Ils s’appliquent à tous les chevaux, sauf lorsqu’un rappel spécifique remplace le réglage du
        même type.
      </p>
      <ul aria-label="Réglages généraux">
        {rules.map((rule) => {
          const type = types.find((type) => type.id === rule.care_type_id);
          return (
            <li key={rule.id}>
              <span className="care-overview-type care-type-tone" data-care-type={type?.code}>
                {type?.label ?? "Soin"}
              </span>
              <span>
                {rule.frequency_interval}{" "}
                {frequencyUnitLabel(rule.frequency_unit, rule.frequency_interval)} après le dernier
                soin
              </span>
              <button
                type="button"
                className="reminder-configure-button"
                disabled={disabled}
                aria-label={`Configurer le rappel général ${type?.label ?? "Soin"}`}
                onClick={(event) => onEdit(rule, event.currentTarget)}
              >
                Configurer
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
