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
  document.getElementById('photos')?.click();
});

document.getElementById('photos')?.addEventListener('change', async (e) => {
  if (window.__VOYAGE_EDIT_CONTEXT__?.mode === 'edit') return;
  await appendFilesToState(Array.from(e.target.files || []), '', {
    state,
    setStatus,
    onRender: renderMediaAll
  });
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

  const mergedSpots = isEdit
    ? dedupeSpotsList(editCtx.spots || []).map((s, idx) => ({
        ...s,
        spot_id: s.spot_id || `spot_${Date.now()}_${idx}`,
        memo: s.memo ?? '',
        photos: mergePhotoLists(s.photos, [], s.spot_id || '', deletedUrls)
      }))
    : mergeSpotsWithEditContext(state.spots, [], deletedUrls);

  const mergedPhotos = isEdit
    ? mergePhotoLists(editCtx.photos || [], [], '', deletedUrls)
    : mergePhotoLists([], state.photos, '', deletedUrls);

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
    try {
      setStatus(
        isEdit
          ? `「${cityName}」の変更をシートへ送信中（写真${sheetPhotos.length}枚）...`
          : `「${cityName}」をシートへ送信中（写真${sheetPhotos.length}枚）...`
      );

      const payload = JSON.stringify({
        action: isEdit
          ? editScope === 'visit'
            ? 'updateVisit'
            : 'updateCity'
          : 'createRecord',
        is_edit: isEdit,
        edit_scope: isEdit ? editScope : 'create',
        visit_index: isEdit ? editCtx?.visitIndex ?? null : null,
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
        photos: sheetPhotos
      });

      const payloadBytes = new Blob([payload]).size;
      const useKeepalive = payloadBytes < 60000;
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

      markSheetRefresh(cityId);
    } catch (err) {
      console.warn('GAS送信スキップ/失敗:', err);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
      setStatus('送信に失敗したかも。もう一度試してね', true);
      return;
    }
  }

  markSheetRefresh(cityId);

  setStatus(
    isEdit
      ? `「${cityName}」を変更したよ。反映を待って詳細に戻るね...`
      : `「${cityName}」を保存したよ。地球儀に戻るね...`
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