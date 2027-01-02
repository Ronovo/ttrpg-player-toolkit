import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from '../src/lib/download.js';
import { NOT_OPENED, openSession } from '../src/sheet/session.js';
import { fakePdf, fakes, forgetFakes, getDocument, loadingTask } from './doubles/pdfjs.js';
import { PDF_BYTES, SHEET, empty, json, pdfResponse, serve } from './fakeServer.js';

vi.mock('../src/lib/download.js', () => ({ downloadFile: vi.fn() }));

const FILE = 'GET /api/sheet/s1/file';
const VALUES = 'PUT /api/sheet/s1/values';
const GONE = 'This sheet was replaced or removed somewhere else. Reload to see the current one.';

const settle = () => new Promise((resolve) => { setTimeout(resolve); });

// A session on SHEET that has not opened its PDF yet, with every state it reports.
function start(routes = {}, task = loadingTask(fakePdf())) {
  getDocument.mockReturnValue(task);
  const calls = serve({ [FILE]: pdfResponse, ...routes });
  const states = [];
  const box = document.createElement('div');
  const session = openSession(box, SHEET, (state) => states.push(state));
  return { box, calls, session, states, saves: () => calls.filter((call) => call.key === VALUES) };
}

// The same session once its PDF shows. `type` changes a field the way pdf.js does when the player types.
async function open(routes = {}) {
  const pdf = fakePdf();
  const started = start(routes, loadingTask(pdf));
  await vi.waitFor(() => expect(started.states).toHaveLength(1));
  return { ...started, pdf, type: (text) => pdf.annotationStorage.setValue('4R', { value: text }) };
}

