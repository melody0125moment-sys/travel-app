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

const DIACRITICS_RE = new RegExp('[\\u0300-\\u036f]', 'g');

const normalizeDiacritics = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .replace(/ō/g, 'o')
    .replace(/Ō/g, 'O')
    .trim();

// よくある海外都市・観光地の別名（日本語入力で国内同名地名に負けるのを防ぐ）
const OVERSEAS_CITY_ALIASES = {
  バンコク: ['Bangkok Thailand', 'Bangkok', 'กรุงเทพมหานคร'],
  チェンマイ: ['Chiang Mai Thailand', 'Chiang Mai'],
  チェンライ: ['Chiang Rai Thailand', 'Chiang Rai'],
  プーケット: ['Phuket Thailand', 'Phuket'],
  パタヤ: ['Pattaya Thailand', 'Pattaya'],
  セブ: ['Cebu City Philippines', 'Cebu'],
  マニラ: ['Manila Philippines', 'Manila'],
  ソウル: ['Seoul South Korea', 'Seoul'],
  釜山: ['Busan South Korea', 'Busan'],
  済州: ['Jeju South Korea', 'Jeju'],
  台北: ['Taipei Taiwan', 'Taipei'],
  高雄: ['Kaohsiung Taiwan', 'Kaohsiung'],
  シンガポール: ['Singapore'],
  クアラルンプール: ['Kuala Lumpur Malaysia', 'Kuala Lumpur'],
  ハノイ: ['Hanoi Vietnam', 'Hanoi'],
  ホーチミン: ['Ho Chi Minh City Vietnam', 'Saigon'],
  ダナン: ['Da Nang Vietnam', 'Da Nang'],
  バリ: ['Bali Indonesia', 'Denpasar Bali'],
  ジャカルタ: ['Jakarta Indonesia', 'Jakarta'],
  ロンドン: ['London United Kingdom', 'London'],
  パリ: ['Paris France', 'Paris'],
  ローマ: ['Rome Italy', 'Roma'],
  バルセロナ: ['Barcelona Spain', 'Barcelona'],
  マドリード: ['Madrid Spain', 'Madrid'],
  ニューヨーク: ['New York United States', 'New York City'],
  ロサンゼルス: ['Los Angeles United States', 'Los Angeles'],
  ホノルル: ['Honolulu Hawaii', 'Honolulu'],
  シドニー: ['Sydney Australia', 'Sydney']
};

const STREET_OR_BLOCK_RE =
  /(通り|線|通路|自由通路|地下街|構内|バイパス|IC|ランプ|番地|号|丁目|\b\d{2,}\b)/i;

const FACILITY_RE =
  /(駐車場|parking|parkinglot|university|campus|race course|競馬場|station|駅|airport|空港|hospital|病院|school|大学|subway|line|animation|co\.\s*ltd|株式会社|institute|college|館|ビル|センター)/i;

const NOISE_CLASSES = new Set([
  'highway',
  'railway',
  'building',
  'amenity',
  'shop',
  'tourism',
  'leisure',
  'office',
  'craft'
]);

const NOISE_TYPES = new Set([
  'road',
  'residential',
  'tertiary',
  'secondary',
  'primary',
  'house',
  'footway',
  'path',
  'cycleway',
  'platform',
  'station',
  'suburb',
  'quarter',
  'neighbourhood'
]);

const REGION_LEVEL_TYPES = new Set(['state', 'province', 'region']);
const CITY_LEVEL_TYPES = new Set(['city', 'town', 'village', 'municipality', 'island']);
// 町名・地区レベルの細かい地名。住所に市名が入っていても都市候補にはしない
const FINE_GRAIN_TYPES = new Set([
  'quarter',
  'neighbourhood',
  'suburb',
  'hamlet',
  'city_district',
  'borough',
  'district',
  'locality',
  'residential'
]);

