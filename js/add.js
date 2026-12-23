const STORAGE_KEY = 'voyage_log_custom_data_v1';
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbxRYNaaKvkHufSS9aSC2xMsTLgU7mEWBjZ5C-t47BLu_3m6DOl3GBY-uVyLQ18vE4WGyA/exec';

const REGION_BY_COUNTRY = {
  JP: 'EAST ASIA',
  KR: 'EAST ASIA',
  CN: 'EAST ASIA',
  TW: 'EAST ASIA',
  TH: 'SOUTHEAST ASIA',
  PH: 'SOUTHEAST ASIA',
  VN: 'SOUTHEAST ASIA',
  ID: 'SOUTHEAST ASIA',
  MY: 'SOUTHEAST ASIA',
  SG: 'SOUTHEAST ASIA',
  IN: 'SOUTH ASIA',
  FR: 'EUROPE',
  IT: 'EUROPE',
  ES: 'EUROPE',
  GB: 'EUROPE',
  CH: 'EUROPE',
  DE: 'EUROPE',
  US: 'NORTH AMERICA',
  CA: 'NORTH AMERICA',
  AU: 'OCEANIA',
  NZ: 'OCEANIA'
};

const COUNTRY_NAME_EN = {
  JP: 'Japan',
  KR: 'South Korea',
  CN: 'China',
  TW: 'Taiwan',
  TH: 'Thailand',
  PH: 'Philippines',
  VN: 'Vietnam',
  ID: 'Indonesia',
  MY: 'Malaysia',
  SG: 'Singapore',
  IN: 'India',
  FR: 'France',
  IT: 'Italy',
  ES: 'Spain',
  GB: 'United Kingdom',
  CH: 'Switzerland',
  DE: 'Germany',
  US: 'United States',
  CA: 'Canada',
  AU: 'Australia',
  NZ: 'New Zealand'
};

const SPOT_TYPE_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  cafe: 'カフェ',
  goods: '雑貨'
};

const state = {
  spots: [],
  photos: [],
  companions: []
};

const form = document.getElementById('record-form');
const statusMsg = document.getElementById('status-msg');
const geocodeInput = document.getElementById('geocode_query');
if (geocodeInput && !geocodeInput.placeholder) {
  geocodeInput.placeholder = '日本語または英語で検索してください';
}

function setStatus(text, isError = false) {
  if (!statusMsg) return;
  statusMsg.textContent = text;
  statusMsg.style.color = isError ? '#fda4af' : '#bae6fd';
}

function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  const kind = (city.place_type || 'city').trim().toLowerCase();
  const statePart = String(city.state_en || city.state || '').trim().toLowerCase();
  return `${city.country_code || ''}__${kind}__${name}__${statePart}`;
}

function loadStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { countries: [], cities: [] };
    const parsed = JSON.parse(raw);
    return {
      countries: Array.isArray(parsed.countries) ? parsed.countries : [],
      cities: Array.isArray(parsed.cities) ? parsed.cities : []
    };
  } catch (_) {
    return { countries: [], cities: [] };
  }
}

function stripInlineImages(data) {
  const copy = JSON.parse(JSON.stringify(data || { countries: [], cities: [] }));
  const cleanPhotos = (list) => {
    if (!Array.isArray(list)) return [];
    return list.map((p) => {
      if (!p || typeof p !== 'object') return p;
      const isDataUrl = typeof p.url === 'string' && p.url.startsWith('data:');
      return { ...p, url: isDataUrl ? '' : p.url };
    });
  };

  if (Array.isArray(copy.photos)) copy.photos = cleanPhotos(copy.photos);
  if (Array.isArray(copy.cities)) {
    copy.cities = copy.cities.map((c) => ({
      ...c,
      photos: cleanPhotos(c.photos),
      spots: Array.isArray(c.spots)
        ? c.spots.map((s) => ({ ...s, photos: cleanPhotos(s.photos) }))
        : [],
      visits: Array.isArray(c.visits)
        ? c.visits.map((v) => ({
            ...v,
            photos: cleanPhotos(v.photos),
            spots: Array.isArray(v.spots)
              ? v.spots.map((s) => ({ ...s, photos: cleanPhotos(s.photos) }))
              : []
          }))
        : []
    }));
  }
  return copy;
}

