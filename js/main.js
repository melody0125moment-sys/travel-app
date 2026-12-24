import { loadTravelData, getCityDedupKey } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';
import { createGlobe } from './globe-3d.js';
import { createPanel } from './side-panel-common.js';

let travelData = { countries: [], cities: [] };
let activeCityKey = null;
let activeExternalCity = null;
let activeCountryCode = 'JP';
let panelMode = 'country'; // 'country' | 'city' | 'external'
let earthAssetsStarted = false;
let visitedHighlightMode = false;

function buildFallbackCountry(code = 'JP') {
  const upper = String(code || 'JP').toUpperCase();
  return {
    country_code: upper,
    country_name: upper === 'JP' ? '日本' : upper,
    country_name_en: upper === 'JP' ? 'Japan' : '',
    region: upper === 'JP' ? 'EAST ASIA' : 'WORLD',
    memo: ''
  };
}

function buildFallbackCity(code = 'JP', countryObj = null) {
  const upper = String(code || 'JP').toUpperCase();
  return {
    city_id: '',
    country_code: upper,
    state: '',
    city_name: upper === 'JP' ? '日本' : upper,
    city_name_en: upper === 'JP' ? 'Japan' : '',
    lat: upper === 'JP' ? 36.2048 : 0,
    lng: upper === 'JP' ? 138.2529 : 0,
    place_type: 'country',
    visit_count: 0,
    visit_dates: '',
    companions: '',
    highlights: '',
    summary: countryObj?.memo || '',
    photos: [],
    spots: [],
    visits: []
  };
}

function buildDataWithCountryFallback(data, code = 'JP') {
  const upper = String(code || 'JP').toUpperCase();
  const baseCountries = Array.isArray(data?.countries) ? data.countries : [];
  const hasCountry = baseCountries.some(
    (c) => String(c?.country_code || '').toUpperCase() === upper
  );
  if (hasCountry) return data || { countries: [], cities: [] };
  return {
    ...(data || {}),
    countries: [...baseCountries, buildFallbackCountry(upper)],
    cities: Array.isArray(data?.cities) ? data.cities : []
  };
}

const lightbox = initLightbox();
const panel = createPanel({
  onOpenLightbox: (url, caption) => lightbox.open(url, caption),
  onSelectCity: (city) => selectCity(city, true, true),
  onBackToCountry: (data, targetCity) => {
    const nextData = data || travelData;
    const code = String(
      targetCity?.country_code || activeCountryCode || 'JP'
    ).toUpperCase();
    const country =
      (nextData?.countries || []).find(
        (c) => String(c.country_code || '').toUpperCase() === code
      ) || buildFallbackCountry(code);

    activeCityKey = null;
    activeExternalCity = null;
    selectCountry(country);
  },
  cityPageBase: 'html/city.html'
});

const globe = createGlobe({
  container: document.getElementById('globe-container'),
  onPinSelect: (city) => selectCity(city, true, true),
  onCountrySelect: (country) => selectCountry(country),
  onResetClick: (prevCountryCode) => {
    visitedHighlightMode = false;
    const badge = document.getElementById('btn-visited-countries');
    if (badge) {
      badge.classList.remove('is-active');
      badge.setAttribute('aria-pressed', 'false');
    }

    const currentCity =
      (activeCityKey
        ? (travelData.cities || []).find((c) => getCityDedupKey(c) === activeCityKey)
        : null) || activeExternalCity;
    const nextCountryCode = String(
      prevCountryCode || activeCountryCode || currentCity?.country_code || 'JP'
    ).toUpperCase();

    activeCountryCode = nextCountryCode;
    globe.setActiveCountry?.(nextCountryCode);
    activeCityKey = null;
    activeExternalCity = null;
    panelMode = 'country';

    const countryCity = (travelData.cities || []).find(
      (c) => String(c.country_code || '').toUpperCase() === nextCountryCode
    );
    const countryMeta =
      (travelData.countries || []).find(
        (c) => String(c.country_code || '').toUpperCase() === nextCountryCode
      ) || buildFallbackCountry(nextCountryCode);
    const initialCity =
      countryCity ||
      (travelData.cities || []).find((c) => String(c.country_code || '').toUpperCase() === 'JP') ||
      travelData.cities?.[0] ||
      buildFallbackCity(nextCountryCode, countryMeta);

    const dataForPanel = buildDataWithCountryFallback(travelData, nextCountryCode);
    panel.render(dataForPanel, initialCity, { highlightCity: false, mode: 'country' });
  }
});

