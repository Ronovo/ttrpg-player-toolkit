import { useRef, useState } from "react";
import { DEFAULT_SIDES, MAX_DICE } from "../lib/dice.js";
import { randomInt } from "../lib/random.js";

// A roller's dice count, die type and latest result. `roll(throwDice)` rolls with `throwDice(count, sides)`,
// which resolves to the values, or to null when a newer roll replaced it. Without it the numbers are drawn.
// They are drawn too when the throw fails, and that result has `diceFailed` set.
export default function useDiceRoll() {
  const [count, setCount] = useState("1");
  const [sides, setSides] = useState(DEFAULT_SIDES);
  const [result, setResult] = useState(null);
  const latestRoll = useRef(0);

  function changeCount(by) {
    setCount((current) => String(Math.min(MAX_DICE, Math.max(1, (Number(current) || 1) + by))));
  }

  function roll(throwDice) {
    const diceCount = Number(count);
    const rollId = ++latestRoll.current;
    setResult(null);
    const draw = () => Array.from({ length: diceCount }, () => randomInt(sides) + 1);
    const show = (rolls, diceFailed) => {
      if (rolls && rollId === latestRoll.current) {
        const total = rolls.reduce((sum, value) => sum + value, 0);
        setResult({ count: diceCount, sides, rolls, total, diceFailed });
      }
    };
    if (!throwDice) {
      show(draw(), false);
      return;
    }
    throwDice(diceCount, sides).then((rolls) => show(rolls, false), () => show(draw(), true));
  }

  return { count, setCount, changeCount, sides, setSides, result, roll };
}
