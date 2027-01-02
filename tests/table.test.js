import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { placeTower } from '../src/dice3d/tower.js';
import { MAT, towerById } from '../src/lib/props.js';
import * as standIn from './doubles/table.js';

// jsdom has no WebGL and fetches no files, so the renderer, the environment map and the model and texture
// loaders are stand-ins. Everything else is real: three.js's scene graph, the physics, the mat and the towers.
const fakes = vi.hoisted(() => {
  const state = { renderers: [], observers: [], loads: [], made: new Map(), failOnce: new Set(), held: new Map() };
  // What a loader's loadAsync(url) answers: a failure, once, for a url in failOnce; otherwise what `make`
  // builds, after the promise in `held` for that url if there is one.
  state.load = (url, make) => {
    state.loads.push(url);
    if (state.failOnce.delete(url)) return Promise.reject(new Error(`could not load ${url}`));
    const loaded = make();
    state.made.set(url, loaded);
    return (state.held.get(url) ?? Promise.resolve()).then(() => loaded);
  };
  return state;
});

const DICE_TYPES = ['d4', 'd6', 'd8', 'd10', 'd100', 'd12', 'd20'];

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal();
  class WebGLRenderer {
    constructor() {
      this.domElement = document.createElement('canvas');
      this.shadowMap = {};
      this.capabilities = { getMaxAnisotropy: () => 8 };
      this.sizes = [];
      this.renders = 0;
      this.initialized = [];
      fakes.renderers.push(this);
    }
    setPixelRatio() {}
    setSize(...size) { this.sizes.push(size); }
    render(scene, camera) {
      this.renders++;
      this.scene = scene;
      this.camera = camera;
    }
    initTexture(texture) { this.initialized.push(texture); }
    compileAsync() { return Promise.resolve(); }
  }
  class PMREMGenerator {
    fromScene() { return { texture: null }; }
  }
  class TextureLoader {
    loadAsync(url) { return fakes.load(url, () => new three.Texture()); }
  }
  return { ...three, WebGLRenderer, PMREMGenerator, TextureLoader };
});

vi.mock('three/addons/environments/RoomEnvironment.js', () => ({ RoomEnvironment: class {} }));

// Every model is the same group of seven boxes named like the dice, which does for a dice set, a tower or a rim.
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    setDRACOLoader(dracoLoader) {
      fakes.draco = dracoLoader;
      return this;
    }

    loadAsync(url) {
      return fakes.load(url, () => {
        const scene = new THREE.Group();
        for (const type of DICE_TYPES) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
          mesh.name = type;
          scene.add(mesh);
        }
        return { scene };
      });
    }
  },
}));

const BASE = { id: 'base', mass: 1, restitution: 0.35 };
const ONYX = { id: 'onyx', mass: 1, restitution: 0.35 };
const UPLOADED = { id: 'a1b2', custom: true, mass: 1, restitution: 0.35 };
const FELT = { surface: 'felt', color: '#2f6b45', image: '', rim: 'none' };
const KEEP = '/towers/castle-keep.glb';

let table;

// Hands out the same run of random numbers in every test, so every throw lands the same way each time.
function seedRandom(seed) {
  let state = seed;
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buffer) => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    buffer[0] = (mixed ^ (mixed >>> 14)) >>> 0;
    return buffer;
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  fakes.renderers.length = 0;
  fakes.observers.length = 0;
  fakes.loads.length = 0;
  fakes.made.clear();
  fakes.failOnce.clear();
  fakes.held.clear();
  seedRandom(7);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { this.callback = callback; this.observed = []; fakes.observers.push(this); }
    observe(element) { this.observed.push(element); }
    disconnect() { this.observed = []; }
  });
  document.body.innerHTML = '';
  vi.resetModules();
  table = await import('../src/dice3d/table.js');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function frames(count = 1) {
  for (let i = 0; i < count; i++) await vi.advanceTimersByTimeAsync(16);
}

// Runs animation frames until the roll is over, then gives what it resolved to.
async function finish(rolling) {
  let over = false;
  rolling.then(() => { over = true; }, () => { over = true; });
  for (let i = 0; i < 1500 && !over; i++) await frames(1);
  return rolling;
}

function expectRolls(values, count, sides) {
  expect(values).toHaveLength(count);
  for (const value of values) {
    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(1);
    expect(value).toBeLessThanOrEqual(sides);
  }
}

