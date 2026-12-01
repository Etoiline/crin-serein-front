/**
 * Partager un champ de mot de passe muni d'un bouton de visibilité accessible.
 * Le formulaire parent conserve la valeur, ses règles et son autocomplétion ; ce
 * composant gère seulement son affichage local, masqué par défaut. Chaque instance
 * possède son état pour que le mot de passe et sa confirmation restent indépendants.
 * Aucun secret n'est copié dans un stockage, une URL ou un état de session.
 *
 * Afficher ou masquer la saisie ne modifie ni sa valeur ni la validation du parent. Les
 * libellés et attributs d'autocomplétion doivent rester adaptés au parcours : connexion,
 * mot de passe actuel et nouvelle valeur n'ont pas le même usage.
 */
import { useState } from "react";
import type { ComponentPropsWithoutRef } from "react";

// Conserver les attributs d'un input natif, dont required, disabled et aria-describedby.
// Le type est réservé au composant ; l'identifiant obligatoire relie label et bouton
// au même champ. Le libellé distingue l'action sur la confirmation dans les lecteurs d'écran.
type PasswordInputProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "id"> & {
  id: string;
  visibilityLabel?: string;
};

/**
 * Basculer uniquement le type de l'input, sans remplacer sa valeur ou soumettre le formulaire.
 * Un bouton natif est utilisable par clic, Entrée et Espace. Son nom annonce l'action
 * suivante (« Afficher » ou « Masquer ») ; aria-controls désigne le champ concerné.
 * Le SVG reste décoratif, car le texte accessible porte déjà la signification.
 * disabled est transmis aux deux contrôles ; un fieldset désactivé les bloque aussi.
 */
export function PasswordInput({
  id,
  visibilityLabel = "le mot de passe",
  disabled,
  ...inputProps
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const action = `${visible ? "Masquer" : "Afficher"} ${visibilityLabel}`;

  return (
    <div className="password-input">
      <input {...inputProps} id={id} type={visible ? "text" : "password"} disabled={disabled} />
      <button
        className="password-visibility"
        type="button"
        disabled={disabled}
        aria-label={action}
        aria-controls={id}
        title={action}
        onClick={() => setVisible((current) => !current)}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
          {/* L'œil barré indique l'action de remasquer une valeur actuellement visible. */}
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>
    </div>
  );
}
