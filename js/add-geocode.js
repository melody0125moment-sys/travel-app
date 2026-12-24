import {
  REGION_BY_COUNTRY,
  COUNTRY_NAME_EN,
  COUNTRY_NAME_JA,
  classifyPlaceType,
  isFacilityLikeName,
  isSeaOrWaterName
} from './add-places.js';

export { REGION_BY_COUNTRY, classifyPlaceType, resolvePlaceType } from './add-places.js';

const hasCjk = (s) => /[\u3000-\u9fff]/.test(String(s || ''));

const getIntlRegionName = (cc, locales) => {
  const code = String(cc || '').trim().toUpperCase();
  if (!code || typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return '';
  try {
    const dn = new Intl.DisplayNames(locales, { type: 'region' });
    const name = dn.of(code);
    return name && name.toUpperCase() !== code ? name : '';
  } catch (_) {
    return '';
  }
};

const pickName = (item, addr, langs) => {
  const nd = item?.namedetails || {};
  for (const l of langs) if (nd[`name:${l}`]?.trim()) return nd[`name:${l}`].trim();
  return item?.name || addr?.island || addr?.city || addr?.town || addr?.village || (item?.display_name || '').split(',')[0].trim();
};

const fetchRev = async (lat, lng, lang) => {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&namedetails=1&accept-language=${lang}&lat=${lat}&lon=${lng}`);
    return r.ok ? await r.json() : null;
  } catch (_) { return null; }
};

const searchCache = new Map();

async function fetchWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPlaces(rawQuery) {
  const q = rawQuery.trim();
  if (!q) return [];
  const cacheKey = q.toLowerCase();
  if (searchCache.has(cacheKey)) return searchCache.get(cacheKey);

  const queries = [q];
  if (/(諸島|列島)$/.test(q)) queries.push(`${q.replace(/(諸島|列島)$/, '')}島`, q.replace(/(諸島|列島)$/, ''));
  if (/島$/.test(q) && q.length > 1) queries.push(q.replace(/島$/, ''));

  for (const query of [...new Set(queries)]) {
    for (const lang of ['ja,en', 'en']) {
      try {
        const r = await fetchWithTimeout(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&namedetails=1&accept-language=${lang}&limit=6&q=${encodeURIComponent(query)}`,
          4500
        );
        if (r.ok) {
          const list = await r.json();
          if (Array.isArray(list) && list.length) {
            searchCache.set(cacheKey, list);
            return list;
          }
        }
      } catch (_) {}
    }
  }

  try {
    const r = await fetchWithTimeout(
      `https://photon.komoot.io/api/?lang=en&limit=6&q=${encodeURIComponent(q)}`,
      9000
    );
    if (!r.ok) return [];
    const d = await r.json();
    const mapped = (d.features || []).map((f) => {
      const p = f.properties || {};
      const [lon, lat] = f.geometry?.coordinates || [];
      return {
        lat,
        lon,
        name: p.name || '',
        class: p.osm_key || '',
        type: p.osm_value || '',
        display_name: [p.name, p.state, p.country].filter(Boolean).join(', '),
        namedetails: { 'name:en': p.name || '' },
        address: {
          country: p.country || '',
          country_code: p.countrycode || '',
          state: p.state || '',
          island: p.osm_value === 'island' ? p.name : ''
        }
      };
    });
    searchCache.set(cacheKey, mapped);
    return mapped;
  } catch (_) {
    return [];
  }
}

