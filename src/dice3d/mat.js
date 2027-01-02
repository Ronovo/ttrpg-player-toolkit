import * as THREE from "three";
import { MAT, NO_RIM, SURFACES, rimModelUrl, surfaceTextureUrl } from "../lib/props.js";
import { cached } from "./cache.js";

const textureLoader = new THREE.TextureLoader();
const surfaces = new Map();
let upload = null;

function surfaceTexture(id, kind) {
  return cached(surfaces, `${id}-${kind}`, () => textureLoader.loadAsync(surfaceTextureUrl(id, kind)).then((texture) => {
    texture.colorSpace = kind === "color" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return texture;
  }));
}

// An uploaded picture. It was cropped to the mat's shape when it was uploaded.
function uploadTexture(url) {
  if (upload?.url !== url) {
    upload?.texture.then((texture) => texture.dispose());
    const texture = textureLoader.loadAsync(url).then((loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      return loaded;
    });
    upload = { url, texture };
  }
  return upload.texture;
}

export function createMat(scene) {
  const { width, depth } = MAT;
  const material = new THREE.MeshPhysicalMaterial();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  return { scene, material, rim: null, version: 0 };
}

// Gives the mat a surface preset tinted `color`, or an uploaded `image`, and a `rim` (NO_RIM for no rim).
// Resolves to false when a later call has replaced this one while its textures loaded.
export async function dressMat(mat, { surface, color, image, rim }, loadModel, anisotropy) {
  const version = ++mat.version;
  const preset = SURFACES.find((s) => s.id === surface) ?? SURFACES[0];
  const [map, normalMap, frame] = await Promise.all([
    image ? uploadTexture(image) : surfaceTexture(preset.id, "color"),
    image ? null : surfaceTexture(preset.id, "normal"),
    rim === NO_RIM ? null : loadModel(rimModelUrl(rim), true),
  ]);
  if (version !== mat.version) return false;
  [map, normalMap].forEach((texture) => texture && (texture.anisotropy = anisotropy));
  Object.assign(mat.material, { map, normalMap, roughness: preset.roughness, sheen: image ? 0 : preset.sheen });
  mat.material.color.set(image ? "#ffffff" : color);
  mat.material.sheenColor.set(color);
  mat.material.needsUpdate = true;
  if (mat.rim) mat.scene.remove(mat.rim);
  mat.rim = frame;
  if (frame) mat.scene.add(frame);
  return true;
}