// 初回ロード待ちでもパネルを即「日本」表示にし、地球儀アセットも即バックグラウンド取得
panel.render(buildDataWithCountryFallback(travelData, 'JP'), buildFallbackCity('JP'), {
  highlightCity: false,
  mode: 'country'
});
globe.setActiveCountry?.('JP');
earthAssetsStarted = true;
void globe.loadEarthAssets?.(travelData);

function updateVisitedCountryBadge(data) {
  const codes = new Set([
    ...(data?.countries || []).map((c) => String(c.country_code || '').toUpperCase()).filter(Boolean),
    ...(data?.cities || []).map((c) => String(c.country_code || '').toUpperCase()).filter(Boolean)
  ]);
  const el = document.getElementById('sum-country-count');
  if (el) el.textContent = String(codes.size);
}

document.getElementById('btn-visited-countries')?.addEventListener('click', (e) => {
  visitedHighlightMode = !visitedHighlightMode;
  const btn = e.currentTarget;
  btn.classList.toggle('is-active', visitedHighlightMode);
  btn.setAttribute('aria-pressed', String(visitedHighlightMode));
  globe.setVisitedHighlightMode?.(visitedHighlightMode);
});

function selectCity(city, shouldFocus = true, highlightCity = true) {
  globe.clearSearchPin?.();
  activeExternalCity = null;
  activeCityKey = city ? getCityDedupKey(city) : null;
  activeCountryCode = city?.country_code ? String(city.country_code).toUpperCase() : 'JP';
  globe.setActiveCountry?.(activeCountryCode);
  panelMode = highlightCity ? 'city' : 'country';
  if (shouldFocus) globe.focusCity(city);
  panel.render(buildDataWithCountryFallback(travelData, activeCountryCode), city, {
    highlightCity,
    mode: panelMode
  });
}

function selectCountry(country) {
  globe.clearSearchPin?.();
  activeExternalCity = null;
  const code = country?.country_code ? String(country.country_code).toUpperCase() : 'JP';
  activeCountryCode = code;
  globe.setActiveCountry?.(code);
  const citiesInCountry = (travelData.cities || []).filter(
    (city) => String(city.country_code || '').toUpperCase() === code
  );
  const representativeCity = citiesInCountry[0] || buildFallbackCity(code, country);
  panelMode = 'country';

  if (typeof globe.focusCountry === 'function') {
    globe.focusCountry(country);
  }
  activeCityKey = representativeCity.city_id ? getCityDedupKey(representativeCity) : null;
  panel.render(buildDataWithCountryFallback(travelData, code), representativeCity, {
    highlightCity: false,
    mode: 'country'
  });
}

const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');

const geocodeCache = new Map();
let searchTimer = null;
let searchSeq = 0;
let searchAbort = null;

const regionDisplayJa =
  typeof Intl?.DisplayNames === 'function'
    ? new Intl.DisplayNames(['ja'], { type: 'region' })
    : null;

const REGION_CODES = (() => {
  if (!regionDisplayJa) return [];
  const codes = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const name = regionDisplayJa.of(code);
      if (name && name !== code) codes.push({ code, name });
    }
  }
  return codes;
})();

function findMatchingRegionCodes(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const hits = [];
  for (const item of REGION_CODES) {
    const ja = item.name.toLowerCase();
    const code = item.code.toLowerCase();
    if (ja === q || ja.startsWith(q) || code === q) {
      hits.push(item);
    }
  }
  return hits.slice(0, 3);
}

const STATE_LABEL_COUNTRIES = new Set(['US', 'CA', 'AU', 'DE']);

