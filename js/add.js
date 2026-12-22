const STORAGE_KEY = 'voyage_log_custom_data_v1';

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

const PLACE_ALIASES = {
  カモテス: ['Camotes Islands', 'Camotes, Philippines'],
  セブ: ['Cebu, Philippines'],
  チェンマイ: ['Chiang Mai, Thailand'],
  チェンライ: ['Chiang Rai, Thailand'],
  バンコク: ['Bangkok, Thailand']
};

const state = {
  spots: [],
  photos: []
};

const form = document.getElementById('record-form');
const statusMsg = document.getElementById('status-msg');

function setStatus(text, isError = false) {
  if (!statusMsg) return;
  statusMsg.textContent = text;
  statusMsg.style.color = isError ? '#fda4af' : '#bae6fd';
}

function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  const kind = (city.place_type || 'city').trim().toLowerCase();
  return `${city.country_code || ''}__${kind}__${name}`;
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

function saveStorage(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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

// 島・都市・世界遺産対応のジオコーディング
function buildGeocodeQueries(rawQuery) {
  const q = rawQuery.trim();
  const queries = [q];
  if (PLACE_ALIASES[q]) queries.push(...PLACE_ALIASES[q]);
  if (!/island|islands|島/i.test(q)) queries.push(`${q} island`);
  return [...new Set(queries)];
}

function classifyPlaceType(item) {
  const cls = item.class || '';
  const type = item.type || '';
  if (type === 'island' || type === 'archipelago' || /島|island/i.test(item.display_name || '')) {
    return 'island';
  }
  if (cls === 'tourism' || type === 'attraction') return 'spot';
  return 'city';
}

async function fetchNominatim(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&namedetails=1&accept-language=ja,en&limit=6&q=${encodeURIComponent(query)}`;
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
        island: p.osm_value === 'island' ? p.name : '',
        city: p.city || ''
      }
    };
  });
}

async function searchPlaces(rawQuery) {
  const q = rawQuery.trim();
  const candidates = [q];
  if (PLACE_ALIASES[q]?.[0]) candidates.push(PLACE_ALIASES[q][0]);

  let lastError = null;
  for (const query of candidates) {
    try {
      const items = await fetchNominatim(query);
      if (items.length) return items;
    } catch (err) {
      lastError = err;
    }
  }

  try {
    const fallbackItems = await fetchPhoton(candidates[candidates.length - 1]);
    if (fallbackItems.length) return fallbackItems;
  } catch (err) {
    lastError = err;
  }

  if (lastError) throw lastError;
  return [];
}

function applyCandidateToForm(item) {
  const addr = item.address || {};
  const cc = (addr.country_code || '').toUpperCase();
  const placeType = classifyPlaceType(item);
  const primaryName =
    item.name ||
    addr.island ||
    addr.city ||
    addr.town ||
    addr.village ||
    (item.display_name || '').split(',')[0].trim();

  document.getElementById('country_code').value = cc || 'PH';
  const regionEl = document.getElementById('region');
  if (regionEl && REGION_BY_COUNTRY[cc]) regionEl.value = REGION_BY_COUNTRY[cc];

  document.getElementById('country_name').value = addr.country || '';
  document.getElementById('country_name_en').value = item.namedetails?.['name:en'] || addr.country || '';
  document.getElementById('city_name').value = primaryName;
  document.getElementById('city_name_en').value =
    item.namedetails?.['name:en'] || addr.island || addr.city || primaryName;
  document.getElementById('lat').value = Number(item.lat).toFixed(6);
  document.getElementById('lng').value = Number(item.lon).toFixed(6);

  form.dataset.placeType = placeType;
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
      applyCandidateToForm(item);
      setStatus(`「${item.name || shortLabel}」を反映しました（種別: ${badgeText[kind]}）`);
    };
    wrap.appendChild(btn);
  });
}

document.getElementById('btn-geocode')?.addEventListener('click', async () => {
  const q = document.getElementById('geocode_query')?.value.trim();
  if (!q) {
    setStatus('検索ワードを入力してください', true);
    return;
  }
  setStatus(`「${q}」を検索中...`);
  try {
    const items = await searchPlaces(q);
    renderGeocodeCandidates(items);
    setStatus(items.length ? `${items.length}件の候補を表示しました` : `「${q}」の候補は0件でした`);
  } catch (err) {
    console.error('geocode error:', err);
    setStatus(`検索エラー: ${err.name} / ${err.message}`, true);
  }
});

// スポット追加
function renderSpots() {
  const ul = document.getElementById('spot-list');
  if (!ul) return;
  ul.innerHTML = '';
  state.spots.forEach((s, idx) => {
    const li = document.createElement('li');
    li.className = 'tag-item';
    li.textContent = `[${s.type}] ${s.name} `;
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.onclick = () => {
      state.spots.splice(idx, 1);
      renderSpots();
    };
    li.appendChild(del);
    ul.appendChild(li);
  });
}

document.getElementById('btn-add-spot')?.addEventListener('click', () => {
  const type = document.getElementById('spot_type')?.value || 'landmark';
  const name = document.getElementById('spot_name')?.value.trim();
  if (!name) return;
  state.spots.push({ type, name, photos: [] });
  document.getElementById('spot_name').value = '';
  renderSpots();
});

// 画像リサイズ（長辺1600px・WebP 82%）
async function compressImage(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL('image/webp', 0.82);
  let gps = null;
  if (window.exifr?.gps) {
    try {
      gps = await window.exifr.gps(file);
    } catch (_) {}
  }
  return {
    url: dataUrl,
    caption: file.name.replace(/\.[^.]+$/, ''),
    gps
  };
}

function renderPhotoPreviews() {
  const wrap = document.getElementById('photo-preview-list');
  if (!wrap) return;
  wrap.innerHTML = '';
  state.photos.forEach((p, idx) => {
    const card = document.createElement('div');
    card.className = 'photo-preview-card';
    card.innerHTML = `<img src="${p.url}" alt="${p.caption}" /><span>${p.caption}</span>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '削除';
    btn.onclick = () => {
      state.photos.splice(idx, 1);
      renderPhotoPreviews();
    };
    card.appendChild(btn);
    wrap.appendChild(card);
  });
}