const diceIn = (renderer) => renderer.scene.children.filter((child) => DICE_TYPES.includes(child.name));
const modelAt = (url) => fakes.made.get(url).scene;

function hold(url) {
  let release;
  fakes.held.set(url, new Promise((resolve) => { release = resolve; }));
  return release;
}

function sizedContainer(width, height) {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: width });
  Object.defineProperty(container, 'clientHeight', { value: height });
  document.body.append(container);
  return container;
}

describe('the model loader', () => {
  it('decodes Draco-compressed models', () => {
    expect(fakes.draco).toBeInstanceOf(DRACOLoader);
  });

  it('loads each model once, and has the dice cast shadows that the tower and the rim also catch', async () => {
    table.mountMat(sizedContainer(800, 500));
    await table.prepare('mat', BASE);
    for (const rim of ['wood', 'none', 'wood']) {
      await table.setMat({ ...FELT, rim });
    }
    for (const tower of ['castle-keep', 'none', 'castle-keep']) {
      await table.setTower(tower);
    }
    expect(fakes.loads.filter((url) => url.endsWith('.glb'))).toEqual(['/dice/base.glb', '/mats/rim-wood.glb', KEEP]);
    const shadows = (url) => {
      const [mesh] = modelAt(url).children;
      return [mesh.castShadow, mesh.receiveShadow, Boolean(modelAt(url).castShadow)];
    };
    expect(shadows('/dice/base.glb')).toEqual([true, false, false]);
    expect(shadows('/mats/rim-wood.glb')).toEqual([true, true, false]);
    expect(shadows(KEEP)).toEqual([true, true, false]);
  });
});

describe('the stand-in the component tests use', () => {
  it('has the same exports as the tables', () => {
    expect(Object.keys(standIn).sort()).toEqual(Object.keys(table).sort());
  });
});

