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
import {
  GAS_API_URL,
  FORCE_REFRESH_KEY,
  FORCE_REFRESH_CITY_KEY,
  clearTravelDataMemoryCache,
  getCityDedupKey as getTravelCityDedupKey
} from './travel-data.js';

const SPOT_TYPE_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  cafe: 'カフェ',
  goods: '雑貨'
};

const PHOTO_CHUNK_SIZE = 15;
const CITY_PHOTO_LIMIT = 30;
const SPOT_PHOTO_LIMIT = 10;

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

function showPhotoLimitModal(message) {
  if (typeof document === 'undefined') return;

  let backdrop = document.getElementById('photo-limit-modal');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'photo-limit-modal';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.style.position = 'fixed';
    backdrop.style.inset = '0';
    backdrop.style.zIndex = '10000';
    backdrop.style.display = 'flex';
    backdrop.style.alignItems = 'center';
    backdrop.style.justifyContent = 'center';
    backdrop.style.padding = '20px';
    backdrop.style.background = 'rgba(2, 6, 23, 0.72)';
    backdrop.style.backdropFilter = 'blur(4px)';

    const dialog = document.createElement('div');
    dialog.style.width = '100%';
    dialog.style.maxWidth = '380px';
    dialog.style.padding = '22px';
    dialog.style.borderRadius = '16px';
    dialog.style.background = '#0f172a';
    dialog.style.border = '1px solid rgba(148, 163, 184, 0.28)';
    dialog.style.boxShadow = '0 20px 50px rgba(0, 0, 0, 0.45)';
    dialog.style.color = '#f8fafc';
    dialog.style.display = 'flex';
    dialog.style.flexDirection = 'column';
    dialog.style.gap = '14px';

    const title = document.createElement('div');
    title.id = 'photo-limit-modal-title';
    title.style.fontSize = '16px';
    title.style.fontWeight = '700';
    title.style.color = '#fda4af';
    title.style.display = 'flex';
    title.style.alignItems = 'center';
    title.style.gap = '8px';
    title.innerHTML =
      '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>' +
      '<span>追加できる枚数を超えています</span>';

    const desc = document.createElement('p');
    desc.id = 'photo-limit-modal-desc';
    desc.style.margin = '0';
    desc.style.fontSize = '14px';
    desc.style.lineHeight = '1.6';
    desc.style.color = '#e2e8f0';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn-primary';
    okBtn.textContent = 'OK';
    okBtn.style.alignSelf = 'flex-end';
    okBtn.style.minWidth = '88px';
    okBtn.onclick = () => {
      backdrop.style.display = 'none';
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.style.display = 'none';
    });

    dialog.appendChild(title);
    dialog.appendChild(desc);
    dialog.appendChild(okBtn);
    backdrop.appendChild(dialog);
    (document.body || document.documentElement).appendChild(backdrop);
  }

  const titleEl = document.getElementById('photo-limit-modal-title');
  const descEl = document.getElementById('photo-limit-modal-desc');
  if (titleEl) titleEl.textContent = '！追加できる枚数を超えています';
  if (descEl) descEl.textContent = message;
  backdrop.style.display = 'flex';
}

function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  const kind = (city.place_type || 'city').trim().toLowerCase();
  const statePart = String(city.state_en || city.state || '').trim().toLowerCase();
  return `${city.country_code || ''}__${kind}__${name}__${statePart}` || getTravelCityDedupKey(city);
}

const PENDING_SYNC_KEY = 'voyage_pending_sync';

function markSheetRefresh(cityId) {
  clearTravelDataMemoryCache();
  try {
    sessionStorage.removeItem('voyage_auto_reloaded_once');
    sessionStorage.setItem(FORCE_REFRESH_KEY, '1');
    if (cityId) {
      sessionStorage.setItem(FORCE_REFRESH_CITY_KEY, cityId);
      sessionStorage.setItem(
        PENDING_SYNC_KEY,
        JSON.stringify({ cityId, savedAt: Date.now() })
      );
    }
  } catch (_) {}
}

