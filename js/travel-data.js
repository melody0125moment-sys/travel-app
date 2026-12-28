async function resolveGasApiUrl() {
  try {
    const localMod = await import('../config.local.js');
    const localUrl = String(localMod?.GAS_API_URL || '').trim();
    if (localUrl) return localUrl;
  } catch (_) {}

  try {
    const baseMod = await import('../config.js');
    return String(baseMod?.GAS_API_URL || '').trim();
  } catch (_) {
    return '';
  }
}

const CONFIG_GAS_API_URL = await resolveGasApiUrl();

export const STORAGE_KEY = 'voyage_log_custom_data_v1';
export const SHEET_CACHE_KEY = 'voyage_log_sheet_cache_v1';
export const FORCE_REFRESH_KEY = 'voyage_force_refresh';
export const FORCE_REFRESH_CITY_KEY = 'voyage_force_refresh_city';
export const STAY_GAP_DAYS = 7;
export const GAS_API_URL = CONFIG_GAS_API_URL;

const BLOCKED_PHOTO_HOSTS = new Set(['images.unsplash.com']);
const MEMORY_CACHE_TTL_MS = 15000;
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;
const GAS_FETCH_TIMEOUT_MS = 25000;

let sheetMemoryCache = {
  data: null,
  fetchedAt: 0
};

export function clearTravelDataMemoryCache() {
  sheetMemoryCache = { data: null, fetchedAt: 0 };
  try {
    sessionStorage.removeItem(SHEET_CACHE_KEY);
  } catch (_) {}
}

function readSessionCache() {
  try {
    const raw = sessionStorage.getItem(SHEET_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.data || !parsed?.fetchedAt) return null;
    if (Date.now() - Number(parsed.fetchedAt) > SESSION_CACHE_TTL_MS) return null;
    return sanitizeDatasetPayload(parsed.data);
  } catch (_) {
    return null;
  }
}

function writeSessionCache(data) {
  try {
    const payload = JSON.stringify({ data, fetchedAt: Date.now() });
    // base64/dataURL が大きすぎて QuotaExceeded になるのを防ぐ
    if (payload.length < 1_800_000) {
      sessionStorage.setItem(SHEET_CACHE_KEY, payload);
    }
  } catch (_) {}
}

const DEDUP_DIACRITICS_RE = new RegExp('[\\u0300-\\u036f]', 'g');

function normalizeDedupLabel(raw) {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(DEDUP_DIACRITICS_RE, '')
    .trim()
    .toLowerCase();
  if (!s) return '';

  // 日本語・CJKの行政接尾辞をキー比較時のみ除去
  if (/[\u3000-\u9fff]/.test(s)) {
    return s
      .replace(/(特別自治市|特別市|広域市|自治体|都道府県|特別区|自治区|道|都|府|県|市|区|郡)$/u, '')
      .replace(/\s+/g, '');
  }

  // 英語の行政接頭辞・接尾辞をキー比較時のみ除去
  return s
    .replace(/^(city of|municipality of|province of|state of)\s+/i, '')
    .replace(/\b(special autonomous city|special city|metropolitan city|municipality|province|prefecture|region|state|city)\b/gi, '')
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getCityDedupKey(city) {
  const cc = String(city?.country_code || '').trim().toUpperCase();
  const kind = normalizePlaceTypeValue(city?.place_type || 'city');
  const rawName = city?.city_name_en || city?.city_name || '';
  const name = normalizeDedupLabel(rawName) || String(rawName).trim().toLowerCase();
  const statePart = normalizeDedupLabel(city?.state || '');
  return `${cc}__${kind}__${name}__${statePart}`;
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

function isValidPhotoUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower === 'undefined' || lower === 'null' || lower === 'data:') return false;
  if (lower.startsWith('data:')) {
    return lower.startsWith('data:image/') && lower.includes(',');
  }
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (BLOCKED_PHOTO_HOSTS.has(host)) return false;
  } catch (_) {
    return false;
  }
  return true;
}