describe('the window table', () => {
  it('is made once, fills the window and keeps the dice inside it after a resize', async () => {
    await table.prepare('window', BASE);
    await table.prepare('window', BASE);
    expect(document.querySelectorAll('canvas.dice-table.faded')).toHaveLength(1);
    expect(fakes.loads).toEqual(['/dice/base.glb']);
    const [renderer] = fakes.renderers;
    expect(renderer.sizes).toEqual([[window.innerWidth, window.innerHeight]]);
    expect(renderer.initialized.length).toBeGreaterThan(0);
    expect(renderer.initialized.every((texture) => texture.anisotropy === 8)).toBe(true);

    vi.stubGlobal('innerWidth', 330);
    window.dispatchEvent(new Event('resize'));
    expect(renderer.sizes.at(-1)).toEqual([330, window.innerHeight]);
    expect(renderer.renders).toBe(1);

    expectRolls(await finish(table.roll('window', 5, 6, BASE)), 5, 6);
    const dice = diceIn(renderer);
    expect(dice).toHaveLength(5);
    for (const die of dice) {
      expect(Math.abs(die.position.x)).toBeLessThan(330 / 30 / 2);
      expect(Math.abs(die.position.z)).toBeLessThan(window.innerHeight / 30 / 2);
    }
  });

  it('resolves a roll with the dice once they rest, then fades and clears the dice', async () => {
    const rolling = table.roll('window', 2, 6, BASE);
    await frames(2);
    const canvas = document.querySelector('canvas.dice-table');
    const [renderer] = fakes.renderers;
    expect(canvas.classList.contains('faded')).toBe(false);
    expect(canvas.style.transitionDuration).toBe('1000ms');
    expect(diceIn(renderer).map((die) => [die.name, die.material.transparent])).toEqual([['d6', false], ['d6', false]]);
    expectRolls(await finish(rolling), 2, 6);

    await vi.advanceTimersByTimeAsync(4999);
    expect(canvas.classList.contains('faded')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(canvas.classList.contains('faded')).toBe(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(diceIn(renderer)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(diceIn(renderer)).toHaveLength(0);
  });

  it('keeps the dice of a roll that starts while the last roll is fading', async () => {
    await finish(table.roll('window', 1, 6, BASE));
    await vi.advanceTimersByTimeAsync(5500);
    const canvas = document.querySelector('canvas.dice-table');
    expect(canvas.classList.contains('faded')).toBe(true);
    const rolling = table.roll('window', 2, 6, BASE);
    await frames(40);
    expect(canvas.classList.contains('faded')).toBe(false);
    expect(diceIn(fakes.renderers[0])).toHaveLength(2);
    expectRolls(await finish(rolling), 2, 6);
  });

  it.each([4, 8, 10, 12, 20])('rolls a d%i to one of its values', async (sides) => {
    expectRolls(await finish(table.roll('window', 1, sides, BASE)), 1, sides);
    expect(diceIn(fakes.renderers[0]).map((die) => die.name)).toEqual([`d${sides}`]);
  });

  it('rolls each d100 as a tens die and a units die', async () => {
    expectRolls(await finish(table.roll('window', 2, 100, BASE)), 2, 100);
    expect(diceIn(fakes.renderers[0]).map((die) => die.name)).toEqual(['d100', 'd10', 'd100', 'd10']);
  });

  it('shares a downloaded dice set with the mat, which warms up its own see-through copy', async () => {
    await table.prepare('window', BASE);
    await table.prepare('mat', BASE);
    expect(fakes.loads).toEqual(['/dice/base.glb']);
    expect(fakes.renderers).toHaveLength(2);
    expect(fakes.renderers[1].initialized.length).toBeGreaterThan(0);
  });

  it('fetches an uploaded set from the server', async () => {
    await table.prepare('window', UPLOADED);
    expect(fakes.loads).toEqual(['/api/dice/a1b2.glb']);
  });

  it('gives a roll that is replaced while still rolling a result of null', async () => {
    const first = table.roll('window', 1, 20, BASE);
    await frames(2);
    const second = table.roll('window', 1, 4, BASE);
    await expect(first).resolves.toBeNull();
    expectRolls(await finish(second), 1, 4);
    expect(diceIn(fakes.renderers[0]).map((die) => die.name)).toEqual(['d4']);
  });

  it('fails a roll whose dice set cannot be loaded, and loads the set again for the next roll', async () => {
    fakes.failOnce.add('/dice/base.glb');
    await expect(table.roll('window', 1, 6, BASE)).rejects.toThrow('could not load /dice/base.glb');
    expectRolls(await finish(table.roll('window', 1, 6, BASE)), 1, 6);
    expect(fakes.loads).toEqual(['/dice/base.glb', '/dice/base.glb']);
  });

  it('loads a set again for the next roll after it could not be readied ahead of time', async () => {
    fakes.failOnce.add('/dice/onyx.glb');
    await expect(table.prepare('window', ONYX)).rejects.toThrow('could not load /dice/onyx.glb');
    expectRolls(await finish(table.roll('window', 2, 6, ONYX)), 2, 6);
  });

  it('gives a roll replaced before its dice set loads a result of null', async () => {
    const first = table.roll('window', 1, 6, BASE);
    const second = table.roll('window', 1, 6, ONYX);
    await expect(first).resolves.toBeNull();
    expectRolls(await finish(second), 1, 6);
  });
});

describe('the roll mat', () => {
  it('fills its container, follows resizes, and leaves cleanly', async () => {
    const container = sizedContainer(800, 500);
    const unmount = table.mountMat(container);
    const [renderer] = fakes.renderers;
    expect(container.querySelector('canvas.mat-canvas')).not.toBeNull();
    expect(renderer.sizes).toEqual([[800, 500, false]]);
    const [observer] = fakes.observers;
    expect(observer.observed).toEqual([container]);
    observer.callback();
    expect(renderer.sizes).toHaveLength(2);

    unmount();
    expect(container.querySelector('canvas')).toBeNull();
    expect(observer.observed).toEqual([]);
  });

  it('waits for a container with a size before sizing to it', () => {
    table.mountMat(sizedContainer(0, 0));
    expect(fakes.renderers[0].sizes).toEqual([]);
  });

  it('rolls see-through copies of the dice, keeps them on the mat and fades just the dice', async () => {
    table.mountMat(sizedContainer(800, 500));
    await table.prepare('mat', BASE);
    const [renderer] = fakes.renderers;
    expectRolls(await finish(table.roll('mat', 3, 6, BASE)), 3, 6);
    const dice = diceIn(renderer);
    expect(dice.map((die) => [die.material.transparent, die.material.opacity])).toEqual([[true, 1], [true, 1], [true, 1]]);
    for (const die of dice) {
      expect(Math.abs(die.position.x)).toBeLessThan(MAT.width / 2);
      expect(Math.abs(die.position.z)).toBeLessThan(MAT.depth / 2);
    }

    await vi.advanceTimersByTimeAsync(5000);
    await frames(32);
    expect(document.querySelector('canvas.mat-canvas').classList.contains('faded')).toBe(false);
    expect(dice[0].material.opacity).toBeGreaterThan(0.3);
    expect(dice[0].material.opacity).toBeLessThan(0.7);
    expect(diceIn(renderer)).toHaveLength(3);
    await frames(40);
    expect(diceIn(renderer)).toHaveLength(0);

    expectRolls(await finish(table.roll('mat', 1, 6, BASE)), 1, 6);
    expect(diceIn(renderer)[0].material.opacity).toBe(1);
  });

  it('shows the dice of a roll that starts while the last roll is fading', async () => {
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    await finish(table.roll('mat', 1, 6, BASE));
    await vi.advanceTimersByTimeAsync(5000);
    await frames(32);
    expect(diceIn(renderer)[0].material.opacity).toBeLessThan(0.7);
    const rolling = table.roll('mat', 2, 6, BASE);
    await frames(40);
    expect(diceIn(renderer).map((die) => die.material.opacity)).toEqual([1, 1]);
    expectRolls(await finish(rolling), 2, 6);
  });

  it('leaves mid-roll by ending the roll and standing the tower back up', async () => {
    const unmount = table.mountMat(sizedContainer(800, 500));
    await table.setTower('castle-keep');
    const stands = placeTower(towerById('castle-keep'));
    const rolling = table.roll('mat', 1, 6, BASE);
    await frames(60);
    expect(modelAt(KEEP).position.distanceTo(new THREE.Vector3(stands.x, 0, stands.z))).toBeGreaterThan(0);
    unmount();
    await expect(rolling).resolves.toBeNull();
    expect(modelAt(KEEP).position.distanceTo(new THREE.Vector3(stands.x, 0, stands.z))).toBe(0);
    expect(diceIn(fakes.renderers[0])).toHaveLength(0);
  });

  it('dresses the mat, loading its rim as a model, and draws only the dressing asked for last', async () => {
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    const before = renderer.renders;
    await table.setMat({ ...FELT, surface: 'velvet', rim: 'wood' });
    expect(renderer.renders).toBe(before + 1);
    expect(fakes.loads).toEqual(['/mats/velvet-color.webp', '/mats/velvet-normal.webp', '/mats/rim-wood.glb']);
    expect(renderer.scene.children).toContain(modelAt('/mats/rim-wood.glb'));

    await Promise.all([table.setMat({ ...FELT, surface: 'stone', rim: 'leather' }), table.setMat(FELT)]);
    expect(renderer.renders).toBe(before + 2);
    expect(renderer.scene.children).not.toContain(modelAt('/mats/rim-wood.glb'));
    expect(renderer.scene.children).not.toContain(modelAt('/mats/rim-leather.glb'));
  });
});

describe('a mat dressing that could not be loaded', () => {
  it.each(['/mats/wood-color.webp', '/mats/rim-leather.glb'])('is loaded again the next time, for %s', async (url) => {
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    const before = renderer.renders;
    const dressing = { ...FELT, surface: 'wood', rim: 'leather' };
    fakes.failOnce.add(url);
    await expect(table.setMat(dressing)).rejects.toThrow(`could not load ${url}`);
    expect(renderer.renders).toBe(before);
    await table.setMat(dressing);
    expect(renderer.renders).toBe(before + 1);
    expect(fakes.loads.filter((loaded) => loaded === url)).toHaveLength(2);
    expect(renderer.scene.children).toContain(modelAt('/mats/rim-leather.glb'));
  });
});

describe('the dice tower', () => {
  it('stands on the mat where dice cannot pass, and goes away for none', async () => {
    table.mountMat(sizedContainer(800, 500));
    await table.setTower('castle-keep');
    const [renderer] = fakes.renderers;
    const keep = towerById('castle-keep');
    const stands = placeTower(keep);
    expect(fakes.loads).toEqual([KEEP]);
    expect(renderer.scene.children).toContain(modelAt(KEEP));
    expect([modelAt(KEEP).position.x, modelAt(KEEP).position.z, modelAt(KEEP).rotation.y]).toEqual([stands.x, stands.z, stands.turn]);

    expectRolls(await finish(table.roll('mat', 6, 6, BASE)), 6, 6);
    for (const die of diceIn(renderer)) {
      expect(Math.hypot(die.position.x - stands.x, die.position.z - stands.z)).toBeGreaterThan(keep.collider.radius);
    }

    await table.setTower('none');
    expect(renderer.scene.children).not.toContain(modelAt(KEEP));
  });

  it('eases the camera out to take in a tower, the same for every tower, and back in without one', async () => {
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    await table.setTower('none');
    const bare = renderer.camera.position.clone();

    await table.setTower('castle-keep');
    expect(renderer.camera.position.distanceTo(bare)).toBe(0);
    await frames(10);
    const halfway = renderer.camera.position.clone();
    await frames(30);
    const tall = renderer.camera.position.clone();
    expect(tall.y).toBeGreaterThan(halfway.y);
    expect(halfway.y).toBeGreaterThan(bare.y);

    await table.setTower('lighthouse');
    await frames(40);
    expect(renderer.camera.position.distanceTo(tall)).toBeCloseTo(0);
    await table.setTower('none');
    await frames(40);
    expect(renderer.camera.position.distanceTo(bare)).toBeCloseTo(0);
  });

  it('frames a tower that stood before the mat was mounted straight away, without easing', async () => {
    await table.setTower('castle-keep');
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    const framed = renderer.camera.position.clone();
    await frames(40);
    expect(renderer.camera.position.distanceTo(framed)).toBe(0);
    await table.setTower('none');
    await frames(40);
    expect(renderer.camera.position.y).toBeLessThan(framed.y);
  });

  it('jumps to the new framing when the mat is resized mid-zoom', async () => {
    table.mountMat(sizedContainer(800, 500));
    const [renderer] = fakes.renderers;
    const bare = renderer.camera.position.clone();
    await table.setTower('castle-keep');
    await frames(5);
    fakes.observers[0].callback();
    const snapped = renderer.camera.position.clone();
    const renders = renderer.renders;
    await frames(10);
    expect(renderer.renders).toBe(renders);
    expect(renderer.camera.position.distanceTo(snapped)).toBe(0);
    expect(snapped.y).toBeGreaterThan(bare.y);
  });

  it('tries a tower again after its model could not be loaded', async () => {
    table.mountMat(sizedContainer(800, 500));
    fakes.failOnce.add(KEEP);
    await expect(table.setTower('castle-keep')).rejects.toThrow(`could not load ${KEEP}`);
    await table.setTower('castle-keep');
    expect(fakes.loads).toEqual([KEEP, KEEP]);
    expect(fakes.renderers[0].scene.children).toContain(modelAt(KEEP));
  });

  it('keeps only the tower picked last when an earlier one loads late', async () => {
    table.mountMat(sizedContainer(800, 500));
    const release = hold('/towers/windmill.glb');
    const slow = table.setTower('windmill');
    await table.setTower('none');
    release();
    await slow;
    expect(fakes.renderers[0].scene.children).not.toContain(modelAt('/towers/windmill.glb'));
  });

  it('drops the dice into the tower, then lets them out of its door one after another', async () => {
    table.mountMat(sizedContainer(800, 500));
    await table.setTower('castle-keep');
    const [renderer] = fakes.renderers;
    const keep = towerById('castle-keep');
    const stands = placeTower(keep);
    const rolling = table.roll('mat', 2, 6, BASE);

    await frames(10);
    const dice = diceIn(renderer);
    expect(dice.map((die) => die.visible)).toEqual([true, true]);
    expect(dice[0].position.y).toBeGreaterThan(stands.entry.y);
    await frames(30);
    expect(dice.map((die) => die.visible)).toEqual([false, false]);
    expect(dice[0].scale.x).toBeLessThan(1);

    await frames(51);
    expect(dice.map((die) => die.visible)).toEqual([true, false]);
    expect(dice[0].scale.x).toBe(1);
    expect(Math.hypot(dice[0].position.x - stands.x, dice[0].position.z - stands.z)).toBeGreaterThan(keep.collider.radius);
    expect(dice[0].position.y).toBeLessThan(stands.entry.y);
    await frames(13);
    expect(dice.map((die) => die.visible)).toEqual([true, true]);

    expectRolls(await finish(rolling), 2, 6);
  });
});
