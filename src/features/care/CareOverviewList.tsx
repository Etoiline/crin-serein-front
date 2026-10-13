/**
 * Présenter les soins dans quatre colonnes alignées, sans cartes individuelles.
 * Chaque ligne est un lien natif vers le détail ; ses quatre informations
 * restent lisibles sur petit écran avec leurs libellés et sans défilement horizontal.
 */
import { Link } from "react-router";

import type { Horse } from "../horses/api";
import { careDateLabel, carePriceLabel } from "./api";
import type { CareEvent, CareType } from "./api";

/** Conserver seulement le type, le cheval, la date du soin et le prix dans la liste. */
export function CareOverviewList({
  records,
  types,
  horses,
  returnTo,
}: {
  records: CareEvent[];
  types: CareType[];
  horses: Horse[];
  returnTo: string;
}) {
  return (
    <div className="care-overview">
      <div className="care-overview-head" aria-hidden="true">
        <span>Type</span>
        <span>Cheval</span>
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
                  <div>
                    <dt>Cheval</dt>
                    <dd className="care-overview-horse">{horseName}</dd>
                  </div>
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
                <span className="care-overview-arrow" aria-hidden="true">
                  ›
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
