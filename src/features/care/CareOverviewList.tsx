/**
 * Présenter les soins dans des colonnes alignées, sans cartes individuelles.
 * L'onglet du cheval retire seulement la colonne Cheval. Chaque ligne ouvre le détail
 * et garde ses valeurs lisibles sur petit écran, avec leurs libellés et sans débordement.
 * Le chevron vectoriel occupe une colonne fixe, centrée sur chaque ligne.
 *
 * La liste reçoit les enregistrements à présenter sans effectuer de requête ni de tri
 * serveur. Les libellés propres aux petits écrans complètent les colonnes visuelles pour
 * que la date, le prix et le type restent compréhensibles quand les lignes se replient.
 */
import { Link } from "react-router";

import type { HorseOption } from "../horses/api";
import { careDateLabel, carePriceLabel } from "./api";
import type { CareEvent, CareType } from "./api";

/** Partager les lignes entre les vues, avec le cheval seulement dans la liste générale. */
export function CareOverviewList({
  records,
  types,
  horses,
  returnTo,
  showHorse = true,
}: {
  records: CareEvent[];
  types: CareType[];
  horses: HorseOption[];
  returnTo: string;
  showHorse?: boolean;
}) {
  return (
    <div className={`care-overview${showHorse ? "" : " care-overview-single-horse"}`}>
      <div className="care-overview-head" aria-hidden="true">
        <span>Type</span>
        {showHorse && <span>Cheval</span>}
        <span>Date</span>
        <span>Prix</span>
      </div>
      <ul className="care-overview-list" aria-label="Historique des soins">
        {records.map((care) => {
          const type = types.find((item) => item.id === care.care_type_id);
          const label = type?.label ?? "Soin";
          const horseName = horses.find((horse) => horse.id === care.horse_id)?.name ?? "Cheval";
          const date = careDateLabel(care.care_date);
          const price = care.price === null ? "Prix non renseigné" : carePriceLabel(care.price);
          return (
            <li key={care.id}>
              <Link
                className="care-overview-row"
                to={`/soins/${care.horse_id}/${care.id}`}
                state={{ returnTo }}
                aria-label={`Voir le soin ${label} du ${date} pour ${horseName}, ${price}`}
              >
                <dl className="care-overview-fields">
                  <div>
                    <dt>Type</dt>
                    <dd>
                      <span
                        className="care-overview-type care-type-tone"
                        data-care-type={type?.code}
                      >
                        {label}
                      </span>
                    </dd>
                  </div>
                  {showHorse && (
                    <div>
                      <dt>Cheval</dt>
                      <dd className="care-overview-horse">{horseName}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Date</dt>
                    <dd className="care-overview-date">
                      <time dateTime={care.care_date}>{date}</time>
                    </dd>
                  </div>
                  <div className="care-overview-price">
                    <dt>Prix</dt>
                    <dd className={care.price === null ? "care-overview-missing" : undefined}>
                      {price}
                    </dd>
                  </div>
                </dl>
                <svg
                  className="care-overview-arrow"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