function formatStateLabel(countryCode, state) {
  const cc = String(countryCode || '').toUpperCase();
  const s = String(state || '').trim();
  if (!s || !STATE_LABEL_COUNTRIES.has(cc)) return '';
  return s;
}

const KNOWN_ISLAND_PATTERNS = [
  /島$/,
  /諸島$/,
  /列島$/,
  /\bislands?\b/i,
  /\barchipelago\b/i,
  /camotes/i,
  /siquijor/i,
  /bohol/i,
  /boracay/i,
  /palawan/i,
  /phuket/i,
  /koh\s+samui/i,
  /bali/i,
  /jeju/i,
  /okinawa/i
];

export function detectPlaceKind(place = {}) {
  const explicit = String(place.place_type || place.placeType || '').trim().toLowerCase();
  if (explicit === 'island' || explicit === '島') return 'island';
  if (explicit === 'city' || explicit === '都市') return 'city';

  const apiType = String(place.addresstype || place.type || '').trim().toLowerCase();
  if (apiType === 'island' || apiType === 'archipelago') return 'island';

  const combined = `${place.city_name || ''} ${place.city_name_en || ''} ${place.label || ''}`.trim();
  if (KNOWN_ISLAND_PATTERNS.some((re) => re.test(combined))) {
    return 'island';
  }

  return 'city';
}

function normalizePlaceName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s*(islands?|island|city|prefecture|諸島|島|市|県|都|府)\s*$/i, '');
}

function appendSearchGroupHeading(text, extraClass = '') {
  if (!searchResults) return;
  const li = document.createElement('li');
  li.className = `search-group-label ${extraClass}`.trim();
  li.textContent = text;
  li.style.fontSize = '11px';
  li.style.opacity = '0.7';
  li.style.pointerEvents = 'none';
  searchResults.appendChild(li);
}

function focusExternalPlace(place) {
  const isCountry = place.category === 'country';
  const kind = isCountry ? 'country' : detectPlaceKind(place);
  const stateLabel = formatStateLabel(place.country_code, place.state);
  const virtualCity = {
    city_id: '',
    country_code: place.country_code || '',
    state: place.state || '',
    city_name: place.label,
    city_name_en: place.label,
    lat: place.lat,
    lng: place.lng,
    place_type: kind,
    visit_count: 0,
    visit_dates: '',
    companions: '',
    highlights: '',
    summary: [place.country_name, stateLabel, '未訪問'].filter(Boolean).join(' · '),
    photos: [],
    spots: [],
    visits: []
  };

  activeCityKey = null;
  activeExternalCity = isCountry ? null : virtualCity;
  activeCountryCode = place.country_code ? String(place.country_code).toUpperCase() : null;
  globe.setActiveCountry?.(activeCountryCode);
  panelMode = isCountry ? 'country' : 'external';
  globe.setSearchPin?.({ lat: place.lat, lng: place.lng, label: place.label });
  globe.focusCity(virtualCity);

  const matchedCountry = (travelData.countries || []).find(
    (c) => c.country_code && c.country_code === place.country_code
  );
  const dataForPanel = matchedCountry
    ? travelData
    : {
        ...travelData,
        countries: [
          ...(travelData.countries || []),
          {
            country_code: place.country_code || place.label,
            country_name: place.country_name || place.label,
            country_name_en: place.country_name || place.label,
            region: 'WORLD',
            memo: '未訪問エリア'
          }
        ]
      };

  panel.render(dataForPanel, virtualCity, {
    highlightCity: !isCountry,
    mode: isCountry ? 'country' : 'city'
  });
}

function isVisitedCountryMatch(place, visitedCountries) {
  const code = String(place.country_code || '').toUpperCase();
  const normLabel = normalizePlaceName(place.label);
  return visitedCountries.some((c) => {
    if (code && String(c.country_code || '').toUpperCase() === code && place.category === 'country') {
      return true;
    }
    const candidates = [c.country_name, c.country_name_en].map(normalizePlaceName).filter(Boolean);
    return place.category === 'country' && normLabel && candidates.includes(normLabel);
  });
}

