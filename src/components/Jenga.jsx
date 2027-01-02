import { useMemo, useState } from "react";
import { useStoredJson } from "../hooks/useStoredState.js";
import { TENSIONS, condition, fallenSoFar, isTower, leanAmount, newTower, pull } from "../lib/jenga.js";
import Icon from "./Icon.jsx";

const readTower = (saved) => (isTower(saved) ? saved : null);

export default function Jenga() {
  const [saved, setSaved] = useStoredJson("ttrpg-toolkit-jenga", readTower);
  const [tension, setTension] = useState(TENSIONS[1].id);
  const tower = useMemo(() => saved ?? newTower(tension), [saved, tension]);
  const started = tower.pulls > 0;
  const status = tower.fallen ? "The tower fell!" : condition(tower);
  const conditionId = tower.fallen ? "fallen" : status.toLowerCase();
  const risk = tower.fallen ? 1 : fallenSoFar(tower);

  return (
    <section className="panel jenga">
      <h2><Icon name="tower" />Jenga</h2>
      <div className="jenga-layout">
        <div className="jenga-controls">
          <label>
            Tension
            <select value={tower.tension} disabled={started} onChange={(event) => setTension(event.target.value)}>
              {TENSIONS.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>
          <div className="buttons">
            <button
              type="button"
              className="action-button"
              disabled={tower.fallen}
              onClick={() => setSaved(pull(tower))}
            >
              Pull
            </button>
            {started && (
              <button type="button" className="secondary" onClick={() => setSaved(null)}>Start Over</button>
            )}
          </div>
          <p className="jenga-status" aria-live="polite">
            <span className="chip">Pulls: {tower.pulls}</span>
            <span className="chip" data-condition={conditionId}>{status}</span>
          </p>
          <div
            className="risk-meter"
            role="meter"
            aria-label="Chance it has fallen"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(risk * 100)}
            data-condition={conditionId}
            style={{ "--risk": risk }}
          >
            <span />
          </div>
        </div>
        <div className="tower-area" aria-hidden="true">
          <div
            className={`tower${tower.fallen ? " fallen" : ""}`}
            style={{ "--lean": leanAmount(tower), "--fall-side": tower.leanSide }}
          >
            {tower.levels.map((level, i) => (
              <div key={i} className={`level${i % 2 ? " crosswise" : ""}`} style={{ "--level": i }}>
                {level.map((present, slot) => (
                  <span key={slot} className={`block${present ? "" : " gone"}`} />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
