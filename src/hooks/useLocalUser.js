import { useEffect, useRef, useState } from 'react';
import { createDefaultUserData, createLocalUserStore, STORAGE_KEY } from '../lib/local-user-store.mjs';

function browserStore() {
  let storage;
  try { storage = window.localStorage; } catch { /* The adapter reports blocked storage. */ }
  return createLocalUserStore(storage);
}

export default function useLocalUser() {
  const [store] = useState(browserStore);
  const [snapshot, setSnapshot] = useState(() => ({ ...store.load(), revision: 0 }));
  const latest = useRef(snapshot);
  function publish(next) {
    latest.current = next;
    setSnapshot(next);
  }
  function update(change) {
    const current = latest.current;
    const value = typeof change === 'function' ? change(current.data) : change;
    const result = store.save(value);
    // A storage failure must not discard the user's current in-memory work.
    publish({ ...current, data: result.data, error: result.error });
    return result.ok;
  }
  function clear() {
    const result = store.clear();
    if (result.ok) publish({ data: createDefaultUserData(), error: null, revision: latest.current.revision + 1 });
    else publish({ ...latest.current, error: result.error });
    return result.ok;
  }
  useEffect(() => {
    function sync(event) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      let storage;
      try { storage = window.localStorage; } catch { return; }
      if (event.storageArea !== storage) return;
      const next = { ...store.load(), revision: latest.current.revision + 1 };
      latest.current = next;
      setSnapshot(next);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [store]);
  function download() {
    const blob = new Blob([store.exportData(latest.current.data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'niveshmitra-local-data.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { ...snapshot, update, clear, download, getCurrent: () => latest.current.data, retry: () => update(latest.current.data) };
}
