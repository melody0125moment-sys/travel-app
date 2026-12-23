export const STORAGE_KEY = 'voyage_log_custom_data_v1';
export const SHEET_CACHE_KEY = 'voyage_log_sheet_cache_v1';
export const FORCE_REFRESH_KEY = 'voyage_force_refresh';
export const FORCE_REFRESH_CITY_KEY = 'voyage_force_refresh_city';
export const STAY_GAP_DAYS = 7;

// GAS WebアプリのURLをここに設定（空文字なら data.json + localStorage のみで動作）
export const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbxRYNaaKvkHufSS9aSC2xMsTLgU7mEWBjZ5C-t47BLu_3m6DOl3GBY-uVyLQ18vE4WGyA/exec';

export function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  const kind = (city.place_type || 'city').trim().toLowerCase();
  const statePart = String(city.state || '').trim().toLowerCase();
  return `${city.country_code || ''}__${kind}__${name}__${statePart}`;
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

function normalizeDateField(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  const ymd = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, '0')}-${String(Number(ymd[3])).padStart(2, '0')}`;
  }
  const ym = str.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (ym) {
    return `${ym[1]}-${String(Number(ym[2])).padStart(2, '0')}`;
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(jst.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseVisitTimestamp(raw) {
  const norm = normalizeDateField(raw);
  const ymd = norm.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  const ym = norm.match(/^(\d{4})-(\d{2})$/);
  if (ym) return Date.UTC(Number(ym[1]), Number(ym[2]) - 1, 1);
  const t = Date.parse(norm);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

function sortVisitsChronologically(visits) {
  return [...(visits || [])].sort((a, b) => {
    const ta = parseVisitTimestamp(a?.visit_start || a?.taken_at || a?.visit_end);
    const tb = parseVisitTimestamp(b?.visit_start || b?.taken_at || b?.visit_end);
    if (ta !== tb) return ta - tb;
    return String(a?.visit_start || '').localeCompare(String(b?.visit_start || ''));
  });
}

function normalizePlaceTypeValue(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'island' || val === '島') return 'island';
  return 'city';
}

function normalizeSheetPayload(payload) {
  const rawCountries = Array.isArray(payload?.countries) ? payload.countries : [];
  const rawCities = Array.isArray(payload?.cities) ? payload.cities : [];
  const rawVisits = Array.isArray(payload?.visits) ? payload.visits : [];
  const rawPhotos = Array.isArray(payload?.photos) ? payload.photos : [];
  const rawSpots = Array.isArray(payload?.spots) ? payload.spots : [];

  const countryByCode = new Map(
    rawCountries.map((co) => [String(co.country_code || '').trim().toUpperCase(), co])
  );

  const photosBySpot = new Map();
  const photosByVisit = new Map();
  const photosByCity = new Map();

  rawPhotos.forEach((p) => {
    if (!p?.url) return;
    const item = {
      photo_id: p.photo_id || '',
      spot_id: p.spot_id || '',
      visit_id: p.visit_id || '',
      city_id: p.city_id || '',
      url: p.url,
      caption: p.caption || '',
      taken_at: p.taken_at || ''
    };
    if (p.spot_id) {
      const list = photosBySpot.get(String(p.spot_id)) || [];
      list.push(item);
      photosBySpot.set(String(p.spot_id), list);
    }
    if (p.visit_id) {
      const list = photosByVisit.get(String(p.visit_id)) || [];
      list.push(item);
      photosByVisit.set(String(p.visit_id), list);
    }
    if (p.city_id) {
      const list = photosByCity.get(String(p.city_id)) || [];
      list.push(item);
      photosByCity.set(String(p.city_id), list);
    }
  });

  const spotsByVisit = new Map();
  const spotsByCity = new Map();

  rawSpots.forEach((s) => {
    if (!s?.name) return;
    const spotId = String(s.spot_id || '');
    const item = {
      spot_id: spotId,
      visit_id: s.visit_id || '',
      city_id: s.city_id || '',
      type: s.type || 'landmark',
      name: s.name,
      memo: s.memo || '',
      photos: spotId ? photosBySpot.get(spotId) || [] : []
    };
    if (s.visit_id) {
      const list = spotsByVisit.get(String(s.visit_id)) || [];
      list.push(item);
      spotsByVisit.set(String(s.visit_id), list);
    }
    if (s.city_id) {
      const list = spotsByCity.get(String(s.city_id)) || [];
      list.push(item);
      spotsByCity.set(String(s.city_id), list);
    }
  });

  const visitsByCity = new Map();
  rawVisits.forEach((v) => {
    const key = String(v?.city_id || '');
    if (!key) return;
    const visitKey = String(v.visit_id || '');
    const vPhotos = visitKey ? photosByVisit.get(visitKey) || [] : [];
    const vSpots = visitKey ? spotsByVisit.get(visitKey) || [] : [];
    const list = visitsByCity.get(key) || [];
    list.push({
      ...v,
      visit_start: normalizeDateField(v.visit_start),
      visit_end: normalizeDateField(v.visit_end),
      photos: vPhotos,
      spots: vSpots
    });
    visitsByCity.set(key, list);
  });

  const linkedPhotoUrls = new Set(
    rawPhotos
      .filter((p) => p?.spot_id)
      .map((p) => p.url)
  );

  const cities = rawCities.map((c) => {
    const cityKey = String(c.city_id || '');
    const cc = String(c.country_code || '').trim().toUpperCase();
    const countryObj = countryByCode.get(cc);
    const visits = sortVisitsChronologically(visitsByCity.get(cityKey) || []);
    const cityPhotos = [
      ...(photosByCity.get(cityKey) || []),
      ...visits.flatMap((v) => v.photos || [])
    ]
      .filter((p) => !p.spot_id && !linkedPhotoUrls.has(p.url))
      .filter((p, idx, arr) => arr.findIndex((x) => x.url === p.url) === idx);

    const citySpots = [
      ...(spotsByCity.get(cityKey) || []),
      ...visits.flatMap((v) => v.spots || [])
    ].filter(
      (s, idx, arr) =>
        (s.spot_id && arr.findIndex((x) => x.spot_id === s.spot_id) === idx) ||
        (!s.spot_id && arr.findIndex((x) => x.name === s.name && x.visit_id === s.visit_id) === idx)
    );

    const datedVisits = visits.filter(
      (v) => parseVisitTimestamp(v?.visit_start || v?.taken_at || v?.visit_end) !== Number.POSITIVE_INFINITY
    );
    const latestVisit = datedVisits[datedVisits.length - 1] || visits[visits.length - 1];
    const visitDates = visits.length
      ? visits
          .map((v) =>
            v.visit_end && v.visit_end !== v.visit_start
              ? `${v.visit_start}〜${v.visit_end}`
              : v.visit_start
          )
          .filter(Boolean)
          .join(', ')
      : c.visit_dates || '';

    return {
      ...c,
      country_code: cc,
      country_name: c.country_name || countryObj?.country_name || '',
      country_name_en: c.country_name_en || countryObj?.country_name_en || '',
      place_type: normalizePlaceTypeValue(c.place_type),
      state: String(c.state || '').trim(),
      lat: Number(c.lat) || 0,
      lng: Number(c.lng) || 0,
      visits,
      visit_count: visits.length > 0 ? visits.length : Number(c.visit_count) || 0,
      visit_dates: visitDates,
      companions: latestVisit?.companions ?? c.companions ?? '',
      highlights: latestVisit?.highlights ?? c.highlights ?? '',
      summary: latestVisit?.summary ?? c.summary ?? '',
      photos: cityPhotos,
      spots: citySpots
    };
  });

  const countries = rawCountries.map((co) => ({
    ...co,
    visits: Array.isArray(co.visits) ? co.visits : []
  }));

  return { countries, cities };
}

function loadSheetCache() {
  try {
    const raw = localStorage.getItem(SHEET_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.cities) || !Array.isArray(parsed.countries)) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function saveSheetCache(data) {
  try {
    localStorage.setItem(SHEET_CACHE_KEY, JSON.stringify(data));
  } catch (_) {}
}

function consumeForceRefreshFlag() {
  try {
    const flag = sessionStorage.getItem(FORCE_REFRESH_KEY) || sessionStorage.getItem(FORCE_REFRESH_CITY_KEY);
    if (!flag) return false;
    sessionStorage.removeItem(FORCE_REFRESH_KEY);
    sessionStorage.removeItem(FORCE_REFRESH_CITY_KEY);
    return true;
  } catch (_) {
    return false;
  }
}

function buildCacheBustedUrl(url) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}`;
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
        const visits = sortVisitsChronologically(c.visits || []);
        cityMap.set(key, {
          ...c,
          place_type: normalizePlaceTypeValue(c.place_type),
          state: String(c.state || '').trim(),
          visits,
          visit_count: visits.length > 0 ? visits.length : c.visit_count || 0
        });
        return;
      }

      const mergedVisits = sortVisitsChronologically([
        ...(prev.visits || []),
        ...(c.visits || [])
      ]).filter(
        (v, idx, arr) =>
          !v.visit_id || arr.findIndex((x) => x.visit_id === v.visit_id) === idx
      );

      const mergedPhotos = [...(prev.photos || []), ...(c.photos || [])].filter(
        (p, idx, arr) => arr.findIndex((x) => x.url === p.url) === idx
      );
      const mergedSpots = [...(prev.spots || []), ...(c.spots || [])];

      const linkedUrls = new Set([
        ...mergedSpots.flatMap((s) => (s.photos || []).map((p) => p.url)),
        ...mergedVisits.flatMap((v) => [
          ...(v.photos || []).filter((p) => p.spot_id).map((p) => p.url),
          ...(v.spots || []).flatMap((s) => (s.photos || []).map((p) => p.url))
        ])
      ]);
      const unlinkedPhotos = mergedPhotos.filter(
        (p) => !p.spot_id && !linkedUrls.has(p.url)
      );

      cityMap.set(key, {
        ...prev,
        ...c,
        place_type: normalizePlaceTypeValue(c.place_type || prev.place_type),
        state: String(c.state || prev.state || '').trim(),
        visits: mergedVisits,
        visit_count:
          mergedVisits.length > 0
            ? mergedVisits.length
            : Math.max(prev.visit_count || 0, c.visit_count || 0),
        photos: unlinkedPhotos,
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

export async function fetchSheetTravelData(apiUrl = GAS_API_URL) {
  if (!apiUrl) return null;
  const res = await fetch(buildCacheBustedUrl(apiUrl), { cache: 'no-store' });
  if (!res.ok) throw new Error(`GAS fetch failed: ${res.status}`);
  const payload = await res.json();
  if (payload && payload.ok === false) {
    throw new Error(payload.error || 'GAS returned ok:false');
  }
  const normalized = normalizeSheetPayload(payload);
  if (normalized.cities.length > 0 || normalized.countries.length > 0) {
    saveSheetCache(normalized);
  }
  return normalized;
}

export async function refreshTravelDataInBackground(dataJsonUrl = 'data.json', onUpdate) {
  if (!GAS_API_URL || typeof onUpdate !== 'function') return null;

  let baseData = { countries: [], cities: [] };
  try {
    const res = await fetch(buildCacheBustedUrl(dataJsonUrl), { cache: 'no-store' });
    if (res.ok) baseData = await res.json();
  } catch (_) {}

  try {
    const sheetData = await fetchSheetTravelData(GAS_API_URL);
    if (sheetData && (sheetData.cities.length > 0 || sheetData.countries.length > 0)) {
      const merged = mergeSavedData(sheetData);
      onUpdate(merged);
      return merged;
    }
  } catch (err) {
    console.warn('GAS バックグラウンド更新失敗:', err);
  }

  return mergeSavedData(baseData);
}

export async function loadTravelData(dataJsonUrl = 'data.json', options = {}) {
  const { onBackgroundUpdate, forceRefresh = false } = options;
  const shouldForceRefresh = Boolean(forceRefresh) || consumeForceRefreshFlag();

  let baseData = { countries: [], cities: [] };
  try {
    const res = await fetch(buildCacheBustedUrl(dataJsonUrl), { cache: 'no-store' });
    if (res.ok) baseData = await res.json();
  } catch (err) {
    console.warn('data.json 読み込み失敗:', err);
  }

  if (GAS_API_URL && shouldForceRefresh) {
    try {
      const sheetData = await fetchSheetTravelData(GAS_API_URL);
      if (sheetData && (sheetData.cities.length > 0 || sheetData.countries.length > 0)) {
        return sheetData;
      }
    } catch (err) {
      console.warn('GAS 強制更新失敗（キャッシュへフォールバック）:', err);
    }
  }

  const cachedSheet = loadSheetCache();
  if (GAS_API_URL && cachedSheet && (cachedSheet.cities.length > 0 || cachedSheet.countries.length > 0)) {
    const initial = mergeSavedData(cachedSheet);
    if (typeof onBackgroundUpdate === 'function') {
      void refreshTravelDataInBackground(dataJsonUrl, onBackgroundUpdate);
    }
    return initial;
  }

  if (GAS_API_URL) {
    try {
      const sheetData = await fetchSheetTravelData(GAS_API_URL);
      if (sheetData && (sheetData.cities.length > 0 || sheetData.countries.length > 0)) {
        return mergeSavedData(sheetData);
      }
    } catch (err) {
      console.warn('GAS 読み込み失敗（ローカルへフォールバック）:', err);
    }
  }

  return mergeSavedData(baseData);
}

function toDayNumber(raw) {
  const norm = normalizeDateField(raw);
  const ymd = norm.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!ymd) return null;
  return Math.floor(
    Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) / 86400000
  );
}