function isVisitedCityOrIslandMatch(place, visitedCities) {
  if (place.category === 'country') return false;
  const code = String(place.country_code || '').toUpperCase();
  const normLabel = normalizePlaceName(place.label);
  if (!normLabel) return false;

  return visitedCities.some((city) => {
    const cityCode = String(city.country_code || '').toUpperCase();
    if (code && cityCode && code !== cityCode) return false;
    const candidates = [city.city_name, city.city_name_en].map(normalizePlaceName).filter(Boolean);
    return candidates.some(
      (cand) => cand === normLabel || cand.includes(normLabel) || normLabel.includes(cand)
    );
  });
}

const EXCLUDED_EXTERNAL_TYPES = new Set([
  'town',
  'village',
  'hamlet',
  'suburb',
  'quarter',
  'neighbourhood',
  'borough',
  'county',
  'municipality',
  'district',
  'postcode'
]);

const FINE_ADMIN_SUFFIX_RE = /(市|区|町|村|郡|支庁|振興局)$/;

function isAllowedExternalCandidate(r, addr, placeType, isCountry) {
  if (isCountry) return true;
  if (placeType === 'island' || placeType === 'archipelago') return true;
  if (EXCLUDED_EXTERNAL_TYPES.has(placeType)) return false;

  const primary =
    addr.island ||
    addr.archipelago ||
    addr.city ||
    addr.state ||
    String(r.display_name || '').split(',')[0]?.trim() ||
    '';
  if (!primary) return false;
  if (FINE_ADMIN_SUFFIX_RE.test(primary)) return false;
  return true;
}

function mapNominatimRow(r, fallbackQuery) {
  const addr = r.address || {};
  const placeType = String(r.addresstype || r.type || 'place').toLowerCase();
  const isCountry =
    placeType === 'country' ||
    (r.class === 'boundary' &&
      r.type === 'administrative' &&
      !addr.city &&
      !addr.town &&
      !addr.village &&
      !addr.island &&
      !addr.state &&
      !addr.county);

  if (!isAllowedExternalCandidate(r, addr, placeType, isCountry)) return null;

  const primary = isCountry
    ? addr.country || String(r.display_name || '').split(',')[0]?.trim() || fallbackQuery
    : addr.island ||
      addr.archipelago ||
      addr.city ||
      addr.state ||
      String(r.display_name || '').split(',')[0]?.trim() ||
      fallbackQuery;

  const kind = isCountry
    ? 'country'
    : detectPlaceKind({
        placeType,
        addresstype: r.addresstype,
        type: r.type,
        label: `${primary} ${addr.island || ''} ${addr.archipelago || ''}`
      });

  const typeLabel = kind === 'island' ? '島' : '都市';
  const countryCode = String(addr.country_code || '').toUpperCase();
  const stateLabel = formatStateLabel(countryCode, addr.state);
  const subParts = [addr.country, stateLabel, isCountry ? null : typeLabel, '未訪問'].filter(
    Boolean
  );

  return {
    isExternal: true,
    category: isCountry ? 'country' : 'place',
    label: primary,
    subLabel: subParts.join(' · '),
    placeType: kind,
    addresstype: r.addresstype,
    type: r.type,
    state: addr.state || '',
    lat: Number(r.lat),
    lng: Number(r.lon),
    country_code: countryCode,
    country_name: addr.country || ''
  };
}

