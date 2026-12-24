const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, { timeoutMs = 2500, maxRetries = 2 } = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) return await res.json();

      const isTransient = [429, 502, 503, 504].includes(res.status);
      if (!isTransient || attempt === maxRetries) {
        const err = new Error(`Geocoding provider returned HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
    } catch (err) {
      clearTimeout(timer);
      const isRetryable = err.name === "AbortError" || !err.status || [429, 502, 503, 504].includes(err.status);
      if (!isRetryable || attempt === maxRetries) throw err;
    }

    // Exponential backoff + jitter
    const backoff = 200 * 2 ** attempt + Math.floor(Math.random() * 100);
    await sleep(backoff);
  }
}

export async function autocompleteAddress(query) {
  if (process.env.SIMULATE_GEOCODE_FAILURE === "true") {
    const err = new Error("Simulated geocoding outage");
    err.status = 503;
    throw err;
  }

  const key = query.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (!token || token.includes("your_mapbox")) {
    throw new Error("MAPBOX_ACCESS_TOKEN is missing in .env");
  }

  const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(query)}&autocomplete=true&limit=5&access_token=${encodeURIComponent(token)}`;
  const json = await fetchWithRetry(url);

  const normalized = (json.features || []).map((f) => ({
    placeId: f.id,
    label: f.properties?.full_address || f.properties?.name || "Unknown address",
    lng: f.geometry?.coordinates?.[0],
    lat: f.geometry?.coordinates?.[1],
    postalCode: f.properties?.context?.postcode?.name || null
  })).filter((x) => typeof x.lat === "number" && typeof x.lng === "number");

  cache.set(key, { data: normalized, expiresAt: Date.now() + CACHE_TTL_MS });
  return normalized;
}