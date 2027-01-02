import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { MAT, TOWERS, towerById, towerModelUrl } from "../lib/props.js";
import { createMat, dressMat } from "./mat.js";
import { addObstacle, clearObstacles, setBounds } from "./physics.js";
import { animateDrop, placeTower, standTower, startDrop } from "./tower.js";

const MAT_FOV = 32;
const MAT_ELEVATION = MathUtils.degToRad(55);
const MAT_VIEW = new Vector3(0, Math.sin(MAT_ELEVATION), Math.cos(MAT_ELEVATION));
const AIM_LIMIT = Math.max(...TOWERS.map((tower) => tower.height)) * 0.6;
const ZOOM_MS = 500;

function placeCamera(camera, { target, distance }) {
  camera.position.copy(target).addScaledVector(MAT_VIEW, distance);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
}

// Where the camera goes along MAT_VIEW: as close as it can get with the mat, its rim and the standing tower in
// view. It tries aiming at a few heights above the mat, since a tall tower pushes the picture upward and even the
// bare mat fits closer aimed a little above it. Returns the point it aims at and its distance from that point.
function framingFor(camera, tower) {
  const { width, depth, rimWidth } = MAT;
  const halfWidth = width / 2 + rimWidth;
  const halfDepth = depth / 2 + rimWidth;
  const points = [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [-halfWidth, halfDepth], [halfWidth, halfDepth]]
    .map(([x, z]) => new Vector3(x, 0, z));
  if (tower) {
    points.push(new Vector3(tower.x, tower.info.height, tower.z));
    points.push(new Vector3(tower.x, tower.info.height, tower.z - tower.reach));
  }
  const fits = (point) => {
    const { x, y } = point.clone().project(camera);
    return Math.abs(x) <= 0.96 && Math.abs(y) <= 0.96;
  };
  const closest = (target) => {
    let near = 5;
    let far = 400;
    for (let i = 0; i < 30; i++) {
      const distance = (near + far) / 2;
      placeCamera(camera, { target, distance });
      if (points.every(fits)) {
        far = distance;
      } else {
        near = distance;
      }
    }
    return far;
  };
  let best = null;
  for (let height = 0; height <= AIM_LIMIT; height += 0.5) {
    const target = new Vector3(0, height, 0);
    const distance = closest(target);
    if (!best || distance < best.distance) {
      best = { target, distance };
    }
  }
  return best;
}

// The mat fades its dice out by their opacity, so it rolls a copy of the set with see-through materials.
// Each roll shares that copy's materials, which is why they fade together.
function fadeable(diceSet) {
  const copy = diceSet.clone();
  copy.traverse((node) => {
    if (node.isMesh) {
      node.material = Object.assign(node.material.clone(), { transparent: true });
    }
  });
  return copy;
}

function diceMaterials(meshes) {
  const materials = new Set();
  meshes.forEach((mesh) => mesh.traverse((node) => node.isMesh && materials.add(node.material)));
  return [...materials];
}

// The roll mat: dice are rolled on a mat in a canvas of its own, which the Dice Roller tab mounts, and go
// through the dice tower when one stands on it. Takes a table's view and returns the roll mat's part of it.
export function matTable(view, { fadeMs, loadModel }) {
  const { width, depth } = MAT;
  const canvas = view.renderer.domElement;
  canvas.className = "mat-canvas";
  setBounds(view.physics, width / 2, depth / 2);
  view.aimLights(width / 2, depth / 2, 1);
  view.camera = new PerspectiveCamera(MAT_FOV, 16 / 10, 1, 400);
  view.floor.scale.set(width * 4, depth * 4, 1);
  view.floor.position.y = -0.01;
  const mat = createMat(view.scene);
  let tower = null;
  let askedFor = null;
  let framing = null;
  let zoom = 0;

  function frame() {
    cancelAnimationFrame(zoom);
    framing = framingFor(view.camera, tower);
    placeCamera(view.camera, framing);
  }

  function resize() {
    const container = canvas.parentElement;
    if (!container?.clientWidth || !container.clientHeight) {
      return;
    }
    view.renderer.setSize(container.clientWidth, container.clientHeight, false);
    view.camera.aspect = container.clientWidth / container.clientHeight;
    frame();
  }

  // Eases the camera from its framing to the one for what now stands on the mat.
  function zoomToFit() {
    const from = framing;
    if (!from) {
      frame();
      return;
    }
    cancelAnimationFrame(zoom);
    const to = framingFor(view.camera, tower);
    framing = to;
    placeCamera(view.camera, from);
    const start = performance.now();
    const ease = (time) => {
      const t = Math.min((time - start) / ZOOM_MS, 1);
      const eased = t * t * (3 - 2 * t);
      placeCamera(view.camera, {
        target: from.target.clone().lerp(to.target, eased),
        distance: from.distance + (to.distance - from.distance) * eased,
      });
      view.render();
      if (t < 1) {
        zoom = requestAnimationFrame(ease);
      }
    };
    zoom = requestAnimationFrame(ease);
  }

  const observer = new ResizeObserver(() => {
    resize();
    view.render();
  });

  return {
    ownCopy: fadeable,
    throwOptions: () => ({ wide: true, exit: tower?.exit ?? null }),
    // With a tower standing, the dice first drop in at its top. Returns null without one, or else a function
    // that moves the dice for the time since the roll began and says whether they are all in.
    dropIn(meshes) {
      if (!tower) {
        return null;
      }
      const into = tower;
      const paths = startDrop(into, meshes.length);
      return (elapsedMs) => {
        if (!animateDrop(into, meshes, paths, elapsedMs)) {
          return false;
        }
        meshes.forEach((mesh) => mesh.scale.setScalar(1));
        return true;
      };
    },
    show(meshes) {
      diceMaterials(meshes).forEach((material) => (material.opacity = 1));
    },
    // Only the dice fade, so the mat and the tower stay.
    fade(clear, meshes) {
      const materials = diceMaterials(meshes);
      const start = performance.now();
      let request = 0;
      const dim = (time) => {
        const opacity = Math.max(0, 1 - (time - start) / fadeMs);
        materials.forEach((material) => (material.opacity = opacity));
        if (opacity === 0) {
          clear();
        } else {
          request = requestAnimationFrame(dim);
        }
        view.render();
      };
      request = requestAnimationFrame(dim);
      return () => cancelAnimationFrame(request);
    },
    mount(container) {
      container.append(canvas);
      observer.observe(container);
      resize();
      view.render();
    },
    unmount() {
      observer.disconnect();
      if (tower) {
        standTower(tower);
      }
      canvas.remove();
    },
    async dress(settings) {
      if (await dressMat(mat, settings, loadModel, view.renderer.capabilities.getMaxAnisotropy())) {
        view.render();
      }
    },
    async stand(id) {
      askedFor = id;
      const info = towerById(id);
      const model = info && (await loadModel(towerModelUrl(id), true));
      if (askedFor !== id) {
        return;
      }
      if (tower) {
        view.scene.remove(tower.model);
      }
      clearObstacles(view.physics);
      tower = null;
      if (info) {
        const placed = placeTower(info);
        tower = { ...placed, info, model };
        standTower(tower);
        view.scene.add(model);
        addObstacle(view.physics, info.collider, placed.x, placed.z, placed.turn);
      }
      zoomToFit();
      view.render();
    },
  };
}
