import {
  REGION_BY_COUNTRY,
  classifyPlaceType,
  resolvePlaceType,
  searchPlaces,
  applyCandidateToForm,
  initQueryPrefill
} from './add-geocode.js';
import {
  appendFilesToState,
  renderSpots as renderSpotsUI,
  renderPhotoPreviews as renderPhotoPreviewsUI
} from './add-media.js';

const STORAGE_KEY = 'voyage_log_custom_data_v1';
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbxRYNaaKvkHufSS9aSC2xMsTLgU7mEWBjZ5C-t47BLu_3m6DOl3GBY-uVyLQ18vE4WGyA/exec';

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

function renderMediaAll() {
  renderSpotsUI({
    state,
    getSpotTypeLabel,
    onFilesSelected: (files, spotId) => {
      void appendFilesToState(files, spotId, { state, setStatus, onRender: renderMediaAll });
    },
    onRender: renderMediaAll
  });
  renderPhotoPreviewsUI({ state, onRender: renderMediaAll });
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
      void applyCandidateToForm(form, item);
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
  renderMediaAll();
});

document.getElementById('photos')?.addEventListener('change', async (e) => {
  await appendFilesToState(Array.from(e.target.files || []), '', {
    state,
    setStatus,
    onRender: renderMediaAll
  });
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
  const placeType = resolvePlaceType(form, fd, cityName, cityNameEn);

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
initQueryPrefill(form, geocodeInput);