import { useCallback, useEffect, useMemo, useState } from "react";

function parseStored(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// A value kept in localStorage as JSON. `read` is given what was stored, or null when nothing readable was, and
// returns the value to use. It must be the same function on every render. Setting null clears the value.
export function useStoredJson(key, read) {
  const [text, setText] = useStoredState(key, "");
  const value = useMemo(() => read(parseStored(text)), [read, text]);
  const setValue = useCallback((next) => setText(next === null ? "" : JSON.stringify(next)), [setText]);
  return [value, setValue];
}

export default function useStoredState(key, initialValue, allowedValues) {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) ?? initialValue;
    } catch {
      // Storage is blocked; start from the default for this visit.
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage is full or blocked; the value still lasts until the page is closed.
    }
  }, [key, value]);

  const allowed = !allowedValues || allowedValues.includes(value);
  return [allowed ? value : initialValue, setValue];
}
