/**
 * Présenter douze liens mensuels avec les mêmes montants au clavier et au toucher.
 * Chaque lien conserve les filtres du bilan pour ouvrir l'historique du mois.
 * Le tableau dépliable fournit une lecture complète indépendante du graphique.
 *
 * Les hauteurs représentent une échelle décorative, tandis que les montants exacts restent
 * accessibles dans les libellés et le tableau. La navigation mensuelle réutilise la même
 * sélection que les agrégats pour que le détail corresponde au bilan consulté.
 */
import { useId, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";

import { EXPENSE_MONTHS, expenseChartCeiling, expensePriceLabel } from "./expenses";
import type { ExpenseMonth } from "./expenses";

/** Convertir uniquement une proportion bornée en nombre, jamais une somme monétaire. */
export function ExpenseChart({
  months,
  year,
  careLink,
}: {
  months: ExpenseMonth[];
  year: number;
  careLink: string;
}) {
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const readoutId = `expense-month-${useId()}`;
  const ceiling = expenseChartCeiling(months);
  const selected = activeMonth === null ? undefined : months[activeMonth];

  return (
    <>
      <figure className="expenses-chart" aria-label={`Dépenses mensuelles de ${year}`}>
        <figcaption className="expenses-chart-readout" id={readoutId}>
          {selected ? (
            <>
              <span>
                {EXPENSE_MONTHS[selected.index]![0]} {year}
              </span>
              <strong>{expensePriceLabel(selected.cents)}</strong>
            </>
          ) : (
            <span>Ouvrez un mois pour consulter ses soins.</span>
          )}
        </figcaption>
        <div className="expenses-plot">
          <div className="expenses-axis" aria-hidden="true">
            {[4, 3, 2, 1, 0].map((quarter) => (
              <span key={quarter} style={{ bottom: `${quarter * 25}%` }}>
                {expensePriceLabel((ceiling * BigInt(quarter)) / 4n)}
              </span>
            ))}
          </div>
          <div className="expenses-bars-area">
            <div className="expenses-grid" aria-hidden="true">
              {[4, 3, 2, 1, 0].map((quarter) => (
                <span key={quarter} />
              ))}
            </div>
            <ol className="expenses-bars" aria-label="Montants par mois">
              {months.map((month) => {
                const labels = EXPENSE_MONTHS[month.index]!;
                const amount = expensePriceLabel(month.cents);
                return (
                  <li key={month.index}>
                    <Link
                      to={`${careLink}&mois=${month.index + 1}`}
                      className="expenses-month"
                      data-active={activeMonth === month.index || undefined}
                      aria-label={`${labels[0]} ${year} : ${amount}, ${month.pricedCount} ${month.pricedCount === 1 ? "soin avec un prix" : "soins avec un prix"} — Voir les soins`}
                      aria-describedby={readoutId}
                      onFocus={() => setActiveMonth(month.index)}
                      onMouseEnter={() => setActiveMonth(month.index)}
                      style={
                        {
                          "--bar-height": `${Number((month.cents * 10000n) / ceiling) / 100}%`,
                        } as CSSProperties
                      }
                    >
                      <span className="expenses-bar-slot" aria-hidden="true">
                        <span
                          className={`expenses-bar${month.cents === 0n ? " expenses-bar-zero" : ""}`}
                        />
                      </span>
                      <span className="expenses-month-label" aria-hidden="true">
                        {labels[1]}
                      </span>
                      <span className="expenses-month-initial" aria-hidden="true">
                        {labels[2]}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </figure>
      <details className="expenses-month-details">
        <summary>Voir les montants par mois</summary>
        <table>
          <caption>Détail des dépenses de {year}</caption>
          <thead>
            <tr>
              <th scope="col">Mois</th>
              <th scope="col">Soins avec un prix</th>
              <th scope="col">Montant</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month.index}>
                <th scope="row">{EXPENSE_MONTHS[month.index]![0]}</th>
                <td>{month.pricedCount}</td>
                <td>{expensePriceLabel(month.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
