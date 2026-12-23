import {
  REGION_BY_COUNTRY,
  COUNTRY_NAME_EN,
  COUNTRY_NAME_JA,
  classifyPlaceType,
  isFacilityLikeName,
  isSeaOrWaterName
} from './add-places.js';

export { REGION_BY_COUNTRY, classifyPlaceType, resolvePlaceType } from './add-places.js';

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

export async function searchPlaces(rawQuery) {
  const q = rawQuery.trim();
  if (!q) return [];
  const queries = [q];
  if (/(諸島|列島)$/.test(q)) queries.push(`${q.replace(/(諸島|列島)$/, '')}島`, q.replace(/(諸島|列島)$/, ''));
  if (/島$/.test(q) && q.length > 1) queries.push(q.replace(/島$/, ''));

  for (const query of [...new Set(queries)]) {
    for (const lang of ['ja,en', 'en']) {
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&namedetails=1&accept-language=${lang}&limit=6&q=${encodeURIComponent(query)}`);
        if (r.ok) {
          const list = await r.json();
          if (list.length) return list;
        }
      } catch (_) {}
    }
  }

  const r = await fetch(`https://photon.komoot.io/api/?lang=en&limit=6&q=${encodeURIComponent(q)}`);
  if (!r.ok) return [];
  const d = await r.json();
  return (d.features || []).map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    return { lat, lon, name: p.name || '', class: p.osm_key || '', type: p.osm_value || '',
      display_name: [p.name, p.state, p.country].filter(Boolean).join(', '),
      namedetails: { 'name:en': p.name || '' },
      address: { country: p.country || '', country_code: p.countrycode || '', state: p.state || '', island: p.osm_value === 'island' ? p.name : '' } };
  });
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
  const revCountryJa = revJa?.namedetails?.['name:ja'] || jaAddr.country || '';
  const countryJa = COUNTRY_NAME_JA[cc] || (revCountryJa && revCountryJa !== nameJa ? revCountryJa : '') || cc;
  const stateJa = String(jaAddr.state || jaAddr.region || addr.state || '').trim();
  const stateEn = String(enAddr.state || enAddr.region || revEn?.namedetails?.['name:en'] || '').trim();

  document.getElementById('country_name').value = countryJa;
  document.getElementById('country_name_en').value = COUNTRY_NAME_EN[cc] || enAddr.country || '';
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
  const enCountryEl = document.getElementById('country_name_en');
  if (enCountryEl && (!enCountryEl.value || /[\u3000-\u9fff]/.test(enCountryEl.value))) {
    enCountryEl.value = COUNTRY_NAME_EN[cc] || '';
  }
  const enCityEl = document.getElementById('city_name_en');
  if (enCityEl && /[\u3000-\u9fff]/.test(enCityEl.value)) enCityEl.value = '';

  const regionEl = document.getElementById('region');
  if (regionEl && (!params.get('region') || !regionEl.value)) regionEl.value = REGION_BY_COUNTRY[cc] || '';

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
      const revEn = await fetchRev(latNum, lngNum, 'en');
      const enAddr = revEn?.address || {};
      if (enCountryEl && !enCountryEl.value) {
        enCountryEl.value = COUNTRY_NAME_EN[cc] || enAddr.country || '';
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
      if (stateEl && !stateEl.value && revStateEn) {
        stateEl.value = revStateEn;
        form.dataset.state = revStateEn;
      }
    })();
  }
}