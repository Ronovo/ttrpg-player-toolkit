import { useState } from "react";
import { useDiceSets, useFavorites } from "../hooks/useDiceSets.js";
import { FAVORITES, categoriesOf, setsIn, thumbnailUrl } from "../lib/diceSets.js";
import Icon from "./Icon.jsx";
import PagedGrid, { pageOf } from "./PagedGrid.jsx";
import Segmented from "./Segmented.jsx";

// Category tabs, a page of the viewed category's sets as pictures, and the chosen set's name with a star that
// adds it to Favorites. The Favorites tab shows once something is starred; My Dice while the account has uploads.
// Until the player picks a category or turns a page, the picker shows the chosen set's own category and page.
export default function SetPicker({ chosenSet, setDiceSet }) {
  const sets = useDiceSets();
  const [favorites, toggleFavorite] = useFavorites();
  const [viewing, setViewing] = useState(null);
  const [turnedTo, setTurnedTo] = useState(null);
  const categories = favorites.length ? [FAVORITES, ...categoriesOf(sets)] : categoriesOf(sets);
  const category = categories.includes(viewing) ? viewing : chosenSet.category;
  const shown = setsIn(sets, category, favorites);
  const starred = favorites.includes(chosenSet.id);

  function view(next) {
    setViewing(next);
    setTurnedTo(0);
    setDiceSet(setsIn(sets, next, favorites)[0].id);
  }

  function star() {
    toggleFavorite(chosenSet.id);
    if (starred && favorites.length === 1) {
      setViewing(null);
      setTurnedTo(null);
    }
  }

  return (
    <>
      <Segmented
        name="category"
        label="Category"
        options={categories.map((c) => ({ id: c, label: c }))}
        value={category}
        onChange={view}
      />
      <PagedGrid
        name="dice-set"
        label="Set"
        items={shown.map((s) => ({ id: s.id, label: s.label, image: thumbnailUrl(s) }))}
        page={turnedTo ?? pageOf(shown, chosenSet.id)}
        setPage={setTurnedTo}
        value={chosenSet.id}
        onChange={setDiceSet}
      >
        <p className="picker-name">
          {chosenSet.label}
          <button
            type="button"
            className={starred ? "star starred" : "star"}
            aria-pressed={starred}
            aria-label={starred ? `Remove ${chosenSet.label} from Favorites` : `Add ${chosenSet.label} to Favorites`}
            onClick={star}
          >
            <Icon name="star" />
          </button>
        </p>
      </PagedGrid>
    </>
  );
}