export async function applyCandidateToForm(form, item) {
  const addr = item.address || {};
  const cc = (addr.country_code || '').toUpperCase();
  const placeType = classifyPlaceType(item);
  const rawQuery = String(document.getElementById('geocode_query')?.value || '').trim();
  const nameJa = pickName(item, addr, ['ja']) || item.name || rawQuery;
  const nameEn = pickName(item, addr, ['en']) || (/^[a-zA-Z0-9\s.'-]+$/.test(rawQuery) ? rawQuery : '') || item.name || nameJa;
  const latNum = Number(item.lat);
  const lngNum = Number(item.lon);

  document.getElementById('country_code').value = cc || 'PH';
  const regionEl = document.getElementById('region');
  if (regionEl && REGION_BY_COUNTRY[cc]) regionEl.value = REGION_BY_COUNTRY[cc];
  document.getElementById('lat').value = Number.isFinite(latNum) ? latNum.toFixed(6) : '';
  document.getElementById('lng').value = Number.isFinite(lngNum) ? lngNum.toFixed(6) : '';

  const [revJa, revEn] = Number.isFinite(latNum) && Number.isFinite(lngNum)
    ? await Promise.all([fetchRev(latNum, lngNum, 'ja'), fetchRev(latNum, lngNum, 'en')])
    : [null, null];

  const jaAddr = revJa?.address || {};
  const enAddr = revEn?.address || {};
  const jaNd = revJa?.namedetails || {};
  const revCountryJa = jaNd['name:ja'] || jaAddr.country || '';
  const countryJa =
    (revCountryJa && revCountryJa !== nameJa ? revCountryJa : '') ||
    getIntlRegionName(cc, ['ja']) ||
    COUNTRY_NAME_JA[cc] ||
    cc;

  const stateEn = String(enAddr.state || enAddr.region || revEn?.namedetails?.['name:en'] || '').trim();
  const rawStateJa = String(jaAddr.state || jaAddr.region || addr.state || '').trim();
  const stateJa = hasCjk(rawStateJa) ? rawStateJa : '';

  document.getElementById('country_name').value = countryJa;
  document.getElementById('country_name_en').value =
    enAddr.country ||
    getIntlRegionName(cc, ['en']) ||
    COUNTRY_NAME_EN[cc] ||
    '';
  document.getElementById('city_name').value = nameJa;
  document.getElementById('city_name_en').value = nameEn;
  document.getElementById('state').value = stateJa;
  document.getElementById('state_en').value = stateEn;
  if (form) Object.assign(form.dataset, { state: stateJa, stateEn, placeType });

  const ptEl = document.getElementById('place_type');
  if (ptEl && ptEl.value === 'auto' && (placeType === 'island' || placeType === 'city')) ptEl.value = placeType;

  const fallbackCityEn =
    nameEn ||
    revEn?.namedetails?.['name:en'] ||
    enAddr.city ||
    enAddr.town ||
    enAddr.village ||
    enAddr.state ||
    String(revEn?.display_name || '').split(',')[0].trim() ||
    nameJa;

  const curEn = String(document.getElementById('city_name_en')?.value || '').trim();
  if (!curEn || isFacilityLikeName(curEn) || isSeaOrWaterName(curEn)) {
    const revCityEn = placeType === 'island' ? enAddr.island : (enAddr.city || enAddr.town || enAddr.village);
    document.getElementById('city_name_en').value =
      isFacilityLikeName(revCityEn) ? fallbackCityEn : (revCityEn || fallbackCityEn);
  }
}

export function initQueryPrefill(form, geocodeInput) {
  if (!form) return;
  const params = new URLSearchParams(window.location.search);
  if (!params.toString()) return;

  for (const id of ['country_code', 'region', 'country_name', 'country_name_en', 'city_name', 'city_name_en', 'state', 'state_en']) {
    const v = params.get(id);
    const el = document.getElementById(id);
    if (el && v !== null && v !== '') el.value = v;
  }
  for (const id of ['lat', 'lng']) {
    const v = params.get(id);
    const el = document.getElementById(id);
    if (el && v !== null && v !== '') el.value = Number.isFinite(Number(v)) ? Number(v).toFixed(6) : v;
  }

  const cityName = (params.get('city_name') || '').trim();
  const cityNameEn = (params.get('city_name_en') || '').trim();
  if (geocodeInput && !geocodeInput.value && (cityName || cityNameEn)) geocodeInput.value = cityName || cityNameEn;

  const cc = (params.get('country_code') || '').trim().toUpperCase();
  const paramCountryEn = (params.get('country_name_en') || '').trim();
  const enCountryEl = document.getElementById('country_name_en');
  if (enCountryEl && (!enCountryEl.value || hasCjk(enCountryEl.value))) {
    enCountryEl.value =
      (paramCountryEn && !hasCjk(paramCountryEn) ? paramCountryEn : '') ||
      getIntlRegionName(cc, ['en']) ||
      COUNTRY_NAME_EN[cc] ||
      '';
  }

  const jaCountryEl = document.getElementById('country_name');
  if (jaCountryEl && !jaCountryEl.value.trim() && cc) {
    jaCountryEl.value = getIntlRegionName(cc, ['ja']) || COUNTRY_NAME_JA[cc] || cc;
  }

  const enCityEl = document.getElementById('city_name_en');
  if (enCityEl && hasCjk(enCityEl.value)) enCityEl.value = '';

  const regionEl = document.getElementById('region');
  if (regionEl && (!params.get('region') || !regionEl.value) && REGION_BY_COUNTRY[cc]) {
    regionEl.value = REGION_BY_COUNTRY[cc];
  }

  const placeType = (params.get('place_type') || '').trim().toLowerCase();
  if (placeType === 'island' || placeType === 'city') {
    const sel = document.getElementById('place_type');
    if (sel) sel.value = placeType;
    form.dataset.placeType = placeType;
  }
  const stateParam = (params.get('state') || '').trim();
  if (stateParam) form.dataset.state = stateParam;
  const stateEnParam = (params.get('state_en') || '').trim();
  if (stateEnParam) form.dataset.stateEn = stateEnParam;

  const latNum = Number(params.get('lat'));
  const lngNum = Number(params.get('lng'));
  const stateEl = document.getElementById('state');
  const stateEnEl = document.getElementById('state_en');
  if (
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    ((enCountryEl && !enCountryEl.value) ||
      (enCityEl && !enCityEl.value) ||
      (stateEl && !stateEl.value) ||
      (stateEnEl && !stateEnEl.value))
  ) {
    void (async () => {
      const [revJa, revEn] = await Promise.all([
        fetchRev(latNum, lngNum, 'ja'),
        fetchRev(latNum, lngNum, 'en')
      ]);
      const jaAddr = revJa?.address || {};
      const enAddr = revEn?.address || {};
      if (enCountryEl && !enCountryEl.value) {
        enCountryEl.value = enAddr.country || getIntlRegionName(cc, ['en']) || COUNTRY_NAME_EN[cc] || '';
      }
      if (enCityEl && !enCityEl.value) {
        const revCityEn =
          placeType === 'island'
            ? enAddr.island
            : (enAddr.city || enAddr.town || enAddr.village);
        const fallbackCityEn = revEn?.namedetails?.['name:en'] || cityNameEn || (cityName === 'ローマ' ? 'Rome' : '');
        if (revCityEn && !isFacilityLikeName(revCityEn) && !isSeaOrWaterName(revCityEn)) {
          enCityEl.value = revCityEn;
        } else if (fallbackCityEn) {
          enCityEl.value = fallbackCityEn;
        }
      }
      const revStateEn = String(enAddr.state || enAddr.region || '').trim();
      if (stateEnEl && !stateEnEl.value && revStateEn) {
        stateEnEl.value = revStateEn;
        form.dataset.stateEn = revStateEn;
      }
      const revStateJa = String(
        jaAddr.state || jaAddr.region || revJa?.namedetails?.['state:ja'] || ''
      ).trim();
      if (stateEl && !stateEl.value && hasCjk(revStateJa)) {
        stateEl.value = revStateJa;
        form.dataset.state = revStateJa;
      }
    })();
  }
}