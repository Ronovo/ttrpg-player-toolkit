// One open character sheet: its PDF shown in the reader, what is typed into it saved to the server, and its
// download.
import { api } from "../lib/api.js";
import { downloadFile } from "../lib/download.js";

const SAVE_DELAY_MS = 2000;
const PDF_TYPE = "application/pdf";
const NOT_FOUND = 404;
const GONE = "This sheet was replaced or removed somewhere else. Reload to see the current one.";

export const NOT_OPENED = { opened: null, status: "", error: "" };

function loadReader() {
  return import("./reader.js");
}

// Opens `sheet`, as the server lists it, in `container`, which must be absolutely positioned. `onState` gets
// { opened, status, error } each time one of them changes; `opened` becomes { pages, fillable } once the PDF
// shows. What is typed is saved SAVE_DELAY_MS after the first change not saved yet, and straight away by close().
export function openSession(container, sheet, onState) {
  let state = NOT_OPENED;
  let reader = null;
  let timer = null;
  let closed = false;
  let gone = false;

  function report(changes) {
    if (closed) {
      return;
    }
    state = { ...state, ...changes };
    onState(state);
  }

  function save() {
    timer = null;
    report({ status: "Saving..." });
    api(`/api/sheet/${sheet.id}/values`, { method: "PUT", body: JSON.stringify(reader.values()) }).then(
      () => report({ status: "Saved" }),
      (error) => {
        gone = error.status === NOT_FOUND;
        report({ status: "", error: gone ? GONE : error.message });
      },
    );
  }

  function changed() {
    if (gone) {
      return;
    }
    report({ status: "Not saved yet" });
    timer = setTimeout(save, SAVE_DELAY_MS);
  }

  async function open() {
    const response = await fetch(`/api/sheet/${sheet.id}/file`);
    if (!response.ok) {
      throw new Error(response.statusText);
    }
    const [bytes, { openSheet }] = await Promise.all([response.arrayBuffer(), loadReader()]);
    if (closed) {
      return;
    }
    const handle = await openSheet(container, new Uint8Array(bytes), sheet.values, changed);
    if (closed) {
      handle.close();
      return;
    }
    reader = handle;
    report({ opened: { pages: handle.pages, fillable: handle.fillable } });
  }

  open().catch(() => report({ error: "That PDF could not be opened." }));

  return {
    zoomIn: () => reader.zoomIn(),
    zoomOut: () => reader.zoomOut(),
    fitWidth: () => reader.fitWidth(),
    download() {
      reader.filled()
        .then((bytes) => downloadFile(bytes, sheet.name, PDF_TYPE))
        .catch(() => report({ error: "The PDF could not be prepared for download." }));
    },
    close() {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        save();
      }
      reader?.close();
    },
  };
}