function getSpotTypeLabel(spot) {
  return spot.type_label || SPOT_TYPE_LABELS[spot.type] || spot.type;
}

function countPhotosForScope(spotId = '') {
  const normalizedScope = String(spotId || '');
  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  const isEdit = Boolean(editCtx && editCtx.mode === 'edit');
  const deletedUrls = editCtx?.deletedPhotoUrls || null;

  const stateCount = state.photos.filter((p) => String(p?.spot_id || '') === normalizedScope).length;

  if (!isEdit) {
    return stateCount;
  }

  if (normalizedScope) {
    const spotObj = (editCtx.spots || []).find((s) => String(s?.spot_id || '') === normalizedScope);
    const existingSpotPhotos = (spotObj?.photos || []).filter(
      (p) => p?.url && !deletedUrls?.has(p.url)
    );
    const stateIds = new Set(
      state.photos
        .filter((p) => String(p?.spot_id || '') === normalizedScope)
        .map((p) => p?.photo_id)
        .filter(Boolean)
    );
    const extraExisting = existingSpotPhotos.filter((p) => !p?.photo_id || !stateIds.has(p.photo_id));
    return extraExisting.length + stateCount;
  }

  const existingCityPhotos = (editCtx.photos || []).filter(
    (p) => p?.url && !deletedUrls?.has(p.url)
  );
  const stateIds = new Set(
    state.photos
      .filter((p) => !p?.spot_id)
      .map((p) => p?.photo_id)
      .filter(Boolean)
  );
  const extraExisting = existingCityPhotos.filter((p) => !p?.photo_id || !stateIds.has(p.photo_id));
  return extraExisting.length + stateCount;
}

async function appendFilesWithLimit(files, spotId = '') {
  const fileList = Array.from(files || []);
  if (!fileList.length) return;

  const isSpot = Boolean(spotId);
  const limit = isSpot ? SPOT_PHOTO_LIMIT : CITY_PHOTO_LIMIT;
  const currentCount = countPhotosForScope(spotId);
  const remaining = Math.max(0, limit - currentCount);

  if (currentCount + fileList.length > limit) {
    const msg = isSpot
      ? `！追加できる枚数は${limit}枚までです（現在${currentCount}枚・あと${remaining}枚まで追加できます）`
      : `！追加できる枚数は${limit}枚までです（現在${currentCount}枚・あと${remaining}枚まで追加できます）`;
    setStatus(msg, true);
    showPhotoLimitModal(msg);
    return;
  }

  await appendFilesToState(fileList, spotId, {
    state,
    setStatus,
    onRender: renderMediaAll
  });
}

function renderMediaAll() {
  renderSpotsUI({
    state,
    getSpotTypeLabel,
    onFilesSelected: (files, spotId) => {
      const current = countPhotosForScope(spotId);
      if (current >= SPOT_PHOTO_LIMIT) {
        const msg = `！追加できる枚数は${SPOT_PHOTO_LIMIT}枚までです`;
        setStatus(msg, true);
        showPhotoLimitModal(msg);
        return;
      }
      void appendFilesWithLimit(files, spotId);
    },
    onRender: renderMediaAll
  });
  renderPhotoPreviewsUI({ state, onRender: renderMediaAll });
}

function normalizePhotos(list, fallbackSpotId = '', deletedUrls = null) {
  if (!Array.isArray(list)) return [];
  return list
    .map((p, i) => {
      if (!p) return null;
      if (typeof p === 'string') {
        if (deletedUrls?.has(p)) return null;
        return { photo_id: `p_${Date.now()}_${i}`, spot_id: fallbackSpotId, url: p, caption: '' };
      }
      if (!p.url || deletedUrls?.has(p.url)) return null;
      return {
        photo_id: p.photo_id || p.id || `p_${Date.now()}_${i}`,
        spot_id: p.spot_id || fallbackSpotId,
        url: p.url,
        caption: p.caption || '',
        taken_at: p.taken_at || ''
      };
    })
    .filter(Boolean);
}

