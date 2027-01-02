// What `cache` (a Map) holds under `key`; when it holds nothing, load() is started and its promise kept there.
// A load that fails is forgotten again, so the next call starts a new one.
export function cached(cache, key, load) {
  if (!cache.has(key)) {
    const loading = load();
    cache.set(key, loading);
    loading.catch(() => cache.delete(key));
  }
  return cache.get(key);
}
