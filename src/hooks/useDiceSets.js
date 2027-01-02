import { useMemo } from "react";
import { DICE_SETS, allSets } from "../lib/diceSets.js";
import useAccount from "./useAccount.jsx";
import useStoredState, { useStoredJson } from "./useStoredState.js";

const readIds = (saved) => (Array.isArray(saved) ? saved : []);

// Every set this visitor can roll: the built-in ones and the account's uploads.
export function useDiceSets() {
  const { customSets } = useAccount();
  return useMemo(() => allSets(customSets), [customSets]);
}

// The chosen set, and a function that chooses another by its id.
export function useDiceSet() {
  const sets = useDiceSets();
  const [id, setId] = useStoredState("ttrpg-toolkit-dice-set", DICE_SETS[0].id, sets.map((set) => set.id));
  return [sets.find((set) => set.id === id), setId];
}

// The ids of the dice sets starred as favorites.
export function useFavorites() {
  const ids = useDiceSets().map((set) => set.id);
  const [saved, setSaved] = useStoredJson("ttrpg-toolkit-dice-favorites", readIds);
  const favorites = saved.filter((id) => ids.includes(id));

  function toggleFavorite(id) {
    setSaved(favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]);
  }

  return [favorites, toggleFavorite];
}
