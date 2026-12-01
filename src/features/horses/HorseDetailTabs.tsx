/**
 * Organiser la fiche en informations, soins et rappels du cheval consulté.
 * L'adresse conserve l'onglet, le filtre et la recherche. Après sa première ouverture,
 * l'historique reste monté pour préserver un brouillon en changeant d'onglet.
 *
 * L'onglet actif est lisible dans l'adresse, mais l'état de saisie appartient aux
 * composants déjà ouverts. Conserver un panneau monté ne doit pas autoriser l'affichage de
 * ses données si le responsable ou l'accès à la fiche change.
 */
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { CareSection } from "../care/CareSection";
import { RemindersPage } from "../reminders/RemindersPage";
import type { Horse } from "./api";
import { HorsePhoto } from "./HorsePhoto";

type Tab = "informations" | "soins" | "rappels";
const TABS: Tab[] = ["informations", "soins", "rappels"];

/** Garder le cheval fixe et rendre les trois panneaux accessibles au clavier. */
export function HorseDetailTabs({
  horse,
  children,
  returnTo = "/mes-chevaux",
}: {
  horse: Horse;
  children: ReactNode;
  returnTo?: string;
}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const tabParam = params.get("onglet");
  const active: Tab = tabParam === "soins" || tabParam === "rappels" ? tabParam : "informations";
  const [careOpened, setCareOpened] = useState(active === "soins");
  const [remindersOpened, setRemindersOpened] = useState(active === "rappels");
  const [actionContainer, setActionContainer] = useState<HTMLDivElement | null>(null);
  const prefix = `horse-tabs-${useId()}`;
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});

  function selectTab(tab: Tab) {
    if (tab === "soins") setCareOpened(true);
    if (tab === "rappels") setRemindersOpened(true);
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (tab !== "informations") next.set("onglet", tab);
        else next.delete("onglet");
        return next;
      },
      { state: location.state },
    );
  }

  /** Les flèches activent l'onglet voisin ; Début et Fin ouvrent les extrémités. */
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, tab: Tab) {
    const index = TABS.indexOf(tab);
    const next =
      event.key === "ArrowRight"
        ? TABS[(index + 1) % TABS.length]
        : event.key === "ArrowLeft"
          ? TABS[(index + TABS.length - 1) % TABS.length]
          : event.key === "Home"
            ? TABS[0]
            : event.key === "End"
              ? TABS[TABS.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    selectTab(next);
    buttons.current[next]?.focus();
  }

  return (
    <>
      <div className="page-heading">
        <div className="horse-heading-identity">
          <HorsePhoto horse={horse} />
          <h1 id="horse-detail-title">{horse.name}</h1>
        </div>
        <div ref={setActionContainer}>
          {active === "informations" && (
            <Link
              className="primary-button"
              to={`/mes-chevaux/${horse.id}/modifier`}
              state={{ returnTo }}
            >
              Modifier la fiche
            </Link>
          )}
        </div>
      </div>
      <div className="horse-tabs" role="tablist" aria-label={`Fiche de ${horse.name}`}>
        {TABS.map((tab) => (
          <button
            key={tab}
            ref={(button) => {
              buttons.current[tab] = button;
            }}
            id={`${prefix}-${tab}`}
            className="horse-tab"
            type="button"
            role="tab"
            aria-selected={active === tab}
            aria-controls={`${prefix}-${tab}-panel`}
            tabIndex={active === tab ? 0 : -1}
            onClick={() => selectTab(tab)}
            onKeyDown={(event) => moveTab(event, tab)}
          >
            {tab === "soins" ? "Soins" : tab === "rappels" ? "Rappels" : "Informations"}
          </button>
        ))}
      </div>
      <div
        id={`${prefix}-informations-panel`}
        className="horse-tab-panel"
        role="tabpanel"
        aria-labelledby={`${prefix}-informations`}
        tabIndex={0}
        hidden={active !== "informations"}
      >
        {children}
      </div>
      <div
        id={`${prefix}-soins-panel`}
        className="horse-tab-panel"
        role="tabpanel"
        aria-labelledby={`${prefix}-soins`}
        tabIndex={0}
        hidden={active !== "soins"}
      >
        {(careOpened || active === "soins") && (
          <>
            <CareSection
              horseId={horse.id}
              horses={[horse]}
              fixedHorse
              addActionContainer={active === "soins" ? actionContainer : null}
              typeId={params.get("type") ?? ""}
              search={params.get("q") ?? ""}
              onFiltersChange={(_horseId, typeId, search, options) => {
                // Une confirmation tardive ne doit pas rouvrir un onglet quitté.
                setParams(
                  (previous) => {
                    const next = new URLSearchParams(previous);
                    next.delete("page");
                    if (options?.clearPeriod) {
                      next.delete("annee");
                      next.delete("mois");
                    }
                    if (typeId) next.set("type", typeId);
                    else next.delete("type");
                    if (search) next.set("q", search);
                    else next.delete("q");
                    return next;
                  },
                  { ...options, state: location.state },
                );
              }}
            />
            <p className="horse-care-link">
              <Link to="/soins">Voir tous les soins de mes chevaux</Link>
            </p>
          </>
        )}
      </div>
      <div
        id={`${prefix}-rappels-panel`}
        className="horse-tab-panel"
        role="tabpanel"
        aria-labelledby={`${prefix}-rappels`}
        tabIndex={0}
        hidden={active !== "rappels"}
      >
        {(remindersOpened || active === "rappels") && (
          <>
            <RemindersPage horse={horse} />
            <p className="horse-care-link">
              <Link to="/rappels">Voir tous les rappels de mes chevaux</Link>
            </p>
          </>
        )}
      </div>
    </>
  );
}
