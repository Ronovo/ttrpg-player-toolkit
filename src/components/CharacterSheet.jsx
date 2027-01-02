import { useEffect, useRef, useState } from "react";
import useAccount from "../hooks/useAccount.jsx";
import { api } from "../lib/api.js";
import { NOT_OPENED, openSession } from "../sheet/session.js";
import { LoginLink } from "./AccountMenu.jsx";
import Confirm from "./Confirm.jsx";
import Icon from "./Icon.jsx";

// One uploaded sheet: the toolbar over its sheet session, and what that session reports.
function SheetView({ sheet }) {
  const container = useRef(null);
  const session = useRef(null);
  const [{ opened, status, error }, setState] = useState(NOT_OPENED);

  useEffect(() => {
    const started = openSession(container.current, sheet, setState);
    session.current = started;
    return () => started.close();
  }, [sheet]);

  return (
    <>
      <div className="sheet-toolbar">
        <span className="sheet-name">{sheet.name}</span>
        {opened && <span className="chip">{opened.pages} {opened.pages === 1 ? "page" : "pages"}</span>}
        <button type="button" className="secondary" aria-label="Zoom out" disabled={!opened} onClick={() => session.current.zoomOut()}>
          <Icon name="minus" />
        </button>
        <button type="button" className="secondary" aria-label="Zoom in" disabled={!opened} onClick={() => session.current.zoomIn()}>
          <Icon name="plus" />
        </button>
        <button type="button" className="secondary" disabled={!opened} onClick={() => session.current.fitWidth()}>Fit width</button>
        <button type="button" disabled={!opened} onClick={() => session.current.download()}>
          <Icon name="download" />
          Download
        </button>
        <span className="sheet-status" aria-live="polite">{status}</span>
      </div>
      {opened && !opened.fillable && <p className="form-note">This PDF has no form fields to fill in.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="sheet-stage">
        <div className="sheet-scroll" ref={container} />
      </div>
    </>
  );
}

// The logged-in account's sheet: uploading, replacing and removing it, and the reader once there is one.
function SheetShelf() {
  const [sheet, setSheet] = useState(undefined);
  const [error, setError] = useState("");
  const [replacing, setReplacing] = useState(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    api("/api/sheet").then((data) => setSheet(data.sheet)).catch((failure) => setError(failure.message));
  }, []);

  async function upload(file) {
    setReplacing(null);
    setError("");
    const form = new FormData();
    form.append("file", file);
    try {
      setSheet((await api("/api/sheet", { method: "PUT", body: form })).sheet);
    } catch (failure) {
      setError(failure.message);
    }
  }

  function choose(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    if (sheet) setReplacing(file);
    else upload(file);
  }

  async function remove() {
    setRemoving(false);
    try {
      await api("/api/sheet", { method: "DELETE" });
      setSheet(null);
    } catch (failure) {
      setError(failure.message);
    }
  }

  return (
    <>
      <div className="controls">
        <label className="file-button">
          <Icon name="upload" />
          Upload PDF
          <input type="file" accept=".pdf,application/pdf" className="visually-hidden" onChange={choose} />
        </label>
        {sheet && <button type="button" className="secondary" onClick={() => setRemoving(true)}>Remove</button>}
      </div>
      {replacing && (
        <Confirm
          text={`Replace ${sheet.name} with ${replacing.name}? What is filled in on ${sheet.name} goes with it.`}
          yes="Replace"
          no="Keep current"
          onYes={() => upload(replacing)}
          onNo={() => setReplacing(null)}
        />
      )}
      {removing && (
        <Confirm
          text={`Remove ${sheet.name} and everything filled in on it?`}
          yes="Remove"
          no="Keep"
          onYes={remove}
          onNo={() => setRemoving(false)}
        />
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {sheet === null && <p className="form-note">Upload a character sheet PDF. A fillable one can be filled in right here.</p>}
      {sheet && <SheetView key={sheet.id} sheet={sheet} />}
    </>
  );
}

export default function CharacterSheet() {
  const { account } = useAccount();
  return (
    <section className="panel character-sheet">
      <h2><Icon name="sheet" />Character Sheet</h2>
      {!account.enabled && (
        <p className="form-note">
          The character sheet is kept with a portfolio account, and portfolio login is not turned on for this server.
        </p>
      )}
      {account.enabled && !account.username && (
        <div className="sheet-login">
          <p>Log in with your portfolio account to keep a character sheet.</p>
          <LoginLink />
        </div>
      )}
      {account.username && <SheetShelf />}
    </section>
  );
}