beforeEach(() => {
  forgetFakes();
  downloadFile.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a sheet session', () => {
  it('opens the sheet\'s own file with its saved values and reports its pages', async () => {
    const { box, calls, pdf, states } = await open();
    expect(NOT_OPENED).toEqual({ opened: null, status: '', error: '' });
    expect(states).toEqual([{ opened: { pages: 3, fillable: true }, status: '', error: '' }]);
    expect(calls.map((call) => call.key)).toEqual([FILE]);
    expect(getDocument).toHaveBeenCalledWith({ data: PDF_BYTES });
    expect(fakes.viewers[0].options.container).toBe(box);
    expect(pdf.annotationStorage.map.get('4R')).toEqual({ value: 'Thorin' });
  });

  it('saves two seconds after the first change that is not saved yet, however long the typing goes on', async () => {
    const { saves, states, type } = await open({ [VALUES]: () => empty() });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('G');
    expect(states.at(-1).status).toBe('Not saved yet');
    await vi.advanceTimersByTimeAsync(1500);
    type('Gimli');
    await vi.advanceTimersByTimeAsync(499);
    expect(saves()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(saves().map((call) => [call.init.body, call.init.headers])).toEqual(
      [['{"4R":{"value":"Gimli"}}', { 'X-Requested-With': 'fetch' }]]);
    expect(states.slice(-2).map((state) => state.status)).toEqual(['Saving...', 'Saved']);

    type('Gimli, son of Gloin');
    expect(states.at(-1).status).toBe('Not saved yet');
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves().map((call) => call.init.body)).toEqual(
      ['{"4R":{"value":"Gimli"}}', '{"4R":{"value":"Gimli, son of Gloin"}}']);
  });

  it('saves a waiting change straight away on close, closes the reader and reports nothing more', async () => {
    const { box, saves, session, states, type } = await open({ [VALUES]: () => empty() });
    type('Gimli');
    const reported = states.length;
    session.close();
    expect(saves().map((call) => call.init.body)).toEqual(['{"4R":{"value":"Gimli"}}']);
    expect([fakes.viewers[0].cleanup.mock.calls.length, box.childElementCount]).toEqual([1, 0]);
    await settle();
    expect(states).toHaveLength(reported);
  });

  it('saves nothing on close when nothing is waiting', async () => {
    const { saves, session } = await open({ [VALUES]: () => empty() });
    session.close();
    expect(saves()).toHaveLength(0);
  });

  it('reports a save the server refused, and saves again at the next change', async () => {
    const { saves, states, type } = await open({
      [VALUES]: () => json({ error: 'The sheet\'s values are too big to save.' }, 400),
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('Gimli');
    await vi.advanceTimersByTimeAsync(2000);
    expect([states.at(-1).status, states.at(-1).error]).toEqual(['', 'The sheet\'s values are too big to save.']);
    type('Gim');
    expect(states.at(-1).status).toBe('Not saved yet');
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves()).toHaveLength(2);
  });

  it('stops saving once the server says the sheet is gone', async () => {
    const { saves, session, states, type } = await open({ [VALUES]: () => json({ error: 'Not Found' }, 404) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('Gimli');
    await vi.advanceTimersByTimeAsync(2000);
    expect([states.at(-1).status, states.at(-1).error]).toEqual(['', GONE]);
    const reported = states.length;
    type('Gim');
    await vi.advanceTimersByTimeAsync(2000);
    session.close();
    expect([saves().length, states.length]).toEqual([1, reported]);
  });

  it('says nothing when the last save of a closed session is refused', async () => {
    const { saves, session, states, type } = await open({ [VALUES]: () => json({ error: 'Not Found' }, 404) });
    type('Gimli');
    const reported = states.length;
    session.close();
    await settle();
    expect([saves().length, states.length]).toEqual([1, reported]);
  });

  it('zooms, fits the width and downloads the PDF filled in under the sheet\'s name', async () => {
    const { session } = await open();
    const [viewer] = fakes.viewers;
    session.zoomIn();
    session.zoomOut();
    viewer.currentScaleValue = 1.5;
    session.fitWidth();
    expect([viewer.increaseScale.mock.calls.length, viewer.decreaseScale.mock.calls.length, viewer.currentScaleValue])
      .toEqual([1, 1, 'page-width']);
    session.download();
    await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledWith(new Uint8Array([1, 2]), 'Thorin.pdf', 'application/pdf'));
  });

  it('says when the PDF cannot be prepared for download', async () => {
    const { pdf, session, states } = await open();
    pdf.saveDocument.mockRejectedValue(new Error('worker gone'));
    session.download();
    await vi.waitFor(() => expect(states.at(-1).error).toBe('The PDF could not be prepared for download.'));
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('says when the PDF cannot be fetched or opened', async () => {
    const missing = start({ [FILE]: () => new Response('', { status: 404, statusText: 'Not Found' }) });
    await vi.waitFor(() => expect(missing.states).toEqual([{ opened: null, status: '', error: 'That PDF could not be opened.' }]));
    expect(getDocument).not.toHaveBeenCalled();

    const broken = start({}, { promise: Promise.reject(new Error('Invalid PDF structure.')), destroy: vi.fn() });
    await vi.waitFor(() => expect(broken.states).toEqual([{ opened: null, status: '', error: 'That PDF could not be opened.' }]));
  });

  it('opens nothing when it closes while the file is still on its way', async () => {
    let sendFile;
    const { session, states } = start({ [FILE]: () => new Promise((resolve) => { sendFile = resolve; }) });
    await vi.waitFor(() => expect(sendFile).toBeTypeOf('function'));
    session.close();
    sendFile(pdfResponse());
    await settle();
    expect(getDocument).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });

  it('closes a reader that finishes opening after the session closed', async () => {
    let finishOpening;
    const task = { promise: new Promise((resolve) => { finishOpening = resolve; }), destroy: vi.fn() };
    const { box, session, states } = start({}, task);
    await vi.waitFor(() => expect(getDocument).toHaveBeenCalled());
    session.close();
    finishOpening(fakePdf());
    await vi.waitFor(() => expect(task.destroy).toHaveBeenCalled());
    expect([box.childElementCount, states]).toEqual([0, []]);
  });
});