function saveStorage(data) {
  try {
    const lightweight = stripInlineImages(data);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lightweight));
  } catch (err) {
    console.warn('localStorage保存をスキップしました:', err);
  }
}

function getSpotTypeLabel(spot) {
  return spot.type_label || SPOT_TYPE_LABELS[spot.type] || spot.type;
}

// 年月日セレクト初期化
function initDateSelects() {
  const nowYear = new Date().getFullYear();
  const years = Array.from({ length: 30 }, (_, i) => nowYear - i);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const days = Array.from({ length: 31 }, (_, i) => i + 1);

  const fill = (id, values, pad = false) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '<option value="">--</option>';
    values.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = pad ? String(v).padStart(2, '0') : String(v);
      opt.textContent = pad ? String(v).padStart(2, '0') : String(v);
      el.appendChild(opt);
    });
  };

  ['visit_start', 'visit_end'].forEach((prefix) => {
    fill(`${prefix}_year`, years, false);
    fill(`${prefix}_month`, months, true);
    fill(`${prefix}_day`, days, true);

    const syncHidden = () => {
      const y = document.getElementById(`${prefix}_year`)?.value;
      const m = document.getElementById(`${prefix}_month`)?.value;
      const d = document.getElementById(`${prefix}_day`)?.value;
      const hidden = document.getElementById(prefix);
      if (hidden) hidden.value = y && m && d ? `${y}-${m}-${d}` : '';
    };

    ['year', 'month', 'day'].forEach((part) => {
      document.getElementById(`${prefix}_${part}`)?.addEventListener('change', syncHidden);
    });
  });
}

// 同行者（1人ずつ追加できるUI）
function initCompanionsUI() {
  const input = document.getElementById('companions');
  if (!input) return;

  const parent = input.parentElement;
  if (!parent) return;

  const row = document.createElement('div');
  row.className = 'companion-input-row';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn-ghost companion-add-btn';
  addBtn.textContent = '+ 追加';

  const chips = document.createElement('div');
  chips.id = 'companion-chip-list';
  chips.className = 'companion-chip-list';

  const renderChips = () => {
    chips.innerHTML = '';
    state.companions.forEach((name, idx) => {
      const chip = document.createElement('span');
      chip.className = 'companion-chip';

      const text = document.createElement('span');
      text.textContent = name;

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chip-remove-btn';
      del.setAttribute('aria-label', `${name}を削除`);
      del.textContent = '×';
      del.onclick = () => {
        state.companions.splice(idx, 1);
        renderChips();
      };

      chip.appendChild(text);
      chip.appendChild(del);
      chips.appendChild(chip);
    });
  };

  const addCurrent = () => {
    const raw = input.value.trim();
    if (!raw) return;
    raw
      .split(/[\/／・,、|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((name) => {
        if (!state.companions.includes(name)) state.companions.push(name);
      });
    input.value = '';
    renderChips();
  };

  addBtn.addEventListener('click', addCurrent);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCurrent();
    }
  });

  parent.insertBefore(row, input);
  row.appendChild(input);
  row.appendChild(addBtn);
  parent.appendChild(chips);
}

// ジオコーディング
function classifyPlaceType(item) {
  const cls = item.class || '';
  const type = item.type || '';
  if (type === 'island' || type === 'archipelago' || /島|諸島|island|islands/i.test(item.display_name || '')) {
    return 'island';
  }
  if (cls === 'tourism' || type === 'attraction') return 'spot';
  return 'city';
}