export function countStayPeriods(visits, gapDays = STAY_GAP_DAYS) {
  const ranges = [];

  (visits || []).forEach((v) => {
    const start = toDayNumber(v?.visit_start || v?.taken_at || v?.visit_end);
    const end = toDayNumber(v?.visit_end || v?.visit_start || v?.taken_at);
    if (start === null && end === null) return;
    const s = start ?? end;
    const e = Math.max(s, end ?? start);
    ranges.push([s, e]);
  });

  if (!ranges.length) return 0;

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  let count = 1;
  let curEnd = ranges[0][1];

  for (let i = 1; i < ranges.length; i++) {
    const [s, e] = ranges[i];
    if (s <= curEnd + gapDays) {
      curEnd = Math.max(curEnd, e);
    } else {
      count += 1;
      curEnd = e;
    }
  }

  return count;
}

export function countCityVisits(city, gapDays = STAY_GAP_DAYS) {
  const visits = Array.isArray(city?.visits) ? city.visits : [];
  if (!visits.length) return Number(city?.visit_count) || 0;

  const datedCount = countStayPeriods(visits, gapDays);
  if (datedCount > 0) return datedCount;

  return Number(city?.visit_count) || visits.length;
}

export function countCountryVisits(travelDataOrCities, countryCode, gapDays = STAY_GAP_DAYS) {
  const cc = String(countryCode || '').trim().toUpperCase();
  if (!cc) return 0;

  const cities = Array.isArray(travelDataOrCities)
    ? travelDataOrCities
    : Array.isArray(travelDataOrCities?.cities)
      ? travelDataOrCities.cities
      : [];

  const visits = [];
  let fallbackWithoutDate = 0;

  cities.forEach((city) => {
    if (String(city?.country_code || '').trim().toUpperCase() !== cc) return;
    const cityVisits = Array.isArray(city?.visits) ? city.visits : [];
    let hasDatedVisit = false;

    cityVisits.forEach((v) => {
      const start = toDayNumber(v?.visit_start || v?.taken_at || v?.visit_end);
      const end = toDayNumber(v?.visit_end || v?.visit_start || v?.taken_at);
      if (start !== null || end !== null) {
        hasDatedVisit = true;
        visits.push(v);
      }
    });

    if (!hasDatedVisit && cityVisits.length === 0) {
      fallbackWithoutDate = Math.max(fallbackWithoutDate, Number(city?.visit_count) || 0);
    }
  });

  if (!visits.length) return fallbackWithoutDate;
  return countStayPeriods(visits, gapDays);
}