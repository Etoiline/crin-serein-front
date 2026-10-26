/** Présenter les limites utiles de l'espace partagé avant toute saisie du visiteur. */
import { isDemoMode } from "./config";
import "./demo.css";

export function DemoNotice() {
  if (!isDemoMode()) return null;
  return (
    <aside className="demo-notice" aria-label="Démonstration">
      <strong>Démonstration — données fictives</strong>
      <p>
        Ajoutez, modifiez ou supprimez des chevaux, des soins et des rappels. La démo est remise à
        zéro chaque jour à minuit (heure de Paris) : vos essais sont effacés et le carnet fictif de
        départ est rétabli. Cet espace est partagé entre les visiteurs ; utilisez uniquement des
        informations fictives. Le nombre d’éléments, le stockage des photos et la fréquence des
        modifications sont limités pour garder la démo disponible.
      </p>
    </aside>
  );
}
