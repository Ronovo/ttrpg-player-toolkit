import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { modelUrl } from "../lib/diceSets.js";
import { cached } from "./cache.js";
import { matTable } from "./matTable.js";
import { createTable as createPhysics, throwDice, clearDice, step, diceStates, rolled } from "./physics.js";
import { windowTable } from "./windowTable.js";

const FADE_DELAY_MS = 5000;
const FADE_MS = 1000;

const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader());
const models = new Map();
// A table is a place dice are thrown. There are two kinds, each made the first time it is asked for by name.
// A kind takes a table's view and returns its own part of the table:
//   ownCopy(diceSet)     the copy of a downloaded dice set that this table rolls
//   throwOptions()       how physics.js's throwDice should throw here
//   dropIn(meshes)       null, or a function that moves the dice before they are thrown (see matTable.js)
//   show(meshes)         makes the freshly thrown dice visible
//   fade(clear, meshes)  fades the dice away, calls clear() once they are gone, and returns a function that stops it
const KINDS = { window: windowTable, mat: matTable };
const tables = new Map();

// The model at `url`, downloaded once however often it is asked for. Its meshes cast shadows, and with
// `receiveShadow` set they catch them too.
function loadModel(url, receiveShadow) {
  return cached(models, url, async () => {
    const { scene } = await loader.loadAsync(url);
    scene.traverse((node) => {
      node.castShadow = node.isMesh;
      node.receiveShadow = receiveShadow && node.isMesh;
    });
    return scene;
  });
}

// A see-through floor that only shows the shadows falling on it, one unit square until scaled.
function shadowFloor() {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
}

// What every table has: a canvas to draw on, a lit scene with a floor for shadows, its physics, and the dice and
// state of its latest roll. Its kind gives it a camera.
function createView() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 0.35));

  const light = new THREE.DirectionalLight(0xfff1dc, 1.2);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.radius = 6;
  scene.add(light, light.target);

  const rimLight = new THREE.DirectionalLight(0xc4d6ff, 0.55);
  scene.add(rimLight, rimLight.target);

  const floor = shadowFloor();
  scene.add(floor);

  const view = { renderer, scene, floor, camera: null, physics: createPhysics(), meshes: [], sets: new Map(), rolling: null };
  view.render = () => renderer.render(scene, view.camera);
  // The key light comes in from `front`'s side of z: behind the dice for the top-down window table, and from the
  // camera's side on the mat so the tower's face and door are lit and its shadow falls back across the mat.
  view.aimLights = (halfWidth, halfDepth, front = -1) => {
    light.position.set(-halfWidth * 0.4, 40, front * halfDepth * 0.6);
    rimLight.position.set(halfWidth * 0.6, 12, -front * halfDepth * 0.8);
    const shadowReach = Math.max(halfWidth, halfDepth) * 1.2;
    Object.assign(light.shadow.camera, { left: -shadowReach, right: shadowReach, top: shadowReach, bottom: -shadowReach, far: 100 });
    light.shadow.camera.updateProjectionMatrix();
  };
  return view;
}

function tableNamed(name) {
  if (!tables.has(name)) {
    const view = createView();
    tables.set(name, Object.assign(view, KINDS[name](view, { fadeMs: FADE_MS, loadModel })));
  }
  return tables.get(name);
}

// Uploads a set's textures and compiles its shaders ahead of time, so the first roll with it does not stall.
async function warmUp(table, diceSet) {
  const anisotropy = table.renderer.capabilities.getMaxAnisotropy();
  diceSet.traverse((node) => {
    if (!node.isMesh) return;
    Object.values(node.material)
      .filter((value) => value?.isTexture)
      .forEach((texture) => {
        texture.anisotropy = anisotropy;
        table.renderer.initTexture(texture);
      });
  });
  await table.renderer.compileAsync(diceSet, table.camera, table.scene);
  return diceSet;
}

// A set is downloaded once for every table, and each table keeps its own warmed-up copy. `set` is an entry of
// dice.json's sets, or an uploaded set.
function loadSet(table, set) {
  return cached(table.sets, set.id, async () => warmUp(table, table.ownCopy(await loadModel(modelUrl(set), false))));
}

function removeDice(table) {
  table.meshes.forEach((mesh) => table.scene.remove(mesh));
  table.meshes = [];
  clearDice(table.physics);
}

function endRoll(table, values) {
  const { rolling } = table;
  cancelAnimationFrame(rolling.frame);
  clearTimeout(rolling.fadeTimer);
  rolling.stopFade?.();
  rolling.resolve(values);
}

function animate(table, time) {
  const { rolling } = table;
  const seconds = Math.min((time - rolling.lastTime) / 1000, 0.05);
  rolling.lastTime = time;
  if (rolling.dropIn) {
    if (rolling.dropIn(time - rolling.startTime)) {
      rolling.dropIn = null;
    }
  } else {
    step(table.physics, seconds);
    diceStates(table.physics).forEach((die, i) => {
      table.meshes[i].visible = die.out;
      table.meshes[i].position.copy(die.position);
      table.meshes[i].quaternion.copy(die.quaternion);
    });
  }
  table.render();

  const values = !rolling.dropIn && rolled(table.physics);
  if (!values) {
    rolling.frame = requestAnimationFrame((next) => animate(table, next));
    return;
  }
  rolling.resolve(values);
  rolling.fadeTimer = setTimeout(() => {
    rolling.stopFade = table.fade(() => removeDice(table), table.meshes);
  }, FADE_DELAY_MS);
}

// Gets the table named `name` ("window" or "mat") and a dice set ready, so that the first roll with them does
// not stall. Safe to call again; the work is only done once.
export async function prepare(name, set) {
  await loadSet(tableNamed(name), set);
}

// Throws `count` dice with `sides` sides from `set` on the table named `name`. Resolves with each die's value
// once they stop, or with null when another roll on that table replaces this one first. Rejects when the table
// or the set cannot be made ready.
export async function roll(name, count, sides, set) {
  const table = tableNamed(name);
  if (table.rolling) {
    endRoll(table, null);
  }
  const rolling = {};
  const done = new Promise((resolve) => (rolling.resolve = resolve));
  table.rolling = rolling;

  const diceSet = await loadSet(table, set);
  if (table.rolling !== rolling) {
    return done;
  }
  removeDice(table);
  // The dice are thrown in the physics straight away, which then waits while a drop-in plays.
  table.meshes = throwDice(table.physics, count, sides, set, table.throwOptions()).map((type) => {
    const mesh = diceSet.getObjectByName(type).clone();
    table.scene.add(mesh);
    return mesh;
  });
  rolling.dropIn = table.dropIn(table.meshes);
  table.show(table.meshes);
  rolling.lastTime = rolling.startTime = performance.now();
  rolling.frame = requestAnimationFrame((time) => animate(table, time));
  return done;
}

// Puts the mat's canvas in `container` and keeps it sized to it. Returns a function that takes it out again.
export function mountMat(container) {
  const mat = tableNamed("mat");
  mat.mount(container);
  return () => {
    if (mat.rolling) {
      endRoll(mat, null);
    }
    removeDice(mat);
    mat.unmount();
  };
}

// Dresses the mat in { surface, color, image, rim }.
export async function setMat(settings) {
  await tableNamed("mat").dress(settings);
}

// Stands the tower with this id on the mat, or takes the tower away for NO_TOWER.
export async function setTower(id) {
  await tableNamed("mat").stand(id);
}