function mapOpenMeteoResult(item, fallbackQuery) {
  const name = String(item?.name || '').trim();
  if (!name) return null;

  const lat = Number(item?.latitude);
  const lng = Number(item?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const code = String(item?.country_code || '').toUpperCase();
  const countryName = String(item?.country || '').trim();
  const admin1 = String(item?.admin1 || '').trim();
  const fcode = String(item?.feature_code || '').toUpperCase();

  const isCountry = fcode === 'PCLI' || fcode === 'PCL';
  const isIsland =
    fcode === 'ISL' ||
    fcode === 'ISLS' ||
    fcode === 'ATOL' ||
    detectPlaceKind({
      placeType: fcode === 'ISL' ? 'island' : '',
      label: `${name} ${admin1}`
    }) === 'island';

  if (
    !isCountry &&
    !isIsland &&
    fcode &&
    !/^PPL(X|S|Q|W|C)?$/.test(fcode) &&
    !fcode.startsWith('ADM1')
  ) {
    return null;
  }

  const kind = isCountry ? 'country' : isIsland ? 'island' : 'city';
  const stateLabel = formatStateLabel(code, admin1);
  const typeLabel = kind === 'island' ? '島' : '都市';
  const subParts = [countryName, stateLabel, isCountry ? null : typeLabel, '未訪問'].filter(
    Boolean
  );

  return {
    isExternal: true,
    category: isCountry ? 'country' : 'place',
    label: name || fallbackQuery,
    subLabel: subParts.join(' · '),
    placeType: kind,
    addresstype: isCountry ? 'country' : isIsland ? 'island' : 'city',
    type: fcode || 'place',
    state: admin1,
    lat,
    lng,
    country_code: code,
    country_name: countryName
  };
}

async function fetchExternalPlaces(query, signal) {
  const trimmed = query.trim();
  const key = trimmed.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const regionHits = findMatchingRegionCodes(trimmed);
  const queriesToTry = [trimmed];
  for (const hit of regionHits) {
    if (hit?.name && !queriesToTry.includes(hit.name)) {
      queriesToTry.push(hit.name);
    }
  }

  const mapped = [];

  for (const q of queriesToTry.slice(0, 2)) {
    const url =
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}` +
      `&count=12&language=ja&format=json`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } }).catch(
      () => null
    );
    if (!res?.ok) continue;

    const json = await res.json().catch(() => null);
    const results = Array.isArray(json?.results) ? json.results : [];
    for (const item of results) {
      const converted = mapOpenMeteoResult(item, trimmed);
      if (converted) mapped.push(converted);
    }
  }

  if (!mapped.some((p) => p.category === 'country')) {
    const nomUrl =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8` +
      `&accept-language=ja,en&q=${encodeURIComponent(trimmed)}`;
    const nomRes = await fetch(nomUrl, { signal, headers: { Accept: 'application/json' } }).catch(
      () => null
    );
    if (nomRes?.ok) {
      const rows = await nomRes.json().catch(() => []);
      for (const r of Array.isArray(rows) ? rows : []) {
        const converted = mapNominatimRow(r, trimmed);
        if (converted) mapped.push(converted);
      }
    }
  }

  geocodeCache.set(key, mapped);
  return mapped;
}

function renderExternalResults(places, seq) {
  if (!searchResults || seq !== searchSeq) return;
  searchResults.querySelectorAll('.search-external-item, .search-external-heading').forEach((el) => {
    el.remove();
  });

  const visitedCountries = travelData.countries || [];
  const visitedCities = travelData.cities || [];

  const deduped = [];
  const seenKeys = new Set();
  for (const place of places) {
    if (isVisitedCountryMatch(place, visitedCountries)) continue;
    if (isVisitedCityOrIslandMatch(place, visitedCities)) continue;
    const stateKey = formatStateLabel(place.country_code, place.state).toLowerCase();
    const k = `${place.category}__${place.country_code}__${stateKey}__${normalizePlaceName(place.label)}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    deduped.push(place);
  }

  const externalCountries = deduped.filter((p) => p.category === 'country');
  const externalPlaces = deduped.filter((p) => p.category !== 'country');

  const appendItems = (headingText, items) => {
    if (!items.length) return;
    appendSearchGroupHeading(headingText, 'search-external-heading');
    items.forEach((place) => {
      const li = document.createElement('li');
      li.className = 'search-external-item';
      li.innerHTML = `<span>${place.label}</span><small>${place.subLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        searchResults.classList.add('hidden');
        focusExternalPlace(place);
      };
      searchResults.appendChild(li);
    });
  };

  appendItems('未訪問（国）', externalCountries);
  appendItems('未訪問（都市・島）', externalPlaces);

  if (externalCountries.length > 0 || externalPlaces.length > 0) {
    searchResults.classList.remove('hidden');
  }
}

