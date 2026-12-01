/**
 * Présenter le carnet aux visiteurs avec un aperçu illustratif et ses quatre usages.
 * L'exemple est statique et explicitement fictif : aucune donnée privée n'est lue.
 * Les vrais accès au compte suivent le mode normal ou démonstration de l'application.
 *
 * Le rendu public ne doit pas amorcer des lectures du carnet pour alimenter son
 * illustration. Les appels à l'action rejoignent les parcours réels de compte, tandis que
 * la garde commune se charge d'orienter une identité déjà connectée.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";

import { ApiStatus } from "../connection/ApiStatus";
import "./welcome.css";

type WelcomeIconName = "horse" | "care" | "reminder" | "expenses" | "arrow" | "check";

/** Garder des pictogrammes vectoriels légers, décoratifs et cohérents avec le carnet. */
function WelcomeIcon({ name }: { name: WelcomeIconName }) {
  const paths: Record<WelcomeIconName, ReactNode> = {
    horse: (
      <>
        <path d="M7 20v-5l-2-3 3-5V3l5 3h3l4 6-2 3h-4v5" />
        <path d="m8 7 4 2-2 5M14 10h.01" />
      </>
    ),
    care: (
      <>
        <rect x="4" y="5" width="16" height="16" rx="3" />
        <path d="M9 5V3h6v2m-3 5v6m-3-3h6" />
      </>
    ),
    reminder: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </>
    ),
    expenses: (
      <>
        <path d="M4 4v16h17M9 15v-4m5 4V7m5 8v-5" />
      </>
    ),
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    check: <path d="m5 12 4 4L19 6" />,
  };
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}

const features = [
  {
    icon: "horse",
    title: "Chaque cheval, son carnet",
    text: "Ses informations réunies dans une fiche qui lui ressemble.",
  },
  {
    icon: "care",
    title: "Le fil de leurs soins",
    text: "Un historique pour retrouver ce qui a été fait, et quand.",
  },
  {
    icon: "reminder",
    title: "Les échéances en vue",
    text: "Des rappels et un calendrier pour anticiper les prochains soins.",
  },
  {
    icon: "expenses",
    title: "Un œil sur les dépenses",
    text: "Vos frais de soins, mois après mois et pour chaque cheval.",
  },
] as const;

/** Montrer un exemple de fiche sans suggérer de commandes ou de données réelles. */
function NotebookPreview() {
  return (
    <figure className="welcome-preview">
      <div className="welcome-notebook">
        <div className="notebook-topline">
          <span>
            <img src="/favicon.svg" width="22" height="22" alt="" /> Un peu de sérénité
          </span>
          <span className="notebook-example">Aperçu</span>
        </div>
        <div className="notebook-horse">
          <span className="notebook-avatar">
            <WelcomeIcon name="horse" />
          </span>
          <div>
            <h2>Belle</h2>
            <p>Selle français · 8 ans</p>
          </div>
          <span className="notebook-horse-label">Son carnet</span>
        </div>
        <div className="notebook-section-label">Ses derniers soins</div>
        <div className="notebook-care-row">
          <span className="notebook-care-dot" />
          <span>Maréchal-ferrant</span>
          <span className="notebook-date">12 oct.</span>
          <span className="notebook-done">
            <WelcomeIcon name="check" />
          </span>
        </div>
        <div className="notebook-care-row">
          <span className="notebook-care-dot notebook-care-dot--sand" />
          <span>Ostéopathie</span>
          <span className="notebook-date">3 oct.</span>
          <span className="notebook-done">
            <WelcomeIcon name="check" />
          </span>
        </div>
        <div className="notebook-reminder">
          <span className="notebook-reminder-icon">
            <WelcomeIcon name="reminder" />
          </span>
          <div>
            <span>À l’horizon</span>
            <strong>Dentiste</strong>
          </div>
          <span className="notebook-reminder-date">
            <strong>15</strong> nov.
          </span>
        </div>
        <div className="notebook-expenses">
          <div>
            <span>Dépenses du mois</span>
            <strong>
              145 <small>€</small>
            </strong>
          </div>
          <div className="notebook-bars" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>
      <figcaption>Un exemple de carnet, avec des données fictives.</figcaption>
    </figure>
  );
}

/** Réserver la disponibilité technique à un détail dépliable, après la présentation. */
export function WelcomePage({ demo = false }: { demo?: boolean }) {
  return (
    <div className="welcome-page">
      <section className="welcome-hero" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <p className="eyebrow welcome-eyebrow">
            <span /> Le carnet de vos chevaux
          </p>
          <h1 id="welcome-title">
            Tout pour eux.
            <br />
            <em>L’esprit tranquille.</em>
          </h1>
          <p className="welcome-intro">
            Leurs soins, les prochains rendez-vous, vos dépenses. Retrouvez l’essentiel au même
            endroit, pour prendre soin d’eux au quotidien.
          </p>
          <div className="welcome-cta">
            <Link className="primary-button" to={demo ? "/connexion" : "/inscription"}>
              {demo ? "Essayer la démonstration" : "Créer mon compte"}
              <WelcomeIcon name="arrow" />
            </Link>
            {!demo && (
              <Link className="welcome-login" to="/connexion">
                J’ai déjà un compte
              </Link>
            )}
          </div>
          <p className="welcome-small-note">
            <WelcomeIcon name="check" /> Moins à retenir. Plus de temps avec eux.
          </p>
        </div>
        <NotebookPreview />
      </section>
      <section className="welcome-features" aria-label="L’essentiel pour leur suivi">
        {features.map((feature) => (
          <article className="welcome-feature" key={feature.icon}>
            <WelcomeIcon name={feature.icon} />
            <h2>{feature.title}</h2>
            <p>{feature.text}</p>
          </article>
        ))}
      </section>
      <details className="welcome-service">
        <summary>Disponibilité du service</summary>
        <ApiStatus />
      </details>
    </div>
  );
}
