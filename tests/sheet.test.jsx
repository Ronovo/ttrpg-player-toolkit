import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CharacterSheet from '../src/components/CharacterSheet.jsx';
import { AccountProvider } from '../src/hooks/useAccount.jsx';
import { downloadFile } from '../src/lib/download.js';
import { fakePdf, fakes, forgetFakes, getDocument, loadingTask } from './doubles/pdfjs.js';
import { LOGGED_IN, LOGGED_OUT, PDF_BYTES, SHEET, empty, json, pdfResponse, serve } from './fakeServer.js';

vi.mock('../src/lib/download.js', () => ({ downloadFile: vi.fn() }));

const NEXT = { id: 's2', name: 'Gimli.pdf', size: 4, values: {} };
const SAVE = 'PUT /api/sheet/s1/values';
const SAVE_NEXT = 'PUT /api/sheet/s2/values';

function show() {
  return render(<AccountProvider><CharacterSheet /></AccountProvider>);
}

// The PDF the reader opens next, with `type` changing a field the way pdf.js does when the player types.
function nextPdf(info, pages) {
  const pdf = fakePdf(info, pages);
  getDocument.mockReturnValue(loadingTask(pdf));
  return { pdf, type: (text) => act(() => pdf.annotationStorage.setValue('4R', { value: text })) };
}

// The tab, logged in, with SHEET already uploaded and showing in the reader.
async function openSheet(routes = {}) {
  const opened = nextPdf();
  const calls = serve({
    'GET /api/me': () => json(LOGGED_IN),
    'GET /api/dice': () => json({ sets: [] }),
    'GET /api/sheet': () => json({ sheet: SHEET }),
    'GET /api/sheet/s1/file': pdfResponse,
    'GET /api/sheet/s2/file': pdfResponse,
    ...routes,
  });
  const view = show();
  await screen.findByText('3 pages');
  return { ...opened, calls, view, viewer: fakes.viewers[0], sent: (key) => calls.filter((call) => call.key === key) };
}

const button = (name) => screen.getByRole('button', { name });
const pick = (name) => fireEvent.change(document.querySelector('input[type="file"]'), {
  target: { files: name ? [new File(['%PDF'], name, { type: 'application/pdf' })] : [] },
});

