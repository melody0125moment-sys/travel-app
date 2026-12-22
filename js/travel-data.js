export const STORAGE_KEY = 'voyage_log_custom_data_v1';

export function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  return `${city.country_code || ''}__${name}`;
}

export function getUniqueCountryCities(travelData, countryCode) {
  const raw = (travelData.cities || []).filter((c) => c.country_code === countryCode);
  const unique = [];
  const seen = new Set();

  for (const c of raw) {
    const key = getCityDedupKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }
  return unique;
}

export function mergeSavedData(baseData) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return baseData;
    const saved = JSON.parse(raw);

    const countryMap = new Map((baseData.countries || []).map((c) => [c.country_code, { ...c }]));
    (saved.countries || []).forEach((c) => {
      const prev = countryMap.get(c.country_code) || {};
      countryMap.set(c.country_code, {
        ...prev,
        ...c,
        visits: Array.isArray(c.visits) ? c.visits : prev.visits || []
      });
    });

    const cityMap = new Map();
    const putCity = (c) => {
      const key = getCityDedupKey(c);
      const prev = cityMap.get(key);
      if (!prev) {
        cityMap.set(key, { ...c });
        return;
      }
      const mergedPhotos = [...(prev.photos || []), ...(c.photos || [])].filter(
        (p, idx, arr) => arr.findIndex((x) => x.url === p.url) === idx
      );
      const mergedSpots = [...(prev.spots || []), ...(c.spots || [])];
      cityMap.set(key, {
        ...prev,
        ...c,
        visit_count: Math.max(prev.visit_count || 1, c.visit_count || 1),
        photos: mergedPhotos,
        spots: mergedSpots
      });
    };

    (baseData.cities || []).forEach(putCity);
    (saved.cities || []).forEach(putCity);

    return {
      countries: Array.from(countryMap.values()),
      cities: Array.from(cityMap.values())
    };
  } catch (_) {
    return baseData;
  }
}

export async function loadTravelData(dataJsonUrl = 'data.json') {
  try {
    const res = await fetch(dataJsonUrl);
    const baseData = res.ok ? await res.json() : { countries: [], cities: [] };
    return mergeSavedData(baseData);
  } catch (err) {
    console.warn('data.json 読み込み失敗:', err);
    return { countries: [], cities: [] };
  }
}