function resolvePlaceType(fd, cityName, cityNameEn) {
  const selected = String(fd.get('place_type') || 'auto').trim().toLowerCase();
  if (selected === 'island' || selected === 'city') return selected;

  const fromDataset = String(form?.dataset.placeType || '').trim().toLowerCase();
  if (fromDataset === 'island') return 'island';

  const combined = `${cityName} ${cityNameEn}`;
  if (/島$|諸島$|列島$|\bislands?\b|\barchipelago\b/i.test(combined)) {
    return 'island';
  }
  return 'city';
}

function pickLocalizedName(item, addr, langs = ['ja', 'en']) {
  const nd = item?.namedetails || {};
  for (const lang of langs) {
    const v = nd[`name:${lang}`];
    if (v && String(v).trim()) return String(v).trim();
  }
  return (
    item?.name ||
    addr?.island ||
    addr?.archipelago ||
    addr?.city ||
    addr?.town ||
    addr?.village ||
    addr?.municipality ||
    (item?.display_name || '').split(',')[0].trim()
  );
}

function buildFallbackQueries(rawQuery) {
  const q = rawQuery.trim();
  const queries = [q];

  if (/(諸島|列島)$/.test(q)) {
    const base = q.replace(/(諸島|列島)$/, '');
    queries.push(`${base}島`, base);
  }
  if (/島$/.test(q) && q.length > 1) {
    queries.push(q.replace(/島$/, ''));
  }
  return Array.from(new Set(queries.filter(Boolean)));
}

function isFacilityLikeName(name) {
  return /\b(city hall|town hall|municipality|station|airport|terminal|hospital|school|university)\b|市役所|区役所|役場|駅|空港/i.test(
    String(name || '')
  );
}

function isSeaOrWaterName(name) {
  return /\b(sea|ocean|bay|gulf|strait|channel)\b|海$|湾$|海峡$/i.test(String(name || '').trim());
}

async function fetchNominatim(query, lang = 'ja,en') {
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&namedetails=1&accept-language=${encodeURIComponent(lang)}&limit=6&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  return res.json();
}

