import { useState } from "react";
import { TOWERS, towerById, towerThumbnailUrl } from "../lib/props.js";
import PagedGrid from "./PagedGrid.jsx";

// The towers as pictures, with the standing tower's name. `tower` is the id of a tower, never NO_TOWER.
export default function TowerPicker({ tower, setTower }) {
  const chosen = towerById(tower);
  const [page, setPage] = useState(0);

  return (
    <div className="tower-picker">
      <PagedGrid
        name="tower"
        label="Dice tower"
        items={TOWERS.map((t) => ({ id: t.id, label: t.label, image: towerThumbnailUrl(t.id) }))}
        page={page}
        setPage={setPage}
        value={tower}
        onChange={setTower}
      >
        <p className="picker-name">{chosen.label}</p>
      </PagedGrid>
    </div>
  );
}