function getPhotoDedupKey(photo, fallbackIndex = 0) {
  if (!photo) return '';
  const item = typeof photo === 'string' ? { url: photo } : photo;
  const url = String(item.url || '').trim();
  if (!url) return '';
  const photoId = String(item.photo_id || item.id || '').trim();
  if (photoId) return `id:${photoId}`;
  return `idx:${fallbackIndex}:${item.spot_id || ''}:${url}`;
}

function dedupePhotosByUrl(list) {
  const seen = new Set();
  const out = [];
  (list || []).forEach((p, idx) => {
    if (!p) return;
    const item = typeof p === 'string' ? { url: p } : p;
    const url = String(item.url || '').trim();
    if (!isValidPhotoUrl(url)) return;
    const key = getPhotoDedupKey({ ...item, url }, idx);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ ...item, url });
  });
  return out;
}

function normalizePhotoUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';
  const lh3Match = url.match(/lh3\.googleusercontent\.com\/d\/([^/?#]+)/i);
  if (lh3Match) {
    return `https://drive.google.com/thumbnail?id=${lh3Match[1]}&sz=w800`;
  }
  const thumbMatch = url.match(/drive\.google\.com\/thumbnail\?.*[?&]id=([^&]+)/i);
  if (thumbMatch) {
    return `https://drive.google.com/thumbnail?id=${thumbMatch[1]}&sz=w800`;
  }
  return url;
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
    const url = String(p?.url || '').trim();
    if (!isValidPhotoUrl(url)) return;
    const item = {
      photo_id: p.photo_id || '',
      spot_id: p.spot_id || '',
      visit_id: p.visit_id || '',
      city_id: p.city_id || '',
      url,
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
      photos: dedupePhotosByUrl(spotId ? photosBySpot.get(spotId) || [] : [])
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
    const vPhotos = dedupePhotosByUrl(visitKey ? photosByVisit.get(visitKey) || [] : []);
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

  const cities = rawCities.map((c) => {
    const cityKey = String(c.city_id || '');
    const cc = String(c.country_code || '').trim().toUpperCase();
    const countryObj = countryByCode.get(cc);
    const visits = sortVisitsChronologically(visitsByCity.get(cityKey) || []);

    const citySpots = [
      ...(spotsByCity.get(cityKey) || []),
      ...visits.flatMap((v) => v.spots || [])
    ].filter(
      (s, idx, arr) =>
        (s.spot_id && arr.findIndex((x) => x.spot_id === s.spot_id) === idx) ||
        (!s.spot_id && arr.findIndex((x) => x.name === s.name && x.visit_id === s.visit_id) === idx)
    );

    const cityPhotos = dedupePhotosByUrl([
      ...(photosByCity.get(cityKey) || [])
    ]).filter((p) => !p.spot_id && !p.visit_id);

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

function sanitizeDatasetPayload(data) {
  const countries = Array.isArray(data?.countries) ? data.countries : [];
  const cities = (Array.isArray(data?.cities) ? data.cities : []).map((c) => ({
    ...c,
    photos: dedupePhotosByUrl(c.photos),
    spots: (Array.isArray(c.spots) ? c.spots : []).map((s) => ({
      ...s,
      photos: dedupePhotosByUrl(s.photos)
    })),
    visits: (Array.isArray(c.visits) ? c.visits : []).map((v) => ({
      ...v,
      photos: dedupePhotosByUrl(v.photos),
      spots: (Array.isArray(v.spots) ? v.spots : []).map((s) => ({
        ...s,
        photos: dedupePhotosByUrl(s.photos)
      }))
    }))
  }));
  return { countries, cities };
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

// ローカルストレージ使用禁止のため、シート正本データをそのまま返す互換関数
export function mergeSavedData(baseData) {
  return sanitizeDatasetPayload(baseData);
}

export async function fetchSheetTravelData(apiUrl = GAS_API_URL, timeoutMs = GAS_FETCH_TIMEOUT_MS) {
  if (!apiUrl) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(buildCacheBustedUrl(apiUrl), {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      credentials: 'omit',
      signal: ac.signal
    });
    if (!res.ok) throw new Error(`GAS fetch failed: ${res.status}`);
    const payload = await res.json();
    if (payload && payload.ok === false) {
      throw new Error(payload.error || 'GAS returned ok:false');
    }
    const normalized = normalizeSheetPayload(payload);
    if (normalized.cities.length > 0 || normalized.countries.length > 0) {
      sheetMemoryCache = { data: normalized, fetchedAt: Date.now() };
      writeSessionCache(normalized);
    }
    return normalized;
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshTravelDataInBackground(dataJsonUrl = 'data.json', onUpdate) {
  if (!GAS_API_URL || typeof onUpdate !== 'function') return null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const sheetData = await fetchSheetTravelData(GAS_API_URL);
      if (sheetData && (sheetData.cities.length > 0 || sheetData.countries.length > 0)) {
        onUpdate(sheetData);
        return sheetData;
      }
    } catch (err) {
      console.warn(`GAS バックグラウンド更新失敗 (試行 ${attempt}/2):`, err);
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  let baseData = { countries: [], cities: [] };
  try {
    const res = await fetch(buildCacheBustedUrl(dataJsonUrl), { cache: 'no-store' });
    if (res.ok) baseData = sanitizeDatasetPayload(await res.json());
  } catch (_) {}
  return baseData;
}

export async function loadTravelData(dataJsonUrl = 'data.json', options = {}) {
  const { onBackgroundUpdate, forceRefresh = false } = options;
  const shouldForceRefresh = Boolean(forceRefresh) || consumeForceRefreshFlag();
  const fallbackCached = sheetMemoryCache.data || readSessionCache();

  if (shouldForceRefresh) {
    clearTravelDataMemoryCache();
  }

  if (GAS_API_URL) {
    const now = Date.now();
    if (!shouldForceRefresh && sheetMemoryCache.data && now - sheetMemoryCache.fetchedAt < MEMORY_CACHE_TTL_MS) {
      if (typeof onBackgroundUpdate === 'function') {
        void refreshTravelDataInBackground(dataJsonUrl, onBackgroundUpdate);
      }
      return sheetMemoryCache.data;
    }

    if (!shouldForceRefresh) {
      const sessionCached = readSessionCache();
      if (sessionCached && (sessionCached.cities.length > 0 || sessionCached.countries.length > 0)) {
        sheetMemoryCache = { data: sessionCached, fetchedAt: now };
        if (typeof onBackgroundUpdate === 'function') {
          void refreshTravelDataInBackground(dataJsonUrl, onBackgroundUpdate);
        }
        return sessionCached;
      }
    }

    try {
      const sheetData = await fetchSheetTravelData(GAS_API_URL);
      if (sheetData && (sheetData.cities.length > 0 || sheetData.countries.length > 0)) {
        return sheetData;
      }
    } catch (err) {
      console.warn('GAS 読み込み失敗（キャッシュ／data.json へフォールバック）:', err);
      if (fallbackCached && (fallbackCached.cities.length > 0 || fallbackCached.countries.length > 0)) {
        sheetMemoryCache = { data: fallbackCached, fetchedAt: Date.now() };
        writeSessionCache(fallbackCached);
        if (typeof onBackgroundUpdate === 'function') {
          void refreshTravelDataInBackground(dataJsonUrl, onBackgroundUpdate);
        }
        return fallbackCached;
      }
    }
  }

  let fallbackJsonData = null;
  try {
    const res = await fetch(buildCacheBustedUrl(dataJsonUrl), { cache: 'no-store' });
    if (res.ok) {
      const parsed = sanitizeDatasetPayload(await res.json());
      if (parsed.cities.length > 0 || parsed.countries.length > 0) {
        return parsed;
      }
      fallbackJsonData = parsed;
    }
  } catch (err) {
    console.warn('data.json 読み込み失敗:', err);
  }

  if (fallbackCached && (fallbackCached.cities.length > 0 || fallbackCached.countries.length > 0)) {
    return fallbackCached;
  }

  return fallbackJsonData || { countries: [], cities: [] };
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