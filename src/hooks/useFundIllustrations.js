import { useEffect, useState } from 'react';

export default function useFundIllustrations(items, { enabled = true, refreshKey = '' } = {}) {
  const signature = JSON.stringify({ items });
  const [response, setResponse] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !items.length) { setBusy(false); return; }
    const controller = new AbortController();
    let active = true;
    setBusy(true); setError('');
    const timer = setTimeout(async () => {
      try {
        const result = await fetch('/api/fund-illustrations', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: signature, signal: controller.signal,
        });
        const body = await result.json();
        if (!result.ok || !Array.isArray(body.illustrations)) throw new Error('Fund illustrations are unavailable.');
        if (active) setResponse({ signature, refreshKey, values: body.illustrations });
      } catch (failure) {
        if (active && failure.name !== 'AbortError') setError('Fund illustrations are unavailable.');
      } finally { if (active) setBusy(false); }
    }, 160);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [signature, refreshKey, attempt, enabled]);
  const current = response?.signature === signature && response?.refreshKey === refreshKey;
  return { illustrations: new Map((current ? response.values : []).map(item => [item.schemeId, item])),
    busy, error, retry: () => setAttempt(value => value + 1) };
}
