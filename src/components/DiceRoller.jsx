import { useEffect, useRef, useState } from "react";
import useStoredState from "../hooks/useStoredState.js";
import { MAT, NO_TOWER, RIMS, RIM_IDS, SURFACES, SURFACE_IDS, TOWERS, TOWER_IDS, towerById } from "../lib/props.js";
import Icon from "./Icon.jsx";
import ImageUpload from "./ImageUpload.jsx";
import MyDice from "./MyDice.jsx";
import Roller, { loadTable } from "./Roller.jsx";
import Segmented from "./Segmented.jsx";
import TowerPicker from "./TowerPicker.jsx";

const MAT_IMAGE_SIZE = 1600;
const MAT_STATES = ["off", "on"];

// Does one part of setting up the roll mat with the 3D tables, unless it is stopped before they have loaded, and
// tells `setFailed` whether that part could be loaded. Returns the function that stops it.
function setUp(use, setFailed) {
  let wanted = true;
  loadTable()
    .then((table) => wanted && use(table))
    .then(() => wanted && setFailed(false), () => wanted && setFailed(true));
  return () => {
    wanted = false;
  };
}

function RollMat({ surface, color, image, rim, tower }) {
  const container = useRef(null);
  const [mountFailed, setMountFailed] = useState(false);
  const [dressingFailed, setDressingFailed] = useState(false);
  const [towerFailed, setTowerFailed] = useState(false);

  useEffect(() => {
    let unmount = null;
    const stop = setUp(({ mountMat }) => {
      unmount = mountMat(container.current);
    }, setMountFailed);
    return () => {
      stop();
      unmount?.();
    };
  }, []);

  useEffect(
    () => setUp(({ setMat }) => setMat({ surface, color, image, rim }), setDressingFailed),
    [surface, color, image, rim],
  );

  useEffect(() => setUp(({ setTower }) => setTower(tower), setTowerFailed), [tower]);

  return (
    <>
      <div className="mat-view" ref={container} />
      {(mountFailed || dressingFailed || towerFailed) && (
        <p className="form-note">Part of the mat could not be loaded.</p>
      )}
    </>
  );
}

// The Dice Roller tab: the roller with My Dice under it and, with Animate and Mat both on, the roll mat and its
// settings.
export default function DiceRoller() {
  const [animate, setAnimate] = useState(false);
  const [surface, setSurface] = useStoredState("ttrpg-toolkit-mat-surface", SURFACE_IDS[0], SURFACE_IDS);
  const [color, setColor] = useStoredState("ttrpg-toolkit-mat-color", SURFACES[0].color);
  const [image, setImage] = useStoredState("ttrpg-toolkit-mat-image", "");
  const [rim, setRim] = useStoredState("ttrpg-toolkit-mat-rim", RIM_IDS[0], RIM_IDS);
  const [tower, setTower] = useStoredState("ttrpg-toolkit-tower", NO_TOWER, TOWER_IDS);
  const [matSetting, setMatSetting] = useStoredState("ttrpg-toolkit-mat", MAT_STATES[0], MAT_STATES);
  const standing = towerById(tower);
  const [lastTower, setLastTower] = useState(standing);
  // With the mat off, animated dice fly across the window as on Home, and nothing for the mat is loaded.
  const matOn = animate && matSetting === "on";

  function chooseTower(id) {
    setTower(id);
    setLastTower(towerById(id));
  }

  // Switching the tower back on stands the one chosen last on this visit, or else the first one.
  function switchTower(on) {
    setTower(on ? (lastTower ?? TOWERS[0]).id : NO_TOWER);
  }

  function chooseSurface(id) {
    setSurface(id);
    setColor(SURFACES.find((s) => s.id === id).color);
  }

  return (
    <main className={matOn ? "dice-page with-mat" : "dice-page"}>
      <Roller
        className="dice-roller"
        table={matOn ? "mat" : "window"}
        animate={animate}
        onAnimate={setAnimate}
        options={(
          <>
            <label className="check">
              <input
                type="checkbox"
                role="switch"
                checked={matSetting === "on"}
                onChange={(event) => setMatSetting(event.target.checked ? "on" : "off")}
              />
              Mat
            </label>
            <label className="check">
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(standing)}
                disabled={matSetting !== "on"}
                onChange={(event) => switchTower(event.target.checked)}
              />
              Dice tower
            </label>
          </>
        )}
      >
        <MyDice />
      </Roller>

      {matOn && (
        <>
          <section className="panel mat-panel">
            <h2><Icon name="castle" />Roll Mat</h2>
            <RollMat surface={surface} color={color} image={image} rim={rim} tower={tower} />
          </section>

          <section className="panel settings-panel mat-settings">
            <h2><Icon name="palette" />Mat</h2>
            <div className="setting">
              <h3>Surface</h3>
              <Segmented name="surface" label="Surface" options={SURFACES} value={surface} onChange={chooseSurface} />
            </div>
            <div className="setting setting-row">
              <label className="color-field">
                Color
                <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
              </label>
              <ImageUpload label="Mat image" maxSize={MAT_IMAGE_SIZE} aspect={MAT.width / MAT.depth} onChange={setImage} />
              {image && (
                <button type="button" className="secondary" onClick={() => setImage("")}>Remove image</button>
              )}
            </div>
            <div className="setting">
              <h3>Rim</h3>
              <Segmented name="rim" label="Rim" options={RIMS} value={rim} onChange={setRim} />
            </div>
          </section>

          {standing && (
            <section className="panel settings-panel tower-settings">
              <h2><Icon name="castle" />Tower</h2>
              <TowerPicker tower={tower} setTower={chooseTower} />
            </section>
          )}
        </>
      )}
    </main>
  );
}
