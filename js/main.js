import { loadTravelData, getCityDedupKey } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';
import { createGlobe } from './globe-3d.js';
import { createPanel } from './side-panel-common.js';
import { findJpPrefectureMatches } from './jp-prefectures.js';

let travelData = { countries: [], cities: [] };
let isTravelDataLoaded = false;
let countryByCode = new Map();
let activeCityKey = null;
let activeExternalCity = null;
let activeCountryCode = 'JP';
let panelMode = 'country'; // 'country' | 'city' | 'external'
let earthAssetsStarted = false;
let visitedHighlightMode = false;
let isRefreshingTravelData = false;

function rebuildCountryIndex(data) {
  const map = new Map();
  for (const c of data?.countries || []) {
    const code = String(c?.country_code || '').toUpperCase();
    if (code && !map.has(code)) map.set(code, c);
  }
  countryByCode = map;
}

function formatDisplayCityName(city) {
  const cc = String(city?.country_code || '').toUpperCase();
  const rawName = String(city?.city_name || city?.label || '').trim();
  const state = String(city?.state || '').trim();
  if (cc === 'JP' && (rawName === '東京' || rawName.toLowerCase() === 'tokyo' || state === '東京都')) {
    if (!rawName || rawName === '東京' || rawName.toLowerCase() === 'tokyo') {
      return '東京都';
    }
  }
  return rawName;
}

function buildFallbackCountry(code = 'JP', extra = {}) {
  const upper = String(code || extra.country_name_en || extra.country_name || 'JP').toUpperCase();
  const isJp = upper === 'JP';
  const name = extra.country_name || extra.country_name_en || (isJp ? '日本' : upper);
  const nameEn = extra.country_name_en || extra.country_name || (isJp ? 'Japan' : '');
  return {
    country_code: upper,
    country_name: name,
    country_name_en: nameEn,
    region: extra.region || (isJp ? 'EAST ASIA' : 'WORLD'),
    memo: extra.memo || (extra.isUnvisited ? '未訪問エリア' : '')
  };
}

function buildFallbackCity(code = 'JP', countryObj = null, extra = {}) {
  const upper = String(code || countryObj?.country_code || 'JP').toUpperCase();
  const isJp = upper === 'JP';
  const name = extra.city_name || countryObj?.country_name || (isJp ? '日本' : upper);
  const nameEn = extra.city_name_en || countryObj?.country_name_en || (isJp ? 'Japan' : '');
  return {
    city_id: '',
    country_code: upper,
    state: '',
    city_name: name,
    city_name_en: nameEn,
    lat: Number.isFinite(Number(extra.lat)) ? Number(extra.lat) : isJp ? 36.2048 : 0,
    lng: Number.isFinite(Number(extra.lng)) ? Number(extra.lng) : isJp ? 138.2529 : 0,
    place_type: 'country',
    visit_count: 0,
    visit_dates: '',
    companions: '',
    highlights: '',
    summary: extra.isUnvisited ? '未訪問' : countryObj?.memo || '',
    photos: [],
    spots: [],
    visits: []
  };
}

function buildDataWithCountryFallback(data, code = 'JP', extraCountry = null) {
  const upper = String(code || extraCountry?.country_code || 'JP').toUpperCase();
  const baseCountries = Array.isArray(data?.countries) ? data.countries : [];
  const hasCountry = baseCountries.some(
    (c) => String(c?.country_code || '').toUpperCase() === upper
  );
  if (hasCountry) return data || { countries: [], cities: [] };
  return {
    ...(data || {}),
    countries: [...baseCountries, buildFallbackCountry(upper, extraCountry || {})],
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
  onCountrySelect: (country, _city, opts) => selectCountry(country, opts),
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
      countryByCode.get(nextCountryCode) || buildFallbackCountry(nextCountryCode);
    const initialCity =
      countryCity ||
      (travelData.cities || []).find((c) => String(c.country_code || '').toUpperCase() === 'JP') ||
      buildFallbackCity(nextCountryCode, countryMeta);

    const dataForPanel = buildDataWithCountryFallback(travelData, nextCountryCode);
    panel.render(dataForPanel, initialCity, { highlightCity: false, mode: 'country' });
  }
});

// 初回ロード待ちでもパネルを即「日本」表示にし、地球儀アセットも即バックグラウンド取得
panel.render(buildDataWithCountryFallback(travelData, 'JP'), buildFallbackCity('JP'), {
  highlightCity: false,
  mode: 'country',
  isLoading: true
});
const visitedCountEl = document.getElementById('sum-country-count');
if (visitedCountEl) visitedCountEl.textContent = '…';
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

function selectCountry(country, opts) {
  const isUnvisited = Boolean(country?.isUnvisited);
  if (!isUnvisited) {
    globe.clearSearchPin?.();
  }
  activeExternalCity = null;

  const rawCode = country?.country_code
    ? String(country.country_code).toUpperCase()
    : country?.country_name_en || country?.country_name || 'JP';
  const code = String(rawCode).toUpperCase();
  activeCountryCode = code;
  globe.setActiveCountry?.(isUnvisited ? null : code);

  const citiesInCountry = (travelData.cities || []).filter(
    (city) => String(city.country_code || '').toUpperCase() === code
  );
  const representativeCity =
    citiesInCountry[0] ||
    buildFallbackCity(code, country, {
      city_name: country?.country_name || country?.country_name_en || code,
      city_name_en: country?.country_name_en || country?.country_name || code,
      lat: country?.lat,
      lng: country?.lng,
      isUnvisited
    });
  panelMode = 'country';

  if (!isUnvisited && typeof globe.focusCountry === 'function') {
    globe.focusCountry(country, opts);
  }
  activeCityKey = representativeCity.city_id ? getCityDedupKey(representativeCity) : null;
  panel.render(buildDataWithCountryFallback(travelData, code, country), representativeCity, {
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
let isComposingSearch = false;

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

// 候補を選んだら、遅れて返ってくる検索結果で候補が再表示されないよう
// 進行中の検索（タイマー・通信）を止めてから閉じる
function closeSearchResults() {
  searchSeq += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  if (searchAbort) {
    searchAbort.abort();
    searchAbort = null;
  }
  searchResults?.classList.add('hidden');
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
  const displayName = formatDisplayCityName(place);
  const virtualCity = {
    city_id: '',
    country_code: place.country_code || '',
    state: place.state || '',
    city_name: displayName,
    city_name_en: displayName,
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
  globe.setSearchPin?.({ lat: place.lat, lng: place.lng, label: displayName });
  globe.focusCity(virtualCity);

  const matchedCountry = countryByCode.get(String(place.country_code || '').toUpperCase());
  const dataForPanel = matchedCountry
    ? travelData
    : {
        ...travelData,
        countries: [
          ...(travelData.countries || []),
          {
            country_code: place.country_code || displayName,
            country_name: place.country_name || displayName,
            country_name_en: place.country_name || displayName,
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

function isVisitedCountryMatch(place, visitedCountries, visitedCities = []) {
  const code = String(place.country_code || '').toUpperCase();
  const normLabel = normalizePlaceName(place.label);
  // countries に無くても、その国の都市を訪問していれば訪問済みとして扱う
  if (
    place.category === 'country' &&
    code &&
    visitedCities.some((city) => String(city.country_code || '').toUpperCase() === code)
  ) {
    return true;
  }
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
  'postcode',
  'railway',
  'station',
  'stop'
]);

const JP_FINE_CITY_RE = /(市|区|町|村|郡|支庁|振興局)$/;
const JP_PREF_RE = /(都|道|府|県)$/;

function isAdministrativeRegionType(placeType, r) {
  const t = String(placeType || '').toLowerCase();
  const rawType = String(r?.type || '').toLowerCase();
  return (
    t === 'state' ||
    t === 'province' ||
    t === 'region' ||
    rawType === 'administrative' ||
    r?.class === 'boundary'
  );
}

function isAllowedExternalCandidate(r, addr, placeType, isCountry) {
  if (isCountry) return true;
  if (placeType === 'island' || placeType === 'archipelago') return true;
  if (EXCLUDED_EXTERNAL_TYPES.has(placeType)) return false;

  const cc = String(addr.country_code || '').toUpperCase();
  const stateName = String(addr.state || '').trim();
  const firstDisplay = String(r.display_name || '').split(',')[0]?.trim() || '';
  const isAdminRegion = isAdministrativeRegionType(placeType, r);
  const primary =
    isAdminRegion && cc === 'JP' && JP_PREF_RE.test(stateName || firstDisplay)
      ? stateName || firstDisplay
      : addr.island ||
        addr.archipelago ||
        (isAdminRegion ? stateName || addr.city || firstDisplay : addr.city || stateName || firstDisplay) ||
        '';
  if (!primary) return false;

  if (cc === 'JP') {
    if (isAdminRegion && JP_PREF_RE.test(primary)) return true;
    if (JP_FINE_CITY_RE.test(primary)) return false;
  }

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

  const countryCode = String(addr.country_code || '').toUpperCase();
  const isAdminRegion = isAdministrativeRegionType(placeType, r);
  const stateName = String(addr.state || '').trim();
  const firstDisplay = String(r.display_name || '').split(',')[0]?.trim() || fallbackQuery;

  const primary = isCountry
    ? addr.country || firstDisplay
    : countryCode === 'JP' && isAdminRegion && JP_PREF_RE.test(stateName || firstDisplay)
      ? stateName || firstDisplay
      : addr.island ||
        addr.archipelago ||
        (isAdminRegion ? stateName || addr.city || firstDisplay : addr.city || stateName || firstDisplay) ||
        fallbackQuery;

  const kind = isCountry
    ? 'country'
    : detectPlaceKind({
        placeType,
        addresstype: r.addresstype,
        type: r.type,
        label: `${primary} ${addr.island || ''} ${addr.archipelago || ''}`
      });

  const isPref = countryCode === 'JP' && isAdminRegion && JP_PREF_RE.test(primary);
  const typeLabel = kind === 'island' ? '島' : isPref ? '都道府県' : '都市';
  const stateLabel = formatStateLabel(countryCode, addr.state);
  const subParts = [addr.country, stateLabel, isCountry ? null : typeLabel, '未訪問'].filter(
    Boolean
  );

  return {
    isExternal: true,
    category: isCountry ? 'country' : 'place',
    label: primary,
    subLabel: subParts.join(' · '),
    placeType: isPref ? 'state' : kind,
    isAdminRegion,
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
  const population = Number(item?.population) || 0;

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
    !/^PPL/.test(fcode) &&
    !fcode.startsWith('ADM')
  ) {
    return null;
  }

  const isAdminRegion = fcode.startsWith('ADM1');
  const label = code === 'JP' && isAdminRegion && JP_PREF_RE.test(admin1) ? admin1 : name || fallbackQuery;
  const isPref = code === 'JP' && JP_PREF_RE.test(label);
  const kind = isCountry ? 'country' : isIsland ? 'island' : 'city';
  const stateLabel = formatStateLabel(code, admin1);
  const typeLabel = kind === 'island' ? '島' : isPref ? '都道府県' : '都市';
  const subParts = [countryName, stateLabel, isCountry ? null : typeLabel, '未訪問'].filter(
    Boolean
  );

  return {
    isExternal: true,
    category: isCountry ? 'country' : 'place',
    label,
    subLabel: subParts.join(' · '),
    placeType: isPref ? 'state' : kind,
    isAdminRegion,
    addresstype: isCountry ? 'country' : isIsland ? 'island' : 'city',
    type: fcode || 'place',
    featureCode: fcode,
    population,
    state: admin1,
    lat,
    lng,
    country_code: code,
    country_name: countryName
  };
}

function fetchWithTimeout(url, signal, timeoutMs = 1800) {
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  return fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } })
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
}

async function fetchNominatimQuery(q, signal) {
  const nomUrl =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5` +
    `&accept-language=ja,en&q=${encodeURIComponent(q)}`;
  const nomRes = await fetchWithTimeout(nomUrl, signal, 1600);
  if (!nomRes?.ok) return [];
  const rows = await nomRes.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

// 検索語が国名そのもの（韓国・イギリス等の通称含む）かを、
// ブラウザ標準の国名表記で判定する。固定辞書は持たない
let intlCountryNamesCache = null;
function findCountryByIntlName(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  if (!intlCountryNamesCache) {
    intlCountryNamesCache = [];
    try {
      const ja = new Intl.DisplayNames(['ja'], { type: 'region' });
      const en = new Intl.DisplayNames(['en'], { type: 'region' });
      for (let a = 65; a < 91; a++) {
        for (let b = 65; b < 91; b++) {
          const code = String.fromCharCode(a, b);
          try {
            const jaName = ja.of(code);
            const enName = en.of(code);
            if (jaName && jaName !== code) {
              intlCountryNamesCache.push({ code, jaName, enName });
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
  }
  return (
    intlCountryNamesCache.find(
      (c) => c.jaName.toLowerCase() === q || String(c.enName || '').toLowerCase() === q
    ) || null
  );
}

async function fetchExternalPlaces(query, signal, onPartialResult) {
  const trimmed = query.trim();
  const key = trimmed.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const jpPrefHits = findJpPrefectureMatches(trimmed);
  if (jpPrefHits.length > 0) {
    geocodeCache.set(key, jpPrefHits);
    return jpPrefHits;
  }

  const mapped = [];
  const intlCountry = findCountryByIntlName(trimmed);
  if (intlCountry) {
    const rows = await fetchNominatimQuery(intlCountry.enName || trimmed, signal);
    for (const r of rows) {
      const converted = mapNominatimRow(r, trimmed);
      if (converted && converted.category === 'country') mapped.unshift(converted);
    }
  }

  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}` +
    `&count=12&language=ja&format=json`;
  const res = await fetchWithTimeout(url, signal, 1800);
  if (res?.ok) {
    const json = await res.json().catch(() => null);
    const results = Array.isArray(json?.results) ? json.results : [];
    for (const item of results) {
      const converted = mapOpenMeteoResult(item, trimmed);
      if (converted) mapped.push(converted);
    }
    if (mapped.length > 0 && typeof onPartialResult === 'function') {
      onPartialResult(mapped.slice());
    }
  }

  const hasJpPrefAlready = mapped.some(
    (p) => String(p.country_code || '').toUpperCase() === 'JP' && p.placeType === 'state'
  );
  const hasAdminSuffix = /(都|道|府|県|市|区|町|村|島)$/.test(trimmed);
  const isAsciiWord = /^[a-zA-Z\s-]+$/.test(trimmed);
  const shouldTryJpSuffixes =
    !intlCountry &&
    !hasJpPrefAlready &&
    !isAsciiWord &&
    !hasAdminSuffix &&
    trimmed.length >= 2 &&
    trimmed.length <= 6;

  if (shouldTryJpSuffixes) {
    const suffixQueries = [`${trimmed}府`, `${trimmed}県`, `${trimmed}都`, `${trimmed}道`];
    const suffixRowsList = await Promise.all(
      suffixQueries.map((q) => fetchNominatimQuery(q, signal))
    );
    let foundJpPref = false;
    for (const rows of suffixRowsList) {
      for (const r of rows) {
        const converted = mapNominatimRow(r, trimmed);
        if (!converted) continue;
        mapped.push(converted);
        if (
          converted.country_code === 'JP' &&
          (converted.placeType === 'state' || JP_PREF_RE.test(converted.label || ''))
        ) {
          foundJpPref = true;
        }
      }
    }
    if (!foundJpPref && mapped.length === 0) {
      const baseRows = await fetchNominatimQuery(trimmed, signal);
      for (const r of baseRows) {
        const converted = mapNominatimRow(r, trimmed);
        if (converted) mapped.push(converted);
      }
    }
  } else if (mapped.length === 0) {
    const nomQueries = [trimmed];
    if (isAsciiWord && !/\b(prefecture|province|state)\b/i.test(trimmed)) {
      nomQueries.push(`${trimmed} prefecture`);
    }
    for (const q of nomQueries) {
      const rows = await fetchNominatimQuery(q, signal);
      for (const r of rows) {
        const converted = mapNominatimRow(r, trimmed);
        if (converted) mapped.push(converted);
      }
    }
  }

  if (mapped.length > 0) {
    geocodeCache.set(key, mapped);
  }
  return mapped;
}

function getPlacePriorityScore(place, queryNorm) {
  const labelLower = String(place.label || '').toLowerCase();
  const fcode = String(place.featureCode || '').toUpperCase();
  const pop = Number(place.population) || 0;
  const cc = String(place.country_code || '').toUpperCase();

  let score = 0;
  if (place.placeType === 'state') score += 400;
  else if (place.placeType === 'island') score += 180;
  else score += 120;

  if (fcode === 'PPLC') score += 350;
  else if (fcode === 'PPLA') score += 220;
  else if (fcode === 'PPLA2') score += 150;
  else if (fcode.startsWith('ADM1')) score += 160;

  if (queryNorm && labelLower === queryNorm) score += 140;
  else if (queryNorm && labelLower.startsWith(queryNorm)) score += 60;

  if (cc === 'JP' && place.placeType === 'city' && pop < 100000) {
    score -= 500;
  }

  score += Math.min(pop / 100000, 150);
  return score;
}

function renderExternalResults(places, seq) {
  if (!searchResults || seq !== searchSeq) return;
  if (!String(searchInput?.value || '').trim()) return;
  // 訪問データが届く前に外部候補を出すと、訪問済みの国まで
  // 一瞬「未訪問」として見えてしまうため、読み込み中は出さない。
  if (!isTravelDataLoaded) return;
  searchResults.querySelectorAll('.search-external-item, .search-external-heading').forEach((el) => {
    el.remove();
  });

  const visitedCountries = travelData.countries || [];
  const visitedCities = travelData.cities || [];

  const queryNorm = String(searchInput?.value || '').trim().toLowerCase();
  const queryBase = normalizePlaceName(queryNorm);

  const hasJpPref = places.some(
    (p) =>
      p.category !== 'country' &&
      String(p.country_code || '').toUpperCase() === 'JP' &&
      (p.placeType === 'state' || JP_PREF_RE.test(p.label || ''))
  );

  const isRelevantPlace = (p) => {
    if (!queryBase) return true;
    const labelLower = String(p.label || '').toLowerCase();
    const labelNorm = normalizePlaceName(p.label);
    const stateLower = String(p.state || '').toLowerCase();
    const countryLower = String(p.country_name || '').toLowerCase();
    return (
      labelLower.includes(queryNorm) ||
      stateLower.includes(queryNorm) ||
      countryLower === queryNorm ||
      (labelNorm && (labelNorm.includes(queryBase) || queryBase.includes(labelNorm)))
    );
  };

  const filteredPlaces = places.filter((p) => {
    if (!isRelevantPlace(p)) return false;
    if (p.category === 'country') return true;
    if (
      hasJpPref &&
      String(p.country_code || '').toUpperCase() === 'JP' &&
      p.placeType !== 'state' &&
      !JP_PREF_RE.test(p.label || '')
    ) {
      return false;
    }
    return true;
  });

  const deduped = [];
  const seenKeys = new Set();
  for (const place of filteredPlaces) {
    if (isVisitedCountryMatch(place, visitedCountries, visitedCities)) continue;
    if (isVisitedCityOrIslandMatch(place, visitedCities)) continue;
    const stateKey = formatStateLabel(place.country_code, place.state).toLowerCase();
    const k = `${place.category}__${place.country_code}__${stateKey}__${normalizePlaceName(place.label)}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    deduped.push(place);
  }

  const externalCountries = deduped.filter((p) => p.category === 'country').slice(0, 5);
  // カタカナ検索（海外地名のつもり）で海外に同名の本命がある場合、
  // 日本国内の同名カタカナ地名はノイズなので出さない。
  // 漢字検索や、海外に本命が無い場合は今まで通り出す
  const isKatakanaQuery = /^[\u30a0-\u30ffー・]+$/.test(queryNorm);
  const hasForeignExactMatch = deduped.some(
    (p) =>
      String(p.country_code || '').toUpperCase() !== 'JP' &&
      String(p.label || '').toLowerCase() === queryNorm
  );
  const externalPlaces = deduped
    .filter((p) => p.category !== 'country')
    .filter(
      (p) =>
        !(
          isKatakanaQuery &&
          hasForeignExactMatch &&
          String(p.country_code || '').toUpperCase() === 'JP'
        )
    )
    .sort((a, b) => getPlacePriorityScore(b, queryNorm) - getPlacePriorityScore(a, queryNorm))
    .slice(0, 10);

  const appendItems = (headingText, items) => {
    if (!items.length) return;
    appendSearchGroupHeading(headingText, 'search-external-heading');
    const frag = document.createDocumentFragment();
    items.forEach((place) => {
      const li = document.createElement('li');
      li.className = 'search-external-item';
      const displayLabel = formatDisplayCityName(place);
      li.innerHTML = `<span>${displayLabel}</span><small>${place.subLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        closeSearchResults();
        focusExternalPlace({ ...place, label: displayLabel });
      };
      frag.appendChild(li);
    });
    searchResults.appendChild(frag);
  };

  appendItems('未訪問（国）', externalCountries);
  appendItems('未訪問（都道府県・都市・島）', externalPlaces);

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

searchInput?.addEventListener('compositionstart', () => {
  isComposingSearch = true;
});

// 国名検索用テキスト。登録名（大韓民国）に加え、ブラウザ標準の国名表記
// （Intl.DisplayNames: 韓国、イギリス等）でも引っかかるようにする。固定辞書は持たない
const countrySearchTextCache = new Map();
function countrySearchText(country) {
  if (!country) return '';
  const code = String(country.country_code || '').toUpperCase();
  if (code && countrySearchTextCache.has(code)) return countrySearchTextCache.get(code);
  const names = [country.country_name, country.country_name_en, code];
  if (/^[A-Z]{2}$/.test(code)) {
    for (const locale of ['ja', 'en']) {
      try {
        names.push(new Intl.DisplayNames([locale], { type: 'region' }).of(code));
      } catch (_) {}
    }
  }
  const text = names.filter(Boolean).join(' ').toLowerCase();
  if (code) countrySearchTextCache.set(code, text);
  return text;
}

searchInput?.addEventListener('compositionend', () => {
  isComposingSearch = false;
  searchInput.dispatchEvent(new Event('input'));
});

searchInput?.addEventListener('input', () => {
  if (isComposingSearch) return;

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

  if (!isTravelDataLoaded) {
    // データ到着後に applyTravelData が検索をやり直すので、
    // それまでは候補を出さず読み込み中とだけ表示する。
    if (searchResults) {
      searchResults.innerHTML = '';
      appendSearchGroupHeading('読み込み中…');
      searchResults.classList.remove('hidden');
    }
    return;
  }

  const countryMatches = (travelData.countries || []).filter((country) =>
    countrySearchText(country).includes(q)
  );

  const cityMatches = (travelData.cities || []).filter((city) => {
    const country = countryByCode.get(String(city.country_code || '').toUpperCase());
    return (
      (city.city_name || '').toLowerCase().includes(q) ||
      (city.city_name_en || '').toLowerCase().includes(q) ||
      (city.state || '').toLowerCase().includes(q) ||
      countrySearchText(country).includes(q)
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
    const frag = document.createDocumentFragment();
    countryMatches.forEach((country) => {
      const li = document.createElement('li');
      const subLabel = [country.country_name_en, country.region].filter(Boolean).join(' · ');
      li.innerHTML = `<span>${country.country_name || country.country_name_en}</span><small>${subLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        closeSearchResults();
        selectCountry(country);
      };
      frag.appendChild(li);
    });
    searchResults.appendChild(frag);
  }

  if (uniqueCityMatches.length > 0) {
    appendSearchGroupHeading('訪問済み（都市・島）');
    const frag = document.createDocumentFragment();
    uniqueCityMatches.forEach((city) => {
      const country = countryByCode.get(String(city.country_code || '').toUpperCase());
      const typeLabel = detectPlaceKind(city) === 'island' ? '島' : '都市';
      const stateLabel = formatStateLabel(city.country_code, city.state);
      const enLabel = [city.city_name_en, stateLabel, country?.country_name_en, typeLabel]
        .filter(Boolean)
        .join(' · ');
      const displayCityName = formatDisplayCityName(city);
      const li = document.createElement('li');
      li.innerHTML = `<span>${displayCityName}</span><small>${enLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        closeSearchResults();
        selectCity(city, true, true);
      };
      frag.appendChild(li);
    });
    searchResults.appendChild(frag);
  }

  searchResults.classList.toggle('hidden', countryMatches.length === 0 && uniqueCityMatches.length === 0);

  if (rawQuery.length >= 2) {
    const cacheKey = rawQuery.toLowerCase();
    if (geocodeCache.has(cacheKey)) {
      renderExternalResults(geocodeCache.get(cacheKey), currentSeq);
      return;
    }
    const controller = new AbortController();
    searchAbort = controller;
    searchTimer = setTimeout(async () => {
      try {
        const externalPlaces = await fetchExternalPlaces(rawQuery, controller.signal, (partial) => {
          renderExternalResults(partial, currentSeq);
        });
        renderExternalResults(externalPlaces, currentSeq);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.warn('地名検索フォールバック失敗:', err);
        }
      }
    }, 140);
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
  const incomingCities = Array.isArray(nextData?.cities) ? nextData.cities : [];
  const incomingCountries = Array.isArray(nextData?.countries) ? nextData.countries : [];
  const hasCurrentData = (travelData.cities?.length || 0) > 0 || (travelData.countries?.length || 0) > 0;
  if (incomingCities.length === 0 && incomingCountries.length === 0 && hasCurrentData) {
    return;
  }

  travelData = {
    countries: incomingCountries,
    cities: incomingCities
  };
  if (incomingCountries.length > 0 || incomingCities.length > 0) {
    isTravelDataLoaded = true;
  }
  rebuildCountryIndex(travelData);
  updateVisitedCountryBadge(travelData);
  globe.renderPins(travelData.cities || [], travelData.countries || []);

  // データ読み込み前に検索していた場合、訪問済みのはずの国・都市が
  // 「未訪問」候補として残ってしまうため、検索中なら候補を描画し直す。
  if (
    searchInput &&
    document.activeElement === searchInput &&
    !isComposingSearch &&
    searchInput.value.trim()
  ) {
    searchInput.dispatchEvent(new Event('input'));
  }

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
      const displayLabel = formatDisplayCityName(activeExternalCity);
      globe.setSearchPin?.({
        lat: activeExternalCity.lat,
        lng: activeExternalCity.lng,
        label: displayLabel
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
  const hasPreferredCities = (travelData.cities || []).some(
    (c) => String(c.country_code || '').toUpperCase() === preferredCode
  );
  const initialCity =
    matchedCity ||
    (hasPreferredCities
      ? (travelData.cities || []).find(
          (c) => String(c.country_code || '').toUpperCase() === preferredCode
        )
      : buildFallbackCity(preferredCode, countryByCode.get(preferredCode)));

  const nextCountryCode = preferredCode;
  activeCountryCode = nextCountryCode;
  globe.setActiveCountry?.(nextCountryCode);
  const shouldHighlight = panelMode === 'city' && Boolean(matchedCity);
  if (!matchedCity && panelMode === 'city') {
    panelMode = 'country';
    activeCityKey = null;
  }
  panel.render(buildDataWithCountryFallback(travelData, nextCountryCode), initialCity, {
    highlightCity: shouldHighlight,
    mode: shouldHighlight ? 'city' : 'country'
  });

  if (!earthAssetsStarted) {
    earthAssetsStarted = true;
    void globe.loadEarthAssets?.(travelData);
  }
}

async function refreshTravelDataFromSource(forceRefresh = false) {
  if (isRefreshingTravelData) return;
  isRefreshingTravelData = true;
  try {
    const latest = await loadTravelData('data.json', {
      forceRefresh,
      onBackgroundUpdate: (bgData) => {
        applyTravelData(bgData, { isBackground: true });
      }
    });
    applyTravelData(latest, { isBackground: false });
  } finally {
    isRefreshingTravelData = false;
  }
}

window.addEventListener('voyage:force-refresh', () => {
  void refreshTravelDataFromSource(true);
});

window.addEventListener('voyage:data-refreshed', (event) => {
  const freshData = event?.detail;
  if (freshData && (Array.isArray(freshData.cities) || Array.isArray(freshData.countries))) {
    applyTravelData(freshData, { isBackground: false });
    return;
  }
  void refreshTravelDataFromSource(true);
});

let lastVisibilityRefreshAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastVisibilityRefreshAt < 10000) return;
  lastVisibilityRefreshAt = now;
  void refreshTravelDataFromSource(true);
});

window.addEventListener('pageshow', (event) => {
  let flagged = false;
  try {
    flagged = sessionStorage.getItem('voyage_force_refresh') === '1';
  } catch (_) {}
  if (event.persisted || flagged) {
    if (flagged) {
      try {
        sessionStorage.removeItem('voyage_force_refresh');
      } catch (_) {}
    }
    void refreshTravelDataFromSource(true);
  }
});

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
  // データが空でも検索自体は使えるよう、初期読み込み完了として扱う
  if (!isTravelDataLoaded) {
    isTravelDataLoaded = true;
    if (
      searchInput &&
      document.activeElement === searchInput &&
      !isComposingSearch &&
      searchInput.value.trim()
    ) {
      searchInput.dispatchEvent(new Event('input'));
    }
  }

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