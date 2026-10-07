/** Afficher l'accueil provisoire du socle web et son état de connexion réel. */
import { ApiStatus } from "../features/connection/ApiStatus";

export default function App() {
  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label="Crin Serein, accueil">
          <img src="/favicon.svg" alt="" width="42" height="42" />
          <span>Crin Serein</span>
        </a>
        <span className="project-status">En préparation</span>
      </header>

      <main id="main-content">
        <section className="welcome" aria-labelledby="welcome-title">
          <p className="eyebrow">Le suivi, en toute sérénité</p>
          <h1 id="welcome-title">
            Le carnet de soins
            <br />
            de vos chevaux.
          </h1>
          <p className="welcome-description">
            Historique des soins et prochaines échéances, réunis au même endroit.
          </p>
          <div className="welcome-note">
            <span className="note-line" aria-hidden="true" />
            <p>Crin Serein prend forme. Votre espace arrivera ici.</p>
          </div>
        </section>

        <ApiStatus />
      </main>

      <footer className="site-footer">Crin Serein · Le soin de chaque cheval.</footer>
    </div>
  );
}
