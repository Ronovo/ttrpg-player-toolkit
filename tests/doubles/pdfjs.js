// Stands in for pdf.js, its viewer and its worker's address wherever the PDF reader imports them (see
// vitest.config.js), since pdf.js needs a real browser. It records what the reader asks of it, and a test says
// which document opens next with getDocument.mockReturnValue(loadingTask(fakePdf())).
import { vi } from 'vitest';

export const fakes = { viewers: [], links: [], buses: [] };

export const AnnotationEditorType = { DISABLE: -1 };
export const AnnotationMode = { ENABLE_FORMS: 2 };
export const GlobalWorkerOptions = {};
export const getDocument = vi.fn();

export class EventBus {
  constructor() {
    this.handlers = {};
    fakes.buses.push(this);
  }
  on(name, handler) { this.handlers[name] = handler; }
}

export class PDFLinkService {
  constructor(options) {
    this.options = options;
    fakes.links.push(this);
  }
  setViewer(viewer) { this.viewer = viewer; }
  setDocument(pdf) { this.pdf = pdf; }
}

export class PDFViewer {
  constructor(options) {
    this.options = options;
    this.currentScaleValue = 'auto';
    this.increaseScale = vi.fn();
    this.decreaseScale = vi.fn();
    this.cleanup = vi.fn();
    fakes.viewers.push(this);
  }
  setDocument(pdf) { this.pdf = pdf; }
}

export default '/assets/pdf.worker.js';

// Behaves like pdf.js's AnnotationStorage: onSetModified fires on the first change after resetModified.
class Storage {
  map = new Map();
  modified = false;
  onSetModified = null;
  get size() { return this.map.size; }
  setValue(id, value) {
    const old = this.map.get(id);
    if (old) Object.assign(old, value);
    else this.map.set(id, value);
    if (!this.modified) {
      this.modified = true;
      this.onSetModified?.();
    }
  }
  resetModified() { this.modified = false; }
  get serializable() { return { map: this.map.size ? new Map(this.map) : null }; }
}

export function fakePdf(info = { IsAcroFormPresent: true }, numPages = 3) {
  return {
    numPages,
    annotationStorage: new Storage(),
    getMetadata: vi.fn(async () => ({ info })),
    saveDocument: vi.fn(async () => new Uint8Array([1, 2])),
    getData: vi.fn(async () => new Uint8Array([3])),
  };
}

// What getDocument hands back: pdf.js frees a document through its loading task, not the document itself.
export function loadingTask(pdf) {
  return { promise: Promise.resolve(pdf), destroy: vi.fn() };
}

export function forgetFakes() {
  Object.values(fakes).forEach((list) => list.splice(0));
  getDocument.mockReset();
}
