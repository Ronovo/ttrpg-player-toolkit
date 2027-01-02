import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSheet } from '../src/sheet/reader.js';
import { GlobalWorkerOptions, fakePdf, fakes, forgetFakes, getDocument, loadingTask } from './doubles/pdfjs.js';

const container = () => document.createElement('div');

beforeEach(forgetFakes);

describe('the PDF reader', () => {
  it('points pdf.js at its worker', () => {
    expect(GlobalWorkerOptions.workerSrc).toBe('/assets/pdf.worker.js');
  });

  it('opens the PDF with live form fields, fills in the saved values and fits the page width', async () => {
    const pdf = fakePdf();
    getDocument.mockReturnValue(loadingTask(pdf));
    const box = container();
    const data = new Uint8Array([9]);
    const onChange = vi.fn();
    const sheet = await openSheet(box, data, { '4R': { value: 'Thorin' } }, onChange);

    expect(getDocument).toHaveBeenCalledWith({ data });
    const [viewer] = fakes.viewers;
    expect([box.childElementCount, box.firstElementChild.className]).toEqual([1, 'pdfViewer']);
    expect(viewer.options).toEqual(expect.objectContaining({
      container: box, viewer: box.firstElementChild, annotationMode: 2, annotationEditorMode: -1,
      eventBus: fakes.buses[0], linkService: fakes.links[0],
    }));
    expect([fakes.links[0].viewer, fakes.links[0].pdf, viewer.pdf]).toEqual([viewer, pdf, pdf]);
    expect(pdf.annotationStorage.map.get('4R')).toEqual({ value: 'Thorin' });
    expect(onChange).not.toHaveBeenCalled();
    expect([sheet.pages, sheet.fillable]).toEqual([3, true]);

    fakes.buses[0].handlers.pagesinit();
    expect(viewer.currentScaleValue).toBe('page-width');
    pdf.annotationStorage.setValue('4R', { value: 'Gimli' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('tells a PDF with an XFA form or no form at all apart', async () => {
    for (const [info, fillable] of [[{ IsXFAPresent: true }, true], [{}, false]]) {
      getDocument.mockReturnValue(loadingTask(fakePdf(info)));
      expect((await openSheet(container(), new Uint8Array(), {}, vi.fn())).fillable).toBe(fillable);
    }
  });

  it('hands out a copy of the typed values and waits for the next change before calling again', async () => {
    const pdf = fakePdf();
    getDocument.mockReturnValue(loadingTask(pdf));
    const onChange = vi.fn();
    const sheet = await openSheet(container(), new Uint8Array(), {}, onChange);
    expect(sheet.values()).toEqual({});

    pdf.annotationStorage.setValue('4R', { value: 'Thorin' });
    pdf.annotationStorage.setValue('4R', { value: 'Thorin Oak' });
    expect(onChange).toHaveBeenCalledTimes(1);
    const values = sheet.values();
    pdf.annotationStorage.setValue('4R', { value: 'Thorin Oakenshield' });
    expect(values).toEqual({ '4R': { value: 'Thorin Oak' } });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('zooms, fits the width, writes the filled PDF and closes', async () => {
    const pdf = fakePdf();
    const task = loadingTask(pdf);
    getDocument.mockReturnValue(task);
    const box = container();
    const sheet = await openSheet(box, new Uint8Array(), {}, vi.fn());
    const [viewer] = fakes.viewers;
    sheet.zoomIn();
    sheet.zoomOut();
    viewer.currentScaleValue = 1.5;
    sheet.fitWidth();
    expect([viewer.increaseScale.mock.calls.length, viewer.decreaseScale.mock.calls.length, viewer.currentScaleValue])
      .toEqual([1, 1, 'page-width']);

    expect(await sheet.filled()).toEqual(new Uint8Array([3]));
    pdf.annotationStorage.setValue('4R', { value: 'Thorin' });
    expect(await sheet.filled()).toEqual(new Uint8Array([1, 2]));

    sheet.close();
    expect([pdf.annotationStorage.onSetModified, viewer.cleanup.mock.calls.length, task.destroy.mock.calls.length])
      .toEqual([null, 1, 1]);
    expect(box.childElementCount).toBe(0);
  });
});
