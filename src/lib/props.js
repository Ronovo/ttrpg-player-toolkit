// The roll mat's props as props.json lists them: the mat's size, its surfaces and rims, the dice towers, and
// where each one's files are.
import props from "../dice3d/props.json";

export const MAT = props.mat;
export const SURFACES = props.surfaces;
export const RIMS = props.rims;
export const TOWERS = props.towers;
// No tower is a choice that props.json does not list; no rim is the one of its rims that has no model.
export const NO_TOWER = "none";
export const NO_RIM = "none";
export const SURFACE_IDS = SURFACES.map((surface) => surface.id);
export const RIM_IDS = RIMS.map((rim) => rim.id);
export const TOWER_IDS = [NO_TOWER, ...TOWERS.map((tower) => tower.id)];

// The tower with this id, or null for NO_TOWER and for an id no tower has.
export function towerById(id) {
  return TOWERS.find((tower) => tower.id === id) ?? null;
}

export function towerModelUrl(id) {
  return `${import.meta.env.BASE_URL}towers/${id}.glb`;
}

export function towerThumbnailUrl(id) {
  return `${import.meta.env.BASE_URL}towers/thumbs/${id}.webp`;
}

// `kind` is "color" or "normal": each surface has a picture of both.
export function surfaceTextureUrl(id, kind) {
  return `${import.meta.env.BASE_URL}mats/${id}-${kind}.webp`;
}

export function rimModelUrl(id) {
  return `${import.meta.env.BASE_URL}mats/rim-${id}.glb`;
}