document.addEventListener('click', (e) => {
  if (!searchResults || searchResults.classList.contains('hidden')) return;
  const target = e.target;
  if (target === searchInput || searchResults.contains(target)) return;
  searchResults.classList.add('hidden');
});

searchInput?.addEventListener('input', () => {
  const rawQuery = searchInput.value.trim();
  const q = rawQuery.toLowerCase();

  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  if (searchAbort) {
    searchAbort.abort();
    searchAbort = null;
  }
  const currentSeq = ++searchSeq;

  if (!q) {
    searchResults?.classList.add('hidden');
    return;
  }

  const countryMatches = (travelData.countries || []).filter((country) => {
    const ja = (country.country_name || '').toLowerCase();
    const en = (country.country_name_en || '').toLowerCase();
    const code = (country.country_code || '').toLowerCase();
    return ja.includes(q) || en.includes(q) || code.includes(q);
  });

  const cityMatches = (travelData.cities || []).filter((city) => {
    const country = (travelData.countries || []).find(
      (c) => c.country_code === city.country_code
    );
    return (
      (city.city_name || '').toLowerCase().includes(q) ||
      (city.city_name_en || '').toLowerCase().includes(q) ||
      (city.state || '').toLowerCase().includes(q) ||
      (country?.country_name || '').toLowerCase().includes(q) ||
      (country?.country_name_en || '').toLowerCase().includes(q)
    );
  });

  const uniqueCityMatches = [];
  const seen = new Set();
  for (const city of cityMatches) {
    const key = getCityDedupKey(city);
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueCityMatches.push(city);
  }

  searchResults.innerHTML = '';

  if (countryMatches.length > 0) {
    appendSearchGroupHeading('訪問済み（国）');
    countryMatches.forEach((country) => {
      const li = document.createElement('li');
      const subLabel = [country.country_name_en, country.region].filter(Boolean).join(' · ');
      li.innerHTML = `<span>${country.country_name || country.country_name_en}</span><small>${subLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        searchResults.classList.add('hidden');
        selectCountry(country);
      };
      searchResults.appendChild(li);
    });
  }

  if (uniqueCityMatches.length > 0) {
    appendSearchGroupHeading('訪問済み（都市・島）');
    uniqueCityMatches.forEach((city) => {
      const country = (travelData.countries || []).find(
        (c) => c.country_code === city.country_code
      );
      const typeLabel = detectPlaceKind(city) === 'island' ? '島' : '都市';
      const stateLabel = formatStateLabel(city.country_code, city.state);
      const enLabel = [city.city_name_en, stateLabel, country?.country_name_en, typeLabel]
        .filter(Boolean)
        .join(' · ');
      const li = document.createElement('li');
      li.innerHTML = `<span>${city.city_name}</span><small>${enLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        searchResults.classList.add('hidden');
        selectCity(city, true, true);
      };
      searchResults.appendChild(li);
    });
  }

  searchResults.classList.toggle('hidden', countryMatches.length === 0 && uniqueCityMatches.length === 0);

  if (rawQuery.length >= 2) {
    const controller = new AbortController();
    searchAbort = controller;
    searchTimer = setTimeout(async () => {
      try {
        const externalPlaces = await fetchExternalPlaces(rawQuery, controller.signal);
        renderExternalResults(externalPlaces, currentSeq);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.warn('地名検索フォールバック失敗:', err);
        }
      }
    }, 350);
  }
});

function getInitialCityFromQuery(data) {
  const params = new URLSearchParams(window.location.search);
  const id = (params.get('id') || '').trim();
  const key = (params.get('key') || '').trim();
  const cityParam = (params.get('city') || '').trim().toLowerCase();
  const cities = data?.cities || [];

  if (id) {
    const byId = cities.find((c) => String(c.city_id || '') === id);
    if (byId) return byId;
  }
  if (key) {
    const byKey = cities.find((c) => getCityDedupKey(c) === key);
    if (byKey) return byKey;
  }
  if (cityParam) {
    const byName = cities.find(
      (c) =>
        String(c.city_name || '').toLowerCase() === cityParam ||
        String(c.city_name_en || '').toLowerCase() === cityParam
    );
    if (byName) return byName;
  }
  return null;
}