function mergePhotoLists(primaryList = [], secondaryList = [], fallbackSpotId = '', deletedUrls = null) {
  const normalizedPrimary = normalizePhotos(primaryList, fallbackSpotId, deletedUrls);
  const normalizedSecondary = normalizePhotos(secondaryList, fallbackSpotId, deletedUrls);
  const map = new Map();

  [...normalizedPrimary, ...normalizedSecondary].forEach((p, i) => {
    const key = p.photo_id ? `id:${p.photo_id}` : `idx_${i}_${p.spot_id || ''}`;
    if (!map.has(key)) {
      map.set(key, p);
    }
  });

  return Array.from(map.values());
}

function dedupeSpotsList(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((s) => {
    if (!s) return false;
    const key = s.spot_id
      ? `id:${String(s.spot_id).trim()}`
      : `name:${String(s.type || '').trim()}__${String(s.name || '').trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mergeSpotsWithEditContext(stateSpots, editSpots, deletedUrls = null) {
  const base = Array.isArray(editSpots) ? editSpots : [];
  const sourceList = Array.isArray(stateSpots) && stateSpots.length ? stateSpots : base;

  const merged = sourceList.map((s, idx) => {
    const matched = base.find(
      (orig) =>
        (orig.spot_id && s.spot_id && orig.spot_id === s.spot_id) ||
        (orig.name && s.name && orig.name === s.name && orig.type === s.type)
    );
    const photos = mergePhotoLists(s.photos, matched?.photos, s.spot_id || '', deletedUrls);
    return {
      ...matched,
      ...s,
      spot_id: s.spot_id || matched?.spot_id || `spot_${Date.now()}_${idx}`,
      memo: s.memo ?? matched?.memo ?? '',
      photos
    };
  });

  return dedupeSpotsList(merged);
}

function chunkArray(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

async function postToGas(payloadObj, timeoutMs = 45000) {
  const payload = JSON.stringify(payloadObj);
  const payloadBytes = new Blob([payload]).size;
  const useKeepalive = payloadBytes < 60000;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    await fetch(GAS_API_URL, {
      method: 'POST',
      mode: 'no-cors',
      keepalive: useKeepalive,
      signal: controller.signal,
      body: payload
    });
  } finally {
    window.clearTimeout(timer);
  }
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

const regionDisplayJa =
  typeof Intl?.DisplayNames === 'function' ? new Intl.DisplayNames(['ja'], { type: 'region' }) : null;
const regionDisplayEn =
  typeof Intl?.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

function sanitizeGeocodeItem(item) {
  if (!item || typeof item !== 'object') return item;
  const next = { ...item };
  const stripEnclave = (str) =>
    String(str || '')
      .replace(/\s*[（(]?\s*飛び地\s*[）)]?/g, '')
      .replace(/\s*\benclave\b/gi, '')
      .trim();

  if (next.name) {
    next.name = stripEnclave(next.name) || next.name;
  }
  if (next.display_name) {
    next.display_name = stripEnclave(next.display_name);
  }
  if (next.address && typeof next.address === 'object') {
    next.address = { ...next.address };
    Object.keys(next.address).forEach((k) => {
      if (typeof next.address[k] === 'string') {
        next.address[k] = stripEnclave(next.address[k]);
      }
    });
  }
  return next;
}

function fixAppliedFormFields(targetForm, item) {
  if (!targetForm) return;
  const ccRaw =
    targetForm.querySelector('[name="country_code"]')?.value ||
    item?.address?.country_code ||
    item?.country_code ||
    '';
  const cc = String(ccRaw).trim().toUpperCase();

  const countryNameInput = targetForm.querySelector('[name="country_name"]');
  const countryNameEnInput = targetForm.querySelector('[name="country_name_en"]');
  const cityNameInput = targetForm.querySelector('[name="city_name"]');
  const cityNameEnInput = targetForm.querySelector('[name="city_name_en"]');

  const isInvalidCountry = (val) => {
    const s = String(val || '').trim();
    if (!s) return true;
    return /(?:線|道路|国道|県道|府道|市道|通り|バイパス|高速)$/.test(s);
  };

  if (countryNameInput && isInvalidCountry(countryNameInput.value) && cc) {
    countryNameInput.value = regionDisplayJa?.of(cc) || cc;
  }
  if (countryNameEnInput && isInvalidCountry(countryNameEnInput.value) && cc) {
    countryNameEnInput.value = regionDisplayEn?.of(cc) || cc;
  }
  if (cityNameInput) {
    cityNameInput.value = cityNameInput.value.replace(/\s*[（(]?\s*飛び地\s*[）)]?/g, '').trim();
  }
  if (cityNameEnInput) {
    cityNameEnInput.value = cityNameEnInput.value.replace(/\s*\benclave\b/gi, '').trim();
  }
}

function renderGeocodeCandidates(items) {
  const wrap = document.getElementById('geocode-candidates');
  if (!wrap) return;
  wrap.innerHTML = '';

  const filteredItems = (Array.isArray(items) ? items : []).filter((item) => {
    const raw = `${item?.name || ''} ${item?.display_name || ''}`;
    return !/飛び地|\benclave\b/i.test(raw);
  });
  const displayItems = filteredItems.length ? filteredItems : Array.isArray(items) ? items : [];

  if (!displayItems.length) {
    wrap.innerHTML = '<span class="hint">候補が見つかりませんでした。英語名や国名を足すか手入力してください。</span>';
    return;
  }

  const badgeText = { island: '島', spot: '名所', city: '都市' };

  displayItems.forEach((item) => {
    const safeItem = sanitizeGeocodeItem(item);
    const kind = classifyPlaceType(safeItem);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost';
    const shortLabel = (safeItem.display_name || '').split(',').slice(0, 3).join(', ');
    btn.textContent = `[${badgeText[kind]}] ${shortLabel}`;
    btn.onclick = async () => {
      await applyCandidateToForm(form, safeItem);
      fixAppliedFormFields(form, safeItem);
      setStatus(`「${safeItem.name || shortLabel}」を反映したよ`);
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

document.getElementById('btn-add-spot')?.addEventListener('click', () => {
  if (window.__VOYAGE_EDIT_CONTEXT__?.mode === 'edit') return;
  const selectEl = document.getElementById('spot_type');
  const type = selectEl?.value || 'landmark';
  const typeLabel = selectEl?.selectedOptions?.[0]?.textContent?.trim() || type;
  const spotInput = document.getElementById('spot_name');
  const name = spotInput?.value.trim();
  if (!name) return;

  state.spots.push({
    spot_id: `spot_${Date.now()}_${state.spots.length}`,
    type,
    type_label: typeLabel,
    name,
    memo: '',
    photos: []
  });
  spotInput.value = '';
  document.getElementById('spot-candidates')?.replaceChildren();
  renderMediaAll();
});

document.getElementById('btn-add-photo')?.addEventListener('click', () => {
  const current = countPhotosForScope('');
  if (current >= CITY_PHOTO_LIMIT) {
    const msg = `！追加できる枚数は${CITY_PHOTO_LIMIT}枚までです`;
    setStatus(msg, true);
    showPhotoLimitModal(msg);
    return;
  }
  document.getElementById('photos')?.click();
});

document.getElementById('photos')?.addEventListener('change', async (e) => {
  if (window.__VOYAGE_EDIT_CONTEXT__?.mode === 'edit') return;
  await appendFilesWithLimit(Array.from(e.target.files || []), '');
  e.target.value = '';
});

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (form) form.dataset.handledByAppSubmit = '1';

  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  const isEdit = Boolean(editCtx && editCtx.mode === 'edit');
  const editScope = editCtx?.scope === 'visit' ? 'visit' : 'city';
  const deletedUrls = editCtx?.deletedPhotoUrls || null;

  const submitBtn = form.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn?.textContent || (isEdit ? '変更する' : '保存する');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = isEdit ? '変更中...' : '保存中...';
  }

  const fd = new FormData(form);
  const countryCode = (fd.get('country_code') || editCtx?.city?.country_code || 'PH').toUpperCase();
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

  const mergedSpots = (
    isEdit
      ? dedupeSpotsList(editCtx.spots || []).map((s, idx) => ({
          ...s,
          spot_id: s.spot_id || `spot_${Date.now()}_${idx}`,
          memo: s.memo ?? '',
          photos: mergePhotoLists(s.photos, [], s.spot_id || '', deletedUrls)
        }))
      : mergeSpotsWithEditContext(state.spots, [], deletedUrls)
  ).map((s) => ({
    ...s,
    photos: (s.photos || []).slice(0, SPOT_PHOTO_LIMIT)
  }));

  const mergedPhotos = (
    isEdit
      ? mergePhotoLists(editCtx.photos || [], state.photos || [], '', deletedUrls)
      : mergePhotoLists([], state.photos, '', deletedUrls)
  ).slice(0, CITY_PHOTO_LIMIT);

  const cityId =
    (isEdit && editCtx?.city?.city_id) ||
    `${countryCode}_${cityNameEn || cityName}`.toLowerCase().replace(/\s+/g, '_');

  const visitId =
    (isEdit && (editCtx?.visit?.visit_id || editCtx?.visit?.id)) ||
    `v_${Date.now()}`;

  const cityEntry = {
    city_id: cityId,
    country_code: countryCode,
    place_type: placeType,
    state: stateName,
    state_en: stateEn,
    city_name: cityName,
    city_name_en: cityNameEn || cityName,
    lat,
    lng
  };
  const key = getCityDedupKey(cityEntry);
  const summaryText = String(fd.get('summary') || '').trim();
  const regionText = fd.get('region') || REGION_BY_COUNTRY[countryCode] || 'WORLD';

  const spotPhotos = mergedSpots.flatMap((s) =>
    normalizePhotos(s.photos, s.spot_id || '', deletedUrls)
  );
  const sheetPhotos = [...mergedPhotos, ...spotPhotos]
    .filter((p) => p?.url && !deletedUrls?.has(p.url))
    .map((p, i) => ({
      photo_id: p.photo_id || `p_${Date.now()}_${i}`,
      spot_id: p.spot_id || '',
      url: p.url,
      caption: p.caption || '',
      taken_at: p.taken_at || visitStart || ''
    }));

  if (GAS_API_URL) {
    const chunks = chunkArray(sheetPhotos, PHOTO_CHUNK_SIZE);
    const firstChunk = chunks[0] || [];
    const baseAction = isEdit
      ? editScope === 'visit'
        ? 'updateVisit'
        : 'updateCity'
      : 'createRecord';

    let sentPhotos = 0;

    try {
      setStatus(
        isEdit
          ? `「${cityName}」の変更を保存しています（写真 ${firstChunk.length}/${sheetPhotos.length} 枚）`
          : `「${cityName}」を保存しています（写真 ${firstChunk.length}/${sheetPhotos.length} 枚）`
      );

      await postToGas({
        action: baseAction,
        is_edit: isEdit,
        edit_scope: isEdit ? editScope : 'create',
        visit_index: isEdit ? editCtx?.visitIndex ?? null : null,
        skip_delete: false,
        country: {
          country_code: countryCode,
          country_name: countryName || countryCode,
          country_name_en: countryNameEn,
          region: regionText,
          memo: '',
          lat: '',
          lng: ''
        },
        city: cityEntry,
        visit: {
          visit_id: visitId,
          visit_start: visitStart,
          visit_end: visitEnd,
          companions: companionsText,
          highlights: '',
          summary: summaryText
        },
        spots: mergedSpots,
        photos: firstChunk
      });

      sentPhotos = firstChunk.length;

      for (let i = 1; i < chunks.length; i += 1) {
        const chunk = chunks[i];
        const nextCount = Math.min(sentPhotos + chunk.length, sheetPhotos.length);
        setStatus(`写真をアルバムに反映しています（${nextCount}/${sheetPhotos.length} 枚）`);

        await postToGas({
          action: 'appendPhotos',
          is_edit: isEdit,
          edit_scope: isEdit ? editScope : 'create',
          skip_delete: true,
          city_id: cityId,
          visit_id: visitId,
          city: cityEntry,
          visit: { visit_id: visitId },
          spots: mergedSpots,
          photos: chunk
        });

        sentPhotos = nextCount;
      }

      markSheetRefresh(cityId);
    } catch (err) {
      console.warn('GAS送信スキップ/失敗:', err);
      markSheetRefresh(cityId);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
      setStatus(
        `写真の保存が途中で止まりました（${sentPhotos}/${sheetPhotos.length} 枚まで反映済み）。通信を確かめてもう一度お試しください。`,
        true
      );
      return;
    }
  }

  markSheetRefresh(cityId);

  setStatus(
    isEdit
      ? `「${cityName}」の変更が終わりました。詳細ページに戻ります…`
      : `「${cityName}」の保存が終わりました。地球儀に戻ります…`
  );
  window.setTimeout(() => {
    if (isEdit) {
      const nextParams = new URLSearchParams();
      nextParams.set('id', cityId);
      nextParams.set('key', key);
      if (editScope === 'visit' && editCtx?.visitIndex !== null && editCtx?.visitIndex !== undefined) {
        nextParams.set('visit_index', String(editCtx.visitIndex));
        nextParams.set('open_visit', '1');
      }
      window.location.href = `city.html?${nextParams.toString()}`;
    } else {
      window.location.href = '../index.html';
    }
  }, 1500);
});

function mountBackToTopButton(threshold = 100) {
  if (typeof document === 'undefined') return;

  let btn = document.getElementById('btn-back-to-top');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btn-back-to-top';
    btn.type = 'button';
    btn.className = 'back-to-top-btn';
    btn.setAttribute('aria-label', '上部に戻る');
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';

    btn.style.position = 'fixed';
    btn.style.right = '20px';
    btn.style.bottom = '20px';
    btn.style.zIndex = '9999';

    btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.querySelectorAll('.add-page-wrap, .detail-panel, main').forEach((el) => {
        el.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    (document.body || document.documentElement).appendChild(btn);
  }

  const sync = () => {
    const targets = [
      document.scrollingElement,
      document.documentElement,
      document.body,
      ...document.querySelectorAll('.add-page-wrap, .detail-panel, main')
    ].filter(Boolean);

    const maxY = targets.reduce(
      (max, el) => Math.max(max, el.scrollTop || 0),
      window.scrollY || 0
    );
    const show = maxY >= threshold;

    btn.classList.toggle('is-visible', show);
    btn.style.opacity = show ? '1' : '0';
    btn.style.visibility = show ? 'visible' : 'hidden';
    btn.style.pointerEvents = show ? 'auto' : 'none';
  };

  if (!btn.dataset.scrollBound) {
    btn.dataset.scrollBound = '1';
    window.addEventListener('scroll', sync, { passive: true });
    document.addEventListener('scroll', sync, { passive: true, capture: true });
  }
  sync();
}

initDateSelects();
initCompanionsUI();
initQueryPrefill(form, geocodeInput);
mountBackToTopButton(100);