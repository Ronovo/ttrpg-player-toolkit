import { useEffect, useState } from "react";
import useDiceRoll from "../hooks/useDiceRoll.js";
import { useDiceSet } from "../hooks/useDiceSets.js";
import { thumbnailUrl } from "../lib/diceSets.js";
import { DiceCount, DiePicker, RollResult } from "./DiceParts.jsx";
import Icon from "./Icon.jsx";
import SetPicker from "./SetPicker.jsx";

// The 3D tables are only downloaded once something animated needs them.
export function loadTable() {
  return import("../dice3d/table.js");
}

// The roller. Animated rolls are thrown on `table`, "window" or "mat". It keeps Animate itself unless it is given
// `animate` and `onAnimate`. `options` are more switches under the controls, `preview` shows the chosen set's
// picture beside the picker, and `children` go under the result.
export default function Roller({ className, table = "window", animate, onAnimate, options, preview = false, children }) {
  const { count, setCount, changeCount, sides, setSides, result, roll } = useDiceRoll();
  const [ownAnimate, setOwnAnimate] = useState(false);
  const [chosenSet, setDiceSet] = useDiceSet();
  const animated = animate ?? ownAnimate;
  const setAnimated = onAnimate ?? setOwnAnimate;
  const idle = animated ? "" : " idle";
  const picture = thumbnailUrl(chosenSet);
  const picker = <SetPicker chosenSet={chosenSet} setDiceSet={setDiceSet} />;

  useEffect(() => {
    if (!animated) {
      return;
    }
    loadTable()
      .then((loaded) => loaded.prepare(table, chosenSet))
      .catch(() => {
        // A set that could not be loaded ahead of time is loaded again by the roll that needs it.
      });
  }, [animated, table, chosenSet]);

  function handleSubmit(event) {
    event.preventDefault();
    roll(animated && ((n, s) => loadTable().then((loaded) => loaded.roll(table, n, s, chosenSet))));
  }

  return (
    <section className={`panel ${className}`}>
      <h2><Icon name="d20" />Dice Roller</h2>
      <form className="dice-form" onSubmit={handleSubmit}>
        <DiePicker sides={sides} setSides={setSides} />
        <div className="roll-controls">
          <DiceCount count={count} setCount={setCount} changeCount={changeCount} />
          <label className="check">
            <input
              type="checkbox"
              role="switch"
              checked={animated}
              onChange={(event) => setAnimated(event.target.checked)}
            />
            Animate
          </label>
          <button type="submit" className="action-button">Roll</button>
        </div>
        {options && <div className={`roll-options${idle}`} inert={!animated}>{options}</div>}
        {preview ? (
          <div className={`quick-sets${idle}`} inert={!animated}>
            <div className="set-picker">{picker}</div>
            {picture ? <img className="set-preview" src={picture} alt="" /> : <Icon name="d20" className="set-preview" />}
          </div>
        ) : (
          <div className={`set-picker${idle}`} inert={!animated}>{picker}</div>
        )}
      </form>
      <RollResult result={result} />
      {result?.diceFailed && (
        <p className="form-note">The 3D dice could not be loaded, so this roll was made without them.</p>
      )}
      {children}
    </section>
  );
}