function clearReturnQueryParams() {
  const url = new URL(window.location.href);
  let changed = false;
  ['id', 'key', 'city'].forEach((name) => {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name);
      changed = true;
    }
  });
  if (changed) {
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }
}

function applyTravelData(nextData, { isBackground = false } = {}) {
  travelData = nextData || { countries: [], cities: [] };
  updateVisitedCountryBadge(travelData);
  globe.renderPins(travelData.cities || [], travelData.countries || []);

  if (panelMode === 'external' && activeExternalCity) {
    const extKey = getCityDedupKey(activeExternalCity);
    const nowVisited = (travelData.cities || []).find((c) => getCityDedupKey(c) === extKey);
    if (nowVisited) {
      globe.clearSearchPin?.();
      activeExternalCity = null;
      activeCityKey = extKey;
      activeCountryCode = nowVisited.country_code
        ? String(nowVisited.country_code).toUpperCase()
        : null;
      globe.setActiveCountry?.(activeCountryCode);
      panelMode = 'city';
      panel.render(buildDataWithCountryFallback(travelData, activeCountryCode || 'JP'), nowVisited, {
        highlightCity: true,
        mode: 'city'
      });
    } else if (!isBackground) {
      globe.setSearchPin?.({
        lat: activeExternalCity.lat,
        lng: activeExternalCity.lng,
        label: activeExternalCity.city_name
      });
      panel.render(buildDataWithCountryFallback(travelData, 'JP'), activeExternalCity, {
        highlightCity: true,
        mode: 'city'
      });
    }

    if (!earthAssetsStarted) {
      earthAssetsStarted = true;
      void globe.loadEarthAssets?.(travelData);
    }
    return;
  }

  const matchedCity = activeCityKey
    ? (travelData.cities || []).find((c) => getCityDedupKey(c) === activeCityKey)
    : null;
  const preferredCode = activeCountryCode || 'JP';
  const initialCity =
    matchedCity ||
    (travelData.cities || []).find(
      (c) => String(c.country_code || '').toUpperCase() === preferredCode
    ) ||
    (travelData.cities || []).find((c) => String(c.country_code || '').toUpperCase() === 'JP') ||
    travelData.cities?.[0] ||
    buildFallbackCity(preferredCode);

  const nextCountryCode = String(initialCity?.country_code || preferredCode || 'JP').toUpperCase();
  activeCountryCode = nextCountryCode;
  globe.setActiveCountry?.(nextCountryCode);
  const shouldHighlight = panelMode === 'city' && Boolean(matchedCity);
  panel.render(buildDataWithCountryFallback(travelData, nextCountryCode), initialCity, {
    highlightCity: shouldHighlight,
    mode: shouldHighlight ? 'city' : 'country'
  });

  if (!earthAssetsStarted) {
    earthAssetsStarted = true;
    void globe.loadEarthAssets?.(travelData);
  }
}

async function init() {
  const initialData = await loadTravelData('data.json', {
    onBackgroundUpdate: (latestData) => {
      applyTravelData(latestData, { isBackground: true });
    }
  });

  const queryCity = getInitialCityFromQuery(initialData);
  if (queryCity) {
    activeExternalCity = null;
    activeCityKey = getCityDedupKey(queryCity);
    activeCountryCode = queryCity.country_code
      ? String(queryCity.country_code).toUpperCase()
      : 'JP';
    panelMode = 'city';
  }

  applyTravelData(initialData, { isBackground: false });

  if (queryCity) {
    globe.setActiveCountry?.(activeCountryCode);
    globe.focusCity(queryCity);
    panel.render(buildDataWithCountryFallback(initialData, activeCountryCode), queryCity, {
      highlightCity: true,
      mode: 'city'
    });
    clearReturnQueryParams();
  }
}

init();