beforeEach(() => {
  forgetFakes();
  downloadFile.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the character sheet tab', () => {
  it('explains that it needs portfolio login when the server has none', async () => {
    serve({ 'GET /api/me': () => json({ enabled: false }) });
    show();
    expect(await screen.findByText(/portfolio login is not turned on/)).toBeTruthy();
  });

  it('asks a logged-out player to log in', async () => {
    serve({ 'GET /api/me': () => json(LOGGED_OUT), 'GET http://portfolio.test/sso/me': () => json({}) });
    show();
    expect(await screen.findByText('Log in with your portfolio account to keep a character sheet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Log in with portfolio account' }).getAttribute('href')).toBe('/sso/login');
  });

  it('uploads a first sheet and opens it in the reader', async () => {
    const { pdf } = nextPdf({}, 1);
    const calls = serve({
      'GET /api/me': () => json(LOGGED_IN),
      'GET /api/dice': () => json({ sets: [] }),
      'GET /api/sheet': () => json({ sheet: null }),
      'PUT /api/sheet': () => json({ sheet: NEXT }),
      'GET /api/sheet/s2/file': pdfResponse,
    });
    show();
    expect(await screen.findByText(/Upload a character sheet PDF/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    pick('');
    pick('Gimli.pdf');
    expect(await screen.findByText('1 page')).toBeTruthy();
    const upload = calls.find((call) => call.key === 'PUT /api/sheet').init;
    expect([upload.body.get('file').name, upload.headers]).toEqual(['Gimli.pdf', { 'X-Requested-With': 'fetch' }]);
    const box = document.querySelector('.sheet-scroll');
    expect([fakes.viewers[0].options.container, box.firstElementChild.className]).toEqual([box, 'pdfViewer']);
    expect(getDocument).toHaveBeenCalledWith({ data: PDF_BYTES });
    expect(pdf.annotationStorage.size).toBe(0);
    expect(screen.getByText('This PDF has no form fields to fill in.')).toBeTruthy();
  });

  it('opens the saved sheet with its values, zooms and downloads it filled in', async () => {
    const { pdf, viewer } = await openSheet();
    expect(pdf.annotationStorage.map.get('4R')).toEqual({ value: 'Thorin' });
    expect(screen.getByText('Thorin.pdf')).toBeTruthy();
    expect(screen.queryByText(/no form fields/)).toBeNull();
    fireEvent.click(button('Zoom in'));
    fireEvent.click(button('Zoom out'));
    viewer.currentScaleValue = 1.5;
    fireEvent.click(button('Fit width'));
    expect([viewer.increaseScale.mock.calls.length, viewer.decreaseScale.mock.calls.length, viewer.currentScaleValue])
      .toEqual([1, 1, 'page-width']);
    fireEvent.click(button('Download'));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith(new Uint8Array([1, 2]), 'Thorin.pdf', 'application/pdf'));
  });

  it('shows what is typed as not saved yet, then as saved two seconds later', async () => {
    const { sent, type } = await openSheet({ [SAVE]: () => empty() });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('Gimli');
    expect(screen.getByText('Not saved yet')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(sent(SAVE)).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
    expect(sent(SAVE).map((call) => call.init.body)).toEqual(['{"4R":{"value":"Gimli"}}']);
  });

  it('saves a waiting change straight away when the tab closes, and closes the reader', async () => {
    const { sent, type, view, viewer } = await openSheet({ [SAVE]: () => empty() });
    type('Gimli');
    view.unmount();
    expect(sent(SAVE)).toHaveLength(1);
    expect(viewer.cleanup).toHaveBeenCalled();
  });

  it('says when a save fails', async () => {
    const { type } = await openSheet({ [SAVE]: () => json({ error: 'The sheet\'s values are too big to save.' }, 400) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    type('Gimli');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();
    expect((await screen.findByRole('alert')).textContent).toBe('The sheet\'s values are too big to save.');
    expect(screen.queryByText('Saving...')).toBeNull();
  });

  it('asks before replacing the sheet, then opens the new one', async () => {
    const { sent, viewer } = await openSheet({ 'PUT /api/sheet': () => json({ sheet: NEXT }) });
    pick('Gimli.pdf');
    expect(screen.getByText('Replace Thorin.pdf with Gimli.pdf? What is filled in on Thorin.pdf goes with it.')).toBeTruthy();
    fireEvent.click(button('Keep current'));
    expect(sent('PUT /api/sheet')).toHaveLength(0);
    pick('Gimli.pdf');
    nextPdf(undefined, 5);
    fireEvent.click(button('Replace'));
    expect(await screen.findByText('5 pages')).toBeTruthy();
    expect(viewer.cleanup).toHaveBeenCalled();
    expect(screen.getByText('Gimli.pdf')).toBeTruthy();
  });

  it('asks before removing the sheet', async () => {
    const { sent, viewer } = await openSheet({ 'DELETE /api/sheet': () => empty() });
    fireEvent.click(button('Remove'));
    fireEvent.click(button('Keep'));
    expect(sent('DELETE /api/sheet')).toHaveLength(0);
    fireEvent.click(button('Remove'));
    expect(screen.getByText('Remove Thorin.pdf and everything filled in on it?')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    expect(await screen.findByText(/Upload a character sheet PDF/)).toBeTruthy();
    expect(viewer.cleanup).toHaveBeenCalled();
    expect(sent('DELETE /api/sheet')[0].init.headers).toEqual({ 'X-Requested-With': 'fetch' });
  });

  it('sends the replaced sheet\'s last save to that sheet, and says nothing when it is refused', async () => {
    const { sent, type } = await openSheet({
      'PUT /api/sheet': () => json({ sheet: NEXT }),
      [SAVE]: () => json({ error: 'Not Found' }, 404),
      [SAVE_NEXT]: () => empty(),
    });
    type('Thorin Oakenshield');
    pick('Gimli.pdf');
    const next = nextPdf(undefined, 5);
    fireEvent.click(button('Replace'));
    expect(await screen.findByText('5 pages')).toBeTruthy();
    expect(sent(SAVE).map((call) => call.init.body)).toEqual(['{"4R":{"value":"Thorin Oakenshield"}}']);
    expect([sent(SAVE_NEXT).length, screen.queryByRole('alert')]).toEqual([0, null]);

    next.type('Gimli');
    cleanup();
    expect(sent(SAVE_NEXT).map((call) => call.init.body)).toEqual(['{"4R":{"value":"Gimli"}}']);
  });

  it('says nothing when the removed sheet\'s last save is refused', async () => {
    const { sent, type } = await openSheet({
      'DELETE /api/sheet': () => empty(),
      [SAVE]: () => json({ error: 'Not Found' }, 404),
    });
    type('Thorin Oakenshield');
    fireEvent.click(button('Remove'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    expect(await screen.findByText(/Upload a character sheet PDF/)).toBeTruthy();
    expect([sent(SAVE).length, screen.queryByRole('alert')]).toEqual([1, null]);
  });

  it('shows why the server refused to load, upload or remove a sheet', async () => {
    serve({
      'GET /api/me': () => json(LOGGED_IN),
      'GET /api/dice': () => json({ sets: [] }),
      'GET /api/sheet': () => json({ error: 'The server answered 500.' }, 500),
    });
    show();
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500.');
    cleanup();

    const { sent, type } = await openSheet({
      'PUT /api/sheet': () => json({ error: 'That file is not a PDF.' }, 400),
      'DELETE /api/sheet': () => json({ error: 'Gone wrong.' }, 500),
      [SAVE]: () => empty(),
    });
    pick('notes.pdf');
    fireEvent.click(button('Replace'));
    expect((await screen.findByRole('alert')).textContent).toBe('That file is not a PDF.');
    fireEvent.click(button('Remove'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Gone wrong.'));
    expect(screen.getByText('3 pages')).toBeTruthy();
    type('Gimli');
    cleanup();
    expect(sent(SAVE)).toHaveLength(1);
  });

  it('says when the PDF cannot be opened or prepared for download', async () => {
    serve({
      'GET /api/me': () => json(LOGGED_IN),
      'GET /api/dice': () => json({ sets: [] }),
      'GET /api/sheet': () => json({ sheet: SHEET }),
      'GET /api/sheet/s1/file': () => new Response('', { status: 404, statusText: 'Not Found' }),
    });
    show();
    expect((await screen.findByRole('alert')).textContent).toBe('That PDF could not be opened.');
    expect(button('Download').disabled).toBe(true);
    cleanup();

    const { pdf } = await openSheet();
    pdf.saveDocument.mockRejectedValue(new Error('worker gone'));
    fireEvent.click(button('Download'));
    expect((await screen.findByRole('alert')).textContent).toBe('The PDF could not be prepared for download.');
  });
});
