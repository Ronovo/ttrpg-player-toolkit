import { MathUtils, PerspectiveCamera } from "three";
import { setBounds } from "./physics.js";

const CAMERA_HEIGHT = 60;
const MAX_PIXELS_PER_UNIT = 42;
const DESKTOP_LAYOUT = window.matchMedia("(min-width: 900px)");

// The camera looks straight down, sized so the floor exactly fills the window.
function resize(view) {
  const { innerWidth: width, innerHeight: height } = window;
  const pixelsPerUnit = Math.min(MAX_PIXELS_PER_UNIT, width / 11);
  const halfWidth = width / pixelsPerUnit / 2;
  const halfDepth = height / pixelsPerUnit / 2;
  view.renderer.setSize(width, height);
  view.camera.aspect = width / height;
  view.camera.fov = MathUtils.radToDeg(2 * Math.atan(halfDepth / CAMERA_HEIGHT));
  view.camera.updateProjectionMatrix();
  setBounds(view.physics, halfWidth, halfDepth);
  view.floor.scale.set(halfWidth * 2, halfDepth * 2, 1);
  view.aimLights(halfWidth, halfDepth);
}

// The window table: dice are thrown across the whole window, on a canvas over the page that shows for a roll
// and fades away after it. Takes a table's view and returns the window table's part of it.
export function windowTable(view, { fadeMs }) {
  const canvas = view.renderer.domElement;
  canvas.className = "dice-table faded";
  canvas.style.transitionDuration = `${fadeMs}ms`;
  document.body.append(canvas);
  view.camera = new PerspectiveCamera(30, 1, 1, CAMERA_HEIGHT * 2);
  view.camera.position.set(0, CAMERA_HEIGHT, 0);
  view.camera.up.set(0, 0, -1);
  view.camera.lookAt(0, 0, 0);
  resize(view);
  window.addEventListener("resize", () => {
    resize(view);
    view.render();
  });

  return {
    ownCopy: (diceSet) => diceSet,
    throwOptions: () => ({ wide: DESKTOP_LAYOUT.matches }),
    dropIn: () => null,
    show() {
      canvas.classList.remove("faded");
    },
    // The whole canvas fades, and the dice are cleared once it has.
    fade(clear) {
      canvas.classList.add("faded");
      const timer = setTimeout(() => {
        clear();
        view.render();
      }, fadeMs);
      return () => clearTimeout(timer);
    },
  };
}