document.getElementById('photos')?.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  setStatus('画像を圧縮・GPS確認中...');
  for (const file of files) {
    const item = await compressImage(file);
    state.photos.push(item);
    if (item.gps?.latitude && item.gps?.longitude && !document.getElementById('lat').value) {
      document.getElementById('lat').value = item.gps.latitude.toFixed(6);
      document.getElementById('lng').value = item.gps.longitude.toFixed(6);
    }
  }
  renderPhotoPreviews();
  setStatus(`${state.photos.length}枚の写真を準備しました`);
});

// JSON一括インポート用UIをフォーム末尾に自動生成（HTML未変更でも使える）
function mountBulkJsonImport() {
  if (!form || document.getElementById('bulk-json-input')) return;
  const box = document.createElement('div');
  box.className = 'form-group full';
  box.style.marginTop = '20px';
  box.innerHTML = `
    <label for="bulk-json-input">一括インポート（data.json形式 / 都市配列JSON）</label>
    <textarea id="bulk-json-input" rows="4" placeholder='{"countries":[],"cities":[{"country_code":"PH","city_name":"カモテス諸島","place_type":"island","lat":10.68,"lng":124.38}]}'></textarea>
    <div style="margin-top:8px;">
      <button type="button" id="btn-bulk-import" class="btn-ghost">JSONをまとめて反映</button>
    </div>
  `;
  form.appendChild(box);

  document.getElementById('btn-bulk-import')?.addEventListener('click', () => {
    try {
      const raw = document.getElementById('bulk-json-input').value.trim();
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const incomingCities = Array.isArray(parsed) ? parsed : parsed.cities || [];
      const incomingCountries = Array.isArray(parsed) ? [] : parsed.countries || [];

      const current = loadStorage();
      const countryMap = new Map(current.countries.map((c) => [c.country_code, c]));
      incomingCountries.forEach((c) => {
        if (c.country_code) countryMap.set(c.country_code, { ...countryMap.get(c.country_code), ...c });
      });

      const cityMap = new Map(current.cities.map((c) => [getCityDedupKey(c), c]));
      incomingCities.forEach((c) => {
        const key = getCityDedupKey(c);
        const prev = cityMap.get(key);
        cityMap.set(key, prev ? { ...prev, ...c, photos: [...(prev.photos || []), ...(c.photos || [])] } : c);
      });

      saveStorage({
        countries: Array.from(countryMap.values()),
        cities: Array.from(cityMap.values())
      });
      setStatus(`${incomingCities.length}件の都市・島データをまとめて保存しました`);
    } catch (err) {
      setStatus(`JSONの形式エラー: ${err.message}`, true);
    }
  });
}

form?.addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const countryCode = (fd.get('country_code') || 'PH').toUpperCase();
  const countryName = String(fd.get('country_name') || '').trim();
  const countryNameEn = String(fd.get('country_name_en') || '').trim();
  const cityName = String(fd.get('city_name') || '').trim();
  const cityNameEn = String(fd.get('city_name_en') || '').trim();
  const lat = Number(fd.get('lat'));
  const lng = Number(fd.get('lng'));
  const visitStart = String(fd.get('visit_start') || '');
  const visitEnd = String(fd.get('visit_end') || '');
  const placeType = form.dataset.placeType || 'city';

  const current = loadStorage();

  const countryIdx = current.countries.findIndex((c) => c.country_code === countryCode);
  const countryMemo = String(fd.get('country_memo') || '').trim();
  const countryEntry = {
    country_code: countryCode,
    country_name: countryName || countryCode,
    country_name_en: countryNameEn,
    region: fd.get('region') || REGION_BY_COUNTRY[countryCode] || 'WORLD',
    memo: countryMemo || (countryIdx >= 0 ? current.countries[countryIdx].memo : ''),
    visits: [
      ...(countryIdx >= 0 && Array.isArray(current.countries[countryIdx].visits)
        ? current.countries[countryIdx].visits
        : []),
      ...(visitStart || visitEnd ? [{ start: visitStart, end: visitEnd }] : [])
    ]
  };
  if (countryIdx >= 0) current.countries[countryIdx] = { ...current.countries[countryIdx], ...countryEntry };
  else current.countries.push(countryEntry);

  const cityEntry = {
    city_id: `${countryCode}_${cityNameEn || cityName}`.toLowerCase().replace(/\s+/g, '_'),
    country_code: countryCode,
    place_type: placeType,
    city_name: cityName,
    city_name_en: cityNameEn || cityName,
    lat,
    lng,
    visit_count: 1,
    visit_dates: visitStart && visitEnd ? `${visitStart}〜${visitEnd}` : visitStart || visitEnd || '-',
    companions: String(fd.get('companions') || '').trim(),
    highlights: String(fd.get('highlights') || '').trim(),
    summary: String(fd.get('summary') || '').trim(),
    spots: state.spots.slice(),
    photos: state.photos.map(({ url, caption }) => ({ url, caption }))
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
  setStatus(`「${cityName}」を保存しました！地球儀へ戻ると反映されます。`);
});

initDateSelects();
mountBulkJsonImport();