async function fetchPhoton(query) {
  const url = `https://photon.komoot.io/api/?lang=en&limit=6&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const data = await res.json();
  return (data.features || []).map((f) => {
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
        island: p.osm_value === 'island' ? p.name : '',
        city: p.city || ''
      }
    };
  });
}

async function searchPlaces(rawQuery) {
  const q = rawQuery.trim();
  if (!q) return [];

  const candidates = buildFallbackQueries(q);

  for (const query of candidates) {
    try {
      const jaItems = await fetchNominatim(query, 'ja,en');
      if (jaItems.length) return jaItems;
    } catch (err) {
      console.warn('Nominatim (ja,en) fallback:', err);
    }

    try {
      const enItems = await fetchNominatim(query, 'en');
      if (enItems.length) return enItems;
    } catch (err) {
      console.warn('Nominatim (en) fallback:', err);
    }
  }

  return fetchPhoton(q);
}

async function fetchEnglishAddressByCoords(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&namedetails=1&accept-language=en&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function applyCandidateToForm(item) {
  const addr = item.address || {};
  const cc = (addr.country_code || '').toUpperCase();
  const placeType = classifyPlaceType(item);

  const rawQuery = String(document.getElementById('geocode_query')?.value || '').trim();
  const isAsciiQuery = /^[a-zA-Z0-9\s.'-]+$/.test(rawQuery);

  const primaryNameJa = pickLocalizedName(item, addr, ['ja']) || item.name || rawQuery;
  const primaryNameEn =
    pickLocalizedName(item, addr, ['en']) ||
    (isAsciiQuery ? rawQuery : '') ||
    item.name ||
    primaryNameJa;

  document.getElementById('country_code').value = cc || 'PH';
  const regionEl = document.getElementById('region');
  if (regionEl && REGION_BY_COUNTRY[cc]) regionEl.value = REGION_BY_COUNTRY[cc];

  const countryNameJa = item.namedetails?.['name:ja'] || addr.country || '';
  const countryNameEn = COUNTRY_NAME_EN[cc] || '';

  const stateJa = String(addr.state || addr.region || '').trim();
  let stateEn = '';

  document.getElementById('country_name').value = countryNameJa;
  document.getElementById('country_name_en').value = countryNameEn;
  document.getElementById('city_name').value = primaryNameJa;
  document.getElementById('city_name_en').value = primaryNameEn;

  const stateEl = document.getElementById('state');
  const stateEnEl = document.getElementById('state_en');
  if (stateEl) stateEl.value = stateJa;
  if (stateEnEl) stateEnEl.value = stateEn;
  if (form) {
    form.dataset.state = stateJa;
    form.dataset.stateEn = stateEn;
  }

  const latNum = Number(item.lat);
  const lngNum = Number(item.lon);
  document.getElementById('lat').value = latNum.toFixed(6);
  document.getElementById('lng').value = lngNum.toFixed(6);

  form.dataset.placeType = placeType;
  const placeTypeSelect = document.getElementById('place_type');
  if (placeTypeSelect && placeTypeSelect.value === 'auto' && (placeType === 'island' || placeType === 'city')) {
    placeTypeSelect.value = placeType;
  }

  if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
    const rev = await fetchEnglishAddressByCoords(latNum, lngNum);
    const revAddr = rev?.address || {};
    const revCountryEn = COUNTRY_NAME_EN[cc] || revAddr.country || countryNameEn;
    const revStateEn = String(revAddr.state || revAddr.region || '').trim();

    if (revCountryEn && document.getElementById('country_name_en')) {
      document.getElementById('country_name_en').value = revCountryEn;
    }

    // すでに候補由来の英語名がある場合は、施設名・海域名・空欄のときだけ逆ジオで補完
    const currentEn = String(document.getElementById('city_name_en')?.value || '').trim();
    const shouldReplaceEn = !currentEn || isFacilityLikeName(currentEn) || isSeaOrWaterName(currentEn);
    if (shouldReplaceEn) {
      const revCityEn =
        placeType === 'island'
          ? revAddr.island || rev?.namedetails?.['name:en'] || primaryNameEn
          : revAddr.city || revAddr.town || revAddr.village || rev?.namedetails?.['name:en'] || primaryNameEn;
      const cleanedCityEn = isFacilityLikeName(revCityEn)
        ? (primaryNameEn || revStateEn || primaryNameJa)
        : revCityEn;
      if (cleanedCityEn && document.getElementById('city_name_en')) {
        document.getElementById('city_name_en').value = cleanedCityEn;
      }
    }

    if (revStateEn && !stateEnEl?.value) {
      stateEn = revStateEn;
      if (stateEnEl) stateEnEl.value = revStateEn;
      if (form) form.dataset.stateEn = revStateEn;
    }
  }
}

function initQueryPrefill() {
  if (!form) return;
  const params = new URLSearchParams(window.location.search);
  if (!params.toString()) return;

  const setVal = (id, key) => {
    const val = params.get(key);
    const el = document.getElementById(id);
    if (el && val !== null && val !== '') el.value = val;
  };

  setVal('country_code', 'country_code');
  setVal('region', 'region');
  setVal('country_name', 'country_name');
  setVal('country_name_en', 'country_name_en');
  setVal('city_name', 'city_name');
  setVal('city_name_en', 'city_name_en');
  setVal('state', 'state');
  setVal('state_en', 'state_en');
  setVal('lat', 'lat');
  setVal('lng', 'lng');

  const placeType = (params.get('place_type') || '').trim().toLowerCase();
  if (placeType === 'island' || placeType === 'city') {
    const selectEl = document.getElementById('place_type');
    if (selectEl) selectEl.value = placeType;
    form.dataset.placeType = placeType;
  }
  const stateParam = String(params.get('state') || '').trim();
  if (stateParam) form.dataset.state = stateParam;
  const stateEnParam = String(params.get('state_en') || '').trim();
  if (stateEnParam) form.dataset.stateEn = stateEnParam;
}

function renderGeocodeCandidates(items) {
  const wrap = document.getElementById('geocode-candidates');
  if (!wrap) return;
  wrap.innerHTML = '';

  if (!items.length) {
    wrap.innerHTML = '<span class="hint">候補が見つかりませんでした。英語名や国名を足すか手入力してください。</span>';
    return;
  }

  const badgeText = { island: '島', spot: '名所', city: '都市' };

  items.forEach((item) => {
    const kind = classifyPlaceType(item);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost';
    const shortLabel = (item.display_name || '').split(',').slice(0, 3).join(', ');
    btn.textContent = `[${badgeText[kind]}] ${shortLabel}`;
    btn.onclick = () => {
      void applyCandidateToForm(item);
      setStatus(`「${item.name || shortLabel}」を反映したよ`);
    };
    wrap.appendChild(btn);
  });
}

document.getElementById('btn-geocode')?.addEventListener('click', async () => {
  const q = document.getElementById('geocode_query')?.value.trim();
  if (!q) {
    setStatus('検索ワードを入れてね', true);
    return;
  }
  setStatus(`「${q}」を検索中...`);
  try {
    const items = await searchPlaces(q);
    renderGeocodeCandidates(items);
    setStatus(items.length ? `${items.length}件出たよ` : '候補は0件だった');
  } catch (err) {
    console.error('geocode error:', err);
    setStatus(`検索エラー: ${err.message}`, true);
  }
});

// スポット候補検索
function initSpotSearchUI() {
  const spotNameInput = document.getElementById('spot_name');
  const searchBtn = document.getElementById('btn-spot-lookup');
  const candBox = document.getElementById('spot-candidates');
  if (!spotNameInput || !searchBtn || !candBox) return;

  searchBtn.addEventListener('click', async () => {
    const cityName = document.getElementById('city_name')?.value.trim() || '';
    const raw = spotNameInput.value.trim();
    const query = raw ? (cityName && !raw.includes(cityName) ? `${raw} ${cityName}` : raw) : cityName;
    if (!query) {
      setStatus('スポット名か都市名を入れてから検索してね', true);
      return;
    }

    setStatus(`「${query}」を検索中...`);
    candBox.innerHTML = '';

    try {
      const items = await searchPlaces(query);
      if (!items.length) {
        candBox.innerHTML = '<span class="hint">候補が見つからなかったよ</span>';
        return;
      }
      items.forEach((item) => {
        const label = item.name || (item.display_name || '').split(',')[0].trim();
        if (!label) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-ghost';
        btn.textContent = label;
        btn.onclick = () => {
          spotNameInput.value = label;
          candBox.innerHTML = '';
          setStatus(`「${label}」をセットしたよ`);
        };
        candBox.appendChild(btn);
      });
      setStatus(`${items.length}件出たよ`);
    } catch (err) {
      console.error('spot geocode error:', err);
      setStatus(`検索エラー: ${err.message}`, true);
    }
  });
}

// 画像読み込み（GAS送信向けに軽量化）
async function readImageFile(file, spotId = '') {
  let gps = null;
  if (window.exifr?.gps) {
    try {
      gps = await window.exifr.gps(file);
    } catch (_) {}
  }

  const caption = file.name.replace(/\.[^.]+$/, '');
  const bitmap = await createImageBitmap(file);
  const maxSide = 800;
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > maxSide ? maxSide / longest : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL('image/webp', 0.65);

  return { url: dataUrl, caption, spot_id: spotId, gps };
}

async function appendFilesToState(files, spotId = '') {
  if (!files.length) return;
  setStatus('読み込み中...');
  for (const file of files) {
    const item = await readImageFile(file, spotId);
    state.photos.push(item);
    if (item.gps?.latitude && item.gps?.longitude && !document.getElementById('lat').value) {
      document.getElementById('lat').value = item.gps.latitude.toFixed(6);
      document.getElementById('lng').value = item.gps.longitude.toFixed(6);
    }
  }
  renderSpots();
  renderPhotoPreviews();
  setStatus(`${files.length}枚追加したよ`);
}

function renderSpots() {
  const ul = document.getElementById('spot-list');
  if (!ul) return;
  ul.innerHTML = '';
  ul.style.display = 'flex';
  ul.style.flexDirection = 'column';
  ul.style.gap = '14px';
  ul.style.marginTop = '14px';

  state.spots.forEach((s, idx) => {
    const linked = state.photos
      .map((p, photoIdx) => ({ photo: p, photoIdx }))
      .filter(({ photo }) => photo.spot_id === s.spot_id);

    const card = document.createElement('li');
    card.className = 'spot-entry-card';
    card.style.padding = '16px';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '12px';

    const head = document.createElement('div');
    head.className = 'spot-entry-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'spot-title-wrap';

    const badge = document.createElement('span');
    badge.className = 'spot-type-badge';
    badge.textContent = getSpotTypeLabel(s);

    const nameEl = document.createElement('span');
    nameEl.className = 'spot-name-text';
    nameEl.textContent = s.name;

    titleWrap.appendChild(badge);
    titleWrap.appendChild(nameEl);

    const actions = document.createElement('div');
    actions.className = 'spot-actions';

    const addPhotoBtn = document.createElement('button');
    addPhotoBtn.type = 'button';
    addPhotoBtn.className = 'btn-mini';
    addPhotoBtn.textContent = '+ 写真を追加';
    addPhotoBtn.onclick = () => {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.multiple = true;
      picker.onchange = (e) => appendFilesToState(Array.from(e.target.files || []), s.spot_id);
      picker.click();
    };

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn-mini is-danger';
    del.textContent = '削除';
    del.onclick = () => {
      const removedId = state.spots[idx]?.spot_id;
      state.spots.splice(idx, 1);
      if (removedId) {
        state.photos.forEach((p) => {
          if (p.spot_id === removedId) p.spot_id = '';
        });
      }
      renderSpots();
      renderPhotoPreviews();
    };

    actions.appendChild(addPhotoBtn);
    actions.appendChild(del);
    head.appendChild(titleWrap);
    head.appendChild(actions);
    card.appendChild(head);

    // 1. 写真を先に表示
    if (linked.length) {
      const miniGrid = document.createElement('div');
      miniGrid.className = 'spot-photos-mini';
      miniGrid.style.marginTop = '2px';
      miniGrid.style.marginBottom = '2px';
      linked.forEach(({ photo, photoIdx }) => {
        const thumb = document.createElement('div');
        thumb.className = 'spot-photo-thumb';

        const img = document.createElement('img');
        img.src = photo.url;
        img.alt = photo.caption;

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'photo-remove-btn';
        rm.textContent = '×';
        rm.onclick = () => {
          state.photos[photoIdx].spot_id = '';
          renderSpots();
          renderPhotoPreviews();
        };

        thumb.appendChild(img);
        thumb.appendChild(rm);
        miniGrid.appendChild(thumb);
      });
      card.appendChild(miniGrid);
    }

    // 2. そのあとに訪問メモ
    const memoWrap = document.createElement('div');
    memoWrap.style.display = 'flex';
    memoWrap.style.flexDirection = 'column';
    memoWrap.style.gap = '6px';

    const memoLabel = document.createElement('label');
    memoLabel.className = 'spot-memo-label';
    memoLabel.textContent = '訪問メモ';

    const memoInput = document.createElement('input');
    memoInput.type = 'text';
    memoInput.className = 'spot-memo-input';
    memoInput.value = s.memo || '';
    memoInput.setAttribute('aria-label', `${s.name}の訪問メモ`);
    memoInput.oninput = () => {
      state.spots[idx].memo = memoInput.value;
    };

    memoWrap.appendChild(memoLabel);
    memoWrap.appendChild(memoInput);
    card.appendChild(memoWrap);

    ul.appendChild(card);
  });
}

document.getElementById('btn-add-spot')?.addEventListener('click', () => {
  const selectEl = document.getElementById('spot_type');
  const type = selectEl?.value || 'landmark';
  const typeLabel = selectEl?.selectedOptions?.[0]?.textContent?.trim() || type;
  const name = document.getElementById('spot_name')?.value.trim();
  if (!name) return;

  state.spots.push({
    spot_id: `spot_${Date.now()}_${state.spots.length}`,
    type,
    type_label: typeLabel,
    name,
    memo: '',
    photos: []
  });
  document.getElementById('spot_name').value = '';
  renderSpots();
  renderPhotoPreviews();
});

// 都市直下（spot_id === ''）のみ表示（ファイル名・セレクトは非表示）
function renderPhotoPreviews() {
  const wrap = document.getElementById('photo-preview-list');
  if (!wrap) return;
  wrap.innerHTML = '';
  wrap.className = 'photo-preview-grid photo-preview-grid--compact';

  const unlinked = state.photos
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => !p.spot_id);

  unlinked.forEach(({ p, idx }) => {
    const card = document.createElement('div');
    card.className = 'photo-preview-card photo-preview-card--compact';

    const img = document.createElement('img');
    img.src = p.url;
    img.alt = p.caption;
    img.className = 'photo-preview-img photo-preview-img--compact';

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'photo-remove-btn photo-remove-btn--compact';
    del.setAttribute('aria-label', `${p.caption}を削除`);
    del.textContent = '×';
    del.onclick = () => {
      state.photos.splice(idx, 1);
      renderSpots();
      renderPhotoPreviews();
    };

    card.appendChild(img);
    card.appendChild(del);
    wrap.appendChild(card);
  });
}

document.getElementById('photos')?.addEventListener('change', async (e) => {
  await appendFilesToState(Array.from(e.target.files || []), '');
  e.target.value = '';
});

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = form.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn?.textContent || '保存する';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = '保存中...';
  }

  const fd = new FormData(form);
  const countryCode = (fd.get('country_code') || 'PH').toUpperCase();
  const countryName = String(fd.get('country_name') || '').trim();
  const countryNameEn = String(fd.get('country_name_en') || '').trim();
  const cityName = String(fd.get('city_name') || '').trim();
  const cityNameEn = String(fd.get('city_name_en') || '').trim();
  const stateName = String(fd.get('state') || form.dataset.state || '').trim();
  const stateEn = String(fd.get('state_en') || form.dataset.stateEn || '').trim();
  const lat = Number(fd.get('lat'));
  const lng = Number(fd.get('lng'));
  const visitStart = String(fd.get('visit_start') || '');
  const visitEnd = String(fd.get('visit_end') || '');
  const placeType = resolvePlaceType(fd, cityName, cityNameEn);

  const typedCompanions = String(fd.get('companions') || '')
    .split(/[\/／・,、|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const companionsList = Array.from(new Set([...state.companions, ...typedCompanions]));
  const companionsText = companionsList.join(' / ');

  const current = loadStorage();

  const countryIdx = current.countries.findIndex((c) => c.country_code === countryCode);
  const countryEntry = {
    country_code: countryCode,
    country_name: countryName || countryCode,
    country_name_en: countryNameEn,
    region: fd.get('region') || REGION_BY_COUNTRY[countryCode] || 'WORLD',
    memo: countryIdx >= 0 ? current.countries[countryIdx].memo : '',
    visits: [
      ...(countryIdx >= 0 && Array.isArray(current.countries[countryIdx].visits)
        ? current.countries[countryIdx].visits
        : []),
      ...(visitStart || visitEnd ? [{ start: visitStart, end: visitEnd }] : [])
    ]
  };
  if (countryIdx >= 0) current.countries[countryIdx] = { ...current.countries[countryIdx], ...countryEntry };
  else current.countries.push(countryEntry);

  const cityId = `${countryCode}_${cityNameEn || cityName}`.toLowerCase().replace(/\s+/g, '_');
  const cityEntry = {
    city_id: cityId,
    country_code: countryCode,
    place_type: placeType,
    state: stateName,
    state_en: stateEn,
    city_name: cityName,
    city_name_en: cityNameEn || cityName,
    lat,
    lng,
    visit_count: 1,
    visit_dates: visitStart && visitEnd ? `${visitStart}〜${visitEnd}` : visitStart || visitEnd || '-',
    companions: companionsText,
    highlights: '',
    summary: String(fd.get('summary') || '').trim(),
    spots: state.spots.map((s) => ({ ...s, memo: s.memo || '' })),
    photos: state.photos.map(({ url, caption, spot_id }) => ({
      url,
      caption,
      spot_id: spot_id || ''
    }))
  };

  const key = getCityDedupKey(cityEntry);
  const cityIdx = current.cities.findIndex((c) => getCityDedupKey(c) === key);
  if (cityIdx >= 0) {
    const prev = current.cities[cityIdx];
    current.cities[cityIdx] = {
      ...prev,
      ...cityEntry,
      visit_count: (prev.visit_count || 1) + 1,
      photos: [...(prev.photos || []), ...cityEntry.photos],
      spots: [...(prev.spots || []), ...cityEntry.spots]
    };
  } else {
    current.cities.push(cityEntry);
  }

  saveStorage(current);

  if (GAS_API_URL) {
    try {
      const visitId = `v_${Date.now()}`;
      const sheetPhotos = state.photos
        .filter((p) => p.url)
        .map((p, i) => ({
          photo_id: `p_${Date.now()}_${i}`,
          spot_id: p.spot_id || '',
          url: p.url,
          caption: p.caption || '',
          taken_at: visitStart || ''
        }));

      setStatus(`「${cityName}」をシートへ送信中（写真${sheetPhotos.length}枚）...`);

      const payload = JSON.stringify({
        country: {
          country_code: countryCode,
          country_name: countryName || countryCode,
          country_name_en: countryNameEn,
          region: countryEntry.region,
          memo: '',
          lat: '',
          lng: ''
        },
        city: {
          city_id: cityId,
          country_code: countryCode,
          city_name: cityName,
          city_name_en: cityNameEn || cityName,
          state: stateName,
          state_en: stateEn,
          lat,
          lng,
          place_type: placeType
        },
        visit: {
          visit_id: visitId,
          visit_start: visitStart,
          visit_end: visitEnd,
          companions: companionsText,
          highlights: '',
          summary: cityEntry.summary
        },
        spots: cityEntry.spots,
        photos: sheetPhotos
      });

      console.log('POST photos count:', sheetPhotos.length, sheetPhotos.map((p) => ({ spot_id: p.spot_id, len: p.url.length })));

      const useKeepalive = new Blob([payload]).size < 60000;
      const fetchPromise = fetch(GAS_API_URL, {
        method: 'POST',
        mode: 'no-cors',
        keepalive: useKeepalive,
        body: payload
      });

      await Promise.race([
        fetchPromise,
        new Promise((resolve) => window.setTimeout(resolve, 6000))
      ]);
    } catch (err) {
      console.warn('GAS送信スキップ/失敗:', err);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
    }
  }

  setStatus(`「${cityName}」を保存したよ。地球儀に戻るね...`);
  window.setTimeout(() => {
    window.location.href = '../index.html';
  }, 450);
});

initDateSelects();
initCompanionsUI();
initSpotSearchUI();
initQueryPrefill();