const sanitizeStateName = (val) => {
  const s = String(val || '').trim();
  if (!s) return '';
  if (isFacilityLikeName(s) || STREET_OR_BLOCK_RE.test(s)) return '';
  return s;
};

const getCandidateTier = (item) => {
  const type = String(item?.type || '').toLowerCase();
  const addrType = String(item?.addresstype || '').toLowerCase();
  const cls = String(item?.class || item?.category || '').toLowerCase();
  const addr = item?.address || {};

  // Nominatimは type=administrative + addresstype=city/province/quarter の形で返すため
  // 行政レベルは addresstype を優先して判定する
  if (REGION_LEVEL_TYPES.has(addrType)) return 'region';
  if (CITY_LEVEL_TYPES.has(addrType)) return 'city';
  if (FINE_GRAIN_TYPES.has(addrType) || FINE_GRAIN_TYPES.has(type)) return 'other';
  if (REGION_LEVEL_TYPES.has(type)) return 'region';
  if (CITY_LEVEL_TYPES.has(type)) return 'city';
  if (cls === 'boundary' && (addr.state || addr.province || addr.region)) return 'region';
  if (cls === 'place' && (addr.city || addr.town || addr.village || addr.island)) return 'city';
  return 'other';
};

const isFacilityCandidate = (item) => {
  const text = [
    item?.name || '',
    item?.display_name || '',
    item?.namedetails?.['name:ja'] || '',
    item?.namedetails?.['name:en'] || ''
  ].join(' ');
  return FACILITY_RE.test(text) || isFacilityLikeName(item?.name || '');
};

const isFineGrainNoise = (item) => {
  const type = String(item?.type || item?.addresstype || '').toLowerCase();
  const cls = String(item?.class || item?.category || '').toLowerCase();
  const tier = getCandidateTier(item);

  if (isFacilityCandidate(item)) return true;
  const addrType = String(item?.addresstype || '').toLowerCase();
  if (FINE_GRAIN_TYPES.has(addrType) || FINE_GRAIN_TYPES.has(type)) return true;
  if (tier === 'region' || tier === 'city') return false;
  if (NOISE_CLASSES.has(cls) || NOISE_TYPES.has(type)) return true;

  const name = String(item?.name || '');
  if (STREET_OR_BLOCK_RE.test(name)) return true;

  return false;
};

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

export function formatCandidateLabel(item, preferJa = true) {
  const addr = item?.address || {};
  const nd = item?.namedetails || {};
  const cc = String(addr.country_code || '').toUpperCase();
  const tier = getCandidateTier(item);

  const rawName = String(item?.name || '').trim();
  const nameJa =
    nd['name:ja']?.trim() ||
    (hasCjk(item?.label) ? String(item.label).trim() : '') ||
    (hasCjk(rawName) ? rawName : '') ||
    (hasCjk(addr.state) ? String(addr.state).trim() : '');

  const nameEn = normalizeDiacritics(
    nd['name:en']?.trim() || rawName || String(item?.display_name || '').split(',')[0] || ''
  );

  const countryJa = getIntlRegionName(cc, ['ja']) || COUNTRY_NAME_JA[cc] || addr.country || '';
  const countryEn = getIntlRegionName(cc, ['en']) || COUNTRY_NAME_EN[cc] || addr.country || '';
  const stateJa = hasCjk(addr.state) ? sanitizeStateName(addr.state) : '';
  const stateEn = normalizeDiacritics(sanitizeStateName(addr.state || ''));

  const primary = preferJa ? nameJa || nameEn : nameEn || nameJa;
  const parts = [primary];

  if (tier === 'city' || tier === 'other') {
    const cityJa = [addr.city, addr.town, addr.village].find((v) => hasCjk(v)) || '';
    const cityEn = normalizeDiacritics(
      [addr.city, addr.town, addr.village].find((v) => v && !hasCjk(v)) || ''
    );
    const parent = preferJa
      ? stateJa || cityJa || stateEn || cityEn
      : stateEn || cityEn || stateJa || cityJa;
    if (parent && parent !== primary && !primary.startsWith(parent)) parts.push(parent);
  }
  const country = preferJa ? countryJa || countryEn : countryEn || countryJa;
  if (country && !parts.includes(country)) parts.push(country);

  return parts.filter(Boolean).join(', ');
}

const getQueryMatchBoost = (item, query = '') => {
  const qRaw = String(query || '').trim();
  const qNorm = normalizeDiacritics(qRaw).toLowerCase();
  if (!qNorm) return 0;

  const aliases = OVERSEAS_CITY_ALIASES[qRaw] || [];
  const aliasNorms = aliases.map((a) => normalizeDiacritics(a).toLowerCase());

  const addr = item?.address || {};
  const nd = item?.namedetails || {};
  const names = [
    item?.name,
    nd['name:ja'],
    nd['name:en'],
    addr.city,
    addr.state,
    addr.province,
    addr.region,
    item?.display_name
  ]
    .map((v) => normalizeDiacritics(v).toLowerCase())
    .filter(Boolean);

  if (names.some((n) => n === qNorm)) return 65;
  if (aliasNorms.some((a) => names.some((n) => n.startsWith(a.split(' ')[0])))) return 55;
  if (names.some((n) => n.startsWith(qNorm))) return 38;
  if (names.some((n) => n.includes(qNorm))) return 18;
  return 0;
};

const rankAndDedupeCandidates = (list, preferJa = true, query = '') => {
  if (!Array.isArray(list) || !list.length) return [];

  const qRaw = String(query || '').trim();
  const isAliasQuery = Boolean(OVERSEAS_CITY_ALIASES[qRaw]);

  const scored = list.map((item) => {
    const cls = String(item?.class || item?.category || '').toLowerCase();
    const type = String(item?.type || item?.addresstype || '').toLowerCase();
    const addr = item?.address || {};
    const cc = String(addr.country_code || '').toUpperCase();
    const tier = getCandidateTier(item);
    const isNoise = isFineGrainNoise(item);
    const isFacility = isFacilityCandidate(item);
    const labelPreview = formatCandidateLabel(item, preferJa);
    const hasJa = hasCjk(labelPreview) || hasCjk(item?.namedetails?.['name:ja']) || hasCjk(item?.name);
    const imp = Number.isFinite(Number(item?.importance)) ? Number(item.importance) : 0;
    const matchBoost = getQueryMatchBoost(item, query);

    let score = 0;
    if (tier === 'region') score += 75;
    else if (tier === 'city') score += 80;
    else score += 25;

    if (type === 'city' || type === 'administrative') score += 20;
    if (preferJa && hasJa) score += 20;
    if (cls === 'boundary' || cls === 'place') score += 20;
    if (tier === 'region' && (addr.state || addr.province || addr.region)) score += 15;
    // 「長野」検索では長野市を長野県より先に、「長野県」検索では県を先に出す
    if (/[都道府県]$/.test(qRaw)) {
      if (tier === 'region') score += 20;
    } else if (tier === 'city') {
      score += 15;
    }

    // 海外都市エイリアス検索時は、日本の同名・類似表記より海外本命を優先
    if (isAliasQuery && cc && cc !== 'JP') score += 45;
    if (isAliasQuery && cc === 'JP' && matchBoost < 50) score -= 45;

    score += imp * 55;
    score += matchBoost;
    if (isFacility) score -= 250;
    if (isNoise) score -= 200;

    return { item, score, tier, isNoise, isFacility, hasJa, imp, matchBoost };
  });

  const nonFacility = scored.filter((x) => !x.isFacility && !x.isNoise);
  const broadNonFacility = nonFacility.filter((x) => x.tier === 'region' || x.tier === 'city');
  const pool = broadNonFacility.length
    ? broadNonFacility
    : nonFacility.length
      ? nonFacility
      : scored;

  pool.sort((a, b) => b.score - a.score);

  // 本命（完全一致）があるとき、「大阪」に対する「大阪狭山」のような
  // 前方一致だけの別都市はノイズなので出さない（市・県の語尾違いは残す）
  const hasExactMatch = pool.some((x) => x.matchBoost >= 65);
  const visiblePool = hasExactMatch
    ? pool.filter((x) => {
        if (x.matchBoost >= 65) return true;
        const nd = x.item?.namedetails || {};
        const cores = [nd['name:ja'], nd['name:en'], x.item?.name]
          .map((v) => normalizeDiacritics(v).toLowerCase().replace(/(city|prefecture|province|state|市|県|府|都)$/, ''))
          .filter(Boolean);
        const qCore = normalizeDiacritics(qRaw).toLowerCase().replace(/(city|prefecture|province|state|市|県|府|都)$/, '');
        return !cores.some((c) => c.startsWith(qCore) && c.length - qCore.length >= 2);
      })
    : pool;

  const seen = new Set();
  const out = [];
  for (const { item, tier, score } of visiblePool) {
    const addr = item?.address || {};
    const cc = String(addr.country_code || '').toUpperCase();
    const label = formatCandidateLabel(item, preferJa);
    // 日本語表記と英語表記の同じ場所（大阪市 / Osaka）を1件にまとめる。
    // 英語名の語尾（City / Prefecture等）を外したものをキーにする
    const displayHead = normalizeDiacritics(
      item?.namedetails?.['name:en'] || label.split(',')[0] || item?.name || ''
    )
      .toLowerCase()
      .replace(/\s*(city|prefecture|province|state)$/, '')
      .trim();
    const key = `${cc}|${tier}|${displayHead}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({ ...item, display_name: label, _rankScore: score });
    if (out.length >= 6) break;
  }

  out.sort((a, b) => {
    const scoreDiff = (Number(b?._rankScore) || 0) - (Number(a?._rankScore) || 0);
    if (Math.abs(scoreDiff) >= 12) return scoreDiff;

    const tierOrder = { city: 0, region: 1, other: 2 };
    const ta = tierOrder[getCandidateTier(a)] ?? 9;
    const tb = tierOrder[getCandidateTier(b)] ?? 9;
    if (ta !== tb) return ta - tb;

    if (preferJa) {
      const jaA = hasCjk(a?.display_name) ? 0 : 1;
      const jaB = hasCjk(b?.display_name) ? 0 : 1;
      if (jaA !== jaB) return jaA - jaB;
    }
    return (Number(b?.importance) || 0) - (Number(a?.importance) || 0);
  });

  return out;
};

const pickName = (item, addr, langs) => {
  const nd = item?.namedetails || {};
  for (const l of langs) if (nd[`name:${l}`]?.trim()) return nd[`name:${l}`].trim();
  return (
    item?.name ||
    addr?.island ||
    addr?.city ||
    addr?.town ||
    addr?.village ||
    addr?.state ||
    (item?.display_name || '').split(',')[0].trim()
  );
};

const fetchRev = async (lat, lng, lang) => {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&namedetails=1&accept-language=${lang}&lat=${lat}&lon=${lng}`
    );
    return r.ok ? await r.json() : null;
  } catch (_) {
    return null;
  }
};

const searchCache = new Map();

async function fetchWithTimeout(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNominatimSearch(query, lang, featureType = '') {
  const ftParam = featureType ? `&featuretype=${encodeURIComponent(featureType)}` : '';
  const url =
    `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&namedetails=1` +
    `&accept-language=${lang}&limit=12${ftParam}&q=${encodeURIComponent(query)}`;
  const r = await fetchWithTimeout(url, 8000);
  if (!r.ok) return [];
  const list = await r.json();
  return Array.isArray(list) ? list : [];
}

async function fetchPhotonMapped(query) {
  const preferJa = hasCjk(query);
  const langs = preferJa ? ['en', 'de', 'fr'] : ['en'];
  for (const lang of langs) {
    try {
      const r = await fetchWithTimeout(
        `https://photon.komoot.io/api/?lang=${lang}&limit=15&q=${encodeURIComponent(query)}`,
        9000
      );
      if (!r.ok) continue;
      const d = await r.json();
      const features = d.features || [];
      if (!features.length) continue;
      return features.map((f) => {
        const p = f.properties || {};
        const [lon, lat] = f.geometry?.coordinates || [];
        const osmVal = String(p.osm_value || '').toLowerCase();
        const photonType = String(p.type || '').toLowerCase();
        const mappedType =
          osmVal === 'administrative'
            ? photonType === 'state' || photonType === 'county'
              ? 'state'
              : photonType === 'city' || photonType === 'town' || photonType === 'village'
                ? photonType
                : photonType || osmVal
            : osmVal;
        const name = p.name || '';
        return {
          lat,
          lon,
          name,
          class: p.osm_key || 'place',
          type: mappedType,
          display_name: [name, p.state, p.country].filter(Boolean).join(', '),
          namedetails: {
            ...(hasCjk(name) ? { 'name:ja': name } : {}),
            'name:en': name
          },
          addresstype: mappedType,
          address: {
            country: p.country || '',
            country_code: p.countrycode || '',
            state: p.state || '',
            city: p.city || '',
            island: osmVal === 'island' ? name : ''
          }
        };
      });
    } catch (_) {}
  }
  return [];
}

export async function searchPlaces(rawQuery) {
  const q = rawQuery.trim();
  if (!q) return [];
  const preferJa = hasCjk(q);
  const cacheKey = `${preferJa ? 'ja' : 'en'}|${normalizeDiacritics(q).toLowerCase()}`;
  if (searchCache.has(cacheKey)) return searchCache.get(cacheKey);

  const aliasQueries = OVERSEAS_CITY_ALIASES[q] || [];
  const queries = [...aliasQueries, q];

  if (/(諸島|列島)$/.test(q)) {
    queries.push(`${q.replace(/(諸島|列島)$/, '')}島`, q.replace(/(諸島|列島)$/, ''));
  }
  if (/島$/.test(q) && q.length > 1) queries.push(q.replace(/島$/, ''));
  if (preferJa && !aliasQueries.length && q.length >= 2) {
    if (/[都道府県]$/.test(q)) {
      // 「長野県」→「長野市」のように、県と市の両方を候補に出す
      queries.push(`${q.slice(0, -1)}市`);
    } else if (/^[\u4e00-\u9fff々]+$/.test(q)) {
      // 「長野」だけだと他県の町名が大量にヒットして長野市・長野県が埋もれるため、
      // 漢字の地名は市・県を付けた形でも検索する（固定辞書は持たない）
      queries.push(`${q}市`, `${q}県`);
    }
  }

  const collected = [];

  const queryLists = await Promise.all(
    [...new Set(queries)].slice(0, 4).map(async (query) => {
      const queryPreferJa = hasCjk(query);
      try {
        let list = await fetchNominatimSearch(query, queryPreferJa ? 'ja' : 'en', '');
        if (!list.length && queryPreferJa) {
          list = await fetchNominatimSearch(query, 'en', '');
        }
        return list;
      } catch (_) {
        return [];
      }
    })
  );
  for (const list of queryLists) collected.push(...list);

  const currentRanked = rankAndDedupeCandidates(collected, preferJa, q);
  const broadCount = currentRanked.filter((it) => {
    const t = getCandidateTier(it);
    return t === 'region' || t === 'city';
  }).length;

  if (broadCount < 2) {
    try {
      const fallbackQuery = aliasQueries[0] || q;
      const stateList = await fetchNominatimSearch(fallbackQuery, preferJa ? 'ja' : 'en', '');
      if (stateList.length) collected.push(...stateList);
    } catch (_) {}
    // Photon側でも市・県を付けた形で探す（「長野」だけだと他県の町名しか返らない）
    const photonQueries = aliasQueries.length ? [aliasQueries[0]] : [...new Set(queries)].slice(0, 3);
    const photonLists = await Promise.all(
      photonQueries.map((pq) => fetchPhotonMapped(pq).catch(() => []))
    );
    for (const list of photonLists) collected.push(...list);
  }

  if (collected.length < 3) {
    try {
      const photonMapped = await fetchPhotonMapped(aliasQueries[0] || q);
      if (photonMapped.length) collected.push(...photonMapped);
    } catch (_) {}
  }

  const ranked = rankAndDedupeCandidates(collected, preferJa, q);
  if (ranked.length) {
    searchCache.set(cacheKey, ranked);
    return ranked;
  }

  return [];
}

export async function applyCandidateToForm(form, item) {
  const addr = item.address || {};
  const cc = (addr.country_code || '').toUpperCase();
  const placeType = classifyPlaceType(item);
  const rawQuery = String(document.getElementById('geocode_query')?.value || '').trim();
  const rawItemName = String(item?.name || '').trim();

  const ndJa = String(item?.namedetails?.['name:ja'] || '').trim();
  const labelJa = hasCjk(item?.label) ? String(item.label).trim() : '';
  const addrStateJa = hasCjk(addr.state) ? String(addr.state).trim() : '';

  let nameJa =
    ndJa ||
    labelJa ||
    (hasCjk(rawItemName) ? rawItemName : '') ||
    addrStateJa ||
    (hasCjk(rawQuery) ? rawQuery : '') ||
    '';

  const rawNameEn =
    pickName(item, addr, ['en']) ||
    (/^[a-zA-Z0-9\s.'-]+$/.test(rawQuery) ? rawQuery : '') ||
    rawItemName ||
    nameJa;
  let nameEn = normalizeDiacritics(rawNameEn);
  const latNum = Number(item.lat);
  const lngNum = Number(item.lon);

  document.getElementById('country_code').value = cc || 'PH';
  const regionEl = document.getElementById('region');
  if (regionEl && REGION_BY_COUNTRY[cc]) regionEl.value = REGION_BY_COUNTRY[cc];
  document.getElementById('lat').value = Number.isFinite(latNum) ? latNum.toFixed(6) : '';
  document.getElementById('lng').value = Number.isFinite(lngNum) ? lngNum.toFixed(6) : '';

  const [revJa, revEn] =
    Number.isFinite(latNum) && Number.isFinite(lngNum)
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

  const rawStateEn = enAddr.state || enAddr.province || enAddr.region || '';
  let stateEn = normalizeDiacritics(sanitizeStateName(rawStateEn));
  const rawStateJa = jaAddr.state || jaAddr.province || jaAddr.region || addr.state || '';
  let stateJa = hasCjk(rawStateJa) ? sanitizeStateName(rawStateJa) : '';
  // 県・州そのものを選んだ場合、都市名と州が同じになるので州は空欄にする
  if (stateJa && stateJa === nameJa) stateJa = '';
  if (stateEn && stateEn.toLowerCase() === nameEn.toLowerCase()) stateEn = '';

  if (!hasCjk(nameJa)) {
    const revJaName = String(jaNd['name:ja'] || '').trim();
    const revJaPlace =
      placeType === 'island'
        ? jaAddr.island
        : placeType === 'city'
          ? jaAddr.city || jaAddr.town || jaAddr.village || jaAddr.state
          : jaAddr.state || jaAddr.city || jaAddr.town || jaAddr.village;
    nameJa =
      (hasCjk(revJaName) ? revJaName : '') ||
      (hasCjk(revJaPlace) ? String(revJaPlace).trim() : '') ||
      rawItemName;
  }

  // 日本の都市名は「東京」と同じ形に揃える（長野県・長野市 → 長野）。
  // 県と市で別々の都市として登録されてごっちゃになるのを防ぐ
  if (cc === 'JP') {
    nameJa = nameJa.replace(/(都|府|県|市)$/, '');
    nameEn = nameEn.replace(/\s+(Prefecture|City)$/i, '');
    if (stateJa && stateJa.replace(/(都|府|県)$/, '') === nameJa) stateJa = '';
    if (
      stateEn &&
      stateEn.replace(/\s+Prefecture$/i, '').toLowerCase() === nameEn.toLowerCase()
    ) {
      stateEn = '';
    }
  }

  document.getElementById('country_name').value = countryJa;
  document.getElementById('country_name_en').value = normalizeDiacritics(
    enAddr.country || getIntlRegionName(cc, ['en']) || COUNTRY_NAME_EN[cc] || ''
  );
  document.getElementById('city_name').value = nameJa;
  document.getElementById('city_name_en').value = nameEn;
  document.getElementById('state').value = stateJa;
  document.getElementById('state_en').value = stateEn;
  if (form) Object.assign(form.dataset, { state: stateJa, stateEn, placeType });

  const ptEl = document.getElementById('place_type');
  if (ptEl && ptEl.value === 'auto' && (placeType === 'island' || placeType === 'city')) ptEl.value = placeType;

  const fallbackCityEn = normalizeDiacritics(
    nameEn ||
      revEn?.namedetails?.['name:en'] ||
      enAddr.city ||
      enAddr.town ||
      enAddr.village ||
      enAddr.state ||
      String(revEn?.display_name || '').split(',')[0].trim() ||
      nameJa
  );

  const curEn = String(document.getElementById('city_name_en')?.value || '').trim();
  if (!curEn || isFacilityLikeName(curEn) || isSeaOrWaterName(curEn)) {
    const revCityEn =
      placeType === 'island' ? enAddr.island : enAddr.city || enAddr.town || enAddr.village;
    document.getElementById('city_name_en').value = isFacilityLikeName(revCityEn)
      ? fallbackCityEn
      : normalizeDiacritics(revCityEn || fallbackCityEn);
  }
}

export function initQueryPrefill(form, geocodeInput) {
  if (!form) return;
  const params = new URLSearchParams(window.location.search);
  if (!params.toString()) return;

  for (const id of [
    'country_code',
    'region',
    'country_name',
    'country_name_en',
    'city_name',
    'city_name_en',
    'state',
    'state_en'
  ]) {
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
  const cityNameEn = normalizeDiacritics((params.get('city_name_en') || '').trim());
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
  if (enCityEl && enCityEl.value) enCityEl.value = normalizeDiacritics(enCityEl.value);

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
  const stateEnParam = normalizeDiacritics((params.get('state_en') || '').trim());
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
            : enAddr.city || enAddr.town || enAddr.village;
        const fallbackCityEn = revEn?.namedetails?.['name:en'] || cityNameEn || (cityName === 'ローマ' ? 'Rome' : '');
        if (revCityEn && !isFacilityLikeName(revCityEn) && !isSeaOrWaterName(revCityEn)) {
          enCityEl.value = normalizeDiacritics(revCityEn);
        } else if (fallbackCityEn) {
          enCityEl.value = normalizeDiacritics(fallbackCityEn);
        }
      }
      const revStateEn = normalizeDiacritics(
        sanitizeStateName(enAddr.state || enAddr.province || enAddr.region || '')
      );
      if (stateEnEl && !stateEnEl.value && revStateEn) {
        stateEnEl.value = revStateEn;
        form.dataset.stateEn = revStateEn;
      }
      const revStateJa = sanitizeStateName(
        jaAddr.state || jaAddr.province || jaAddr.region || revJa?.namedetails?.['state:ja'] || ''
      );
      if (stateEl && !stateEl.value && hasCjk(revStateJa)) {
        stateEl.value = revStateJa;
        form.dataset.state = revStateJa;
      }
    })();
  }
}