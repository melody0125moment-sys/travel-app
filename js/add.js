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
  street_food: '屋台',
  cafe: 'カフェ',
  goods: 'ショッピング',
  hotel: '宿泊施設',
  other: 'その他'
};

const PHOTO_CHUNK_SIZE = 10;
const PHOTO_CHUNK_SIZE_MOBILE = 5;
const getPhotoChunkSize = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768)
    ? PHOTO_CHUNK_SIZE_MOBILE
    : PHOTO_CHUNK_SIZE;
const PHOTO_CHUNK_MAX_BYTES = 8 * 1024 * 1024;
const TOTAL_PHOTO_LIMIT = 200;
const REQUEST_ID_STORAGE_KEY = 'voyage_submit_request_guard_v2';
const REQUEST_ID_TTL_MS = 30 * 60 * 1000;
const MAX_RETRY_PER_REQUEST = 3;
const EDIT_SEED_KEY = 'voyage_edit_seed_v1';

const state = {
  spots: [],
  photos: [],
  companions: []
};

let isSubmitting = false;
let activeSubmitRequestId = '';
let activeSubmitVisitId = '';

const form = document.getElementById('record-form');
const statusMsg = document.getElementById('status-msg');
const geocodeInput = document.getElementById('geocode_query');
if (geocodeInput && !geocodeInput.placeholder) {
  geocodeInput.placeholder = '日本語または英語で検索してください';
}

function createRequestId(prefix = 'req') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function readGuardStore() {
  try {
    const raw = sessionStorage.getItem(REQUEST_ID_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeGuardStore(store) {
  try {
    sessionStorage.setItem(REQUEST_ID_STORAGE_KEY, JSON.stringify(store));
  } catch (_) {}
}

function getOrCreateSubmissionState(fingerprint, isEdit, editCtx) {
  const now = Date.now();
  const store = readGuardStore();

  Object.keys(store).forEach((k) => {
    if (!store[k]?.updatedAt || now - store[k].updatedAt > REQUEST_ID_TTL_MS) {
      delete store[k];
    }
  });

  const existing = store[fingerprint];
  const fallbackVisitId =
    (isEdit && (editCtx?.visit?.visit_id || editCtx?.visit?.id)) ||
    activeSubmitVisitId ||
    existing?.visitId ||
    `v_${now}`;

  const requestId =
    activeSubmitRequestId ||
    existing?.requestId ||
    createRequestId(isEdit ? 'edit' : 'create');

  const baseSent = Boolean(existing?.baseSent);
  const completedChunks = Array.isArray(existing?.completedChunks)
    ? Array.from(new Set(existing.completedChunks.map((n) => Number(n)).filter(Number.isFinite)))
    : [];

  activeSubmitRequestId = requestId;
  activeSubmitVisitId = fallbackVisitId;

  store[fingerprint] = {
    requestId,
    visitId: fallbackVisitId,
    baseSent,
    completedChunks,
    updatedAt: now
  };
  writeGuardStore(store);

  return { requestId, visitId: fallbackVisitId, baseSent, completedChunks };
}

function updateSubmissionProgress(fingerprint, patch) {
  if (!fingerprint) return;
  const store = readGuardStore();
  const current = store[fingerprint] || {};
  store[fingerprint] = {
    ...current,
    ...patch,
    updatedAt: Date.now()
  };
  writeGuardStore(store);
}

function clearSubmissionGuard(fingerprint) {
  activeSubmitRequestId = '';
  activeSubmitVisitId = '';
  const store = readGuardStore();
  if (fingerprint && store[fingerprint]) {
    delete store[fingerprint];
    writeGuardStore(store);
  }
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
  if (titleEl) {
    titleEl.innerHTML =
      '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>' +
      '<span>追加できる枚数を超えています</span>';
  }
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

function markSheetRefresh(cityId, cityKey = '') {
  clearTravelDataMemoryCache();
  try {
    sessionStorage.removeItem('voyage_auto_reloaded_once');
    sessionStorage.removeItem(EDIT_SEED_KEY);
    sessionStorage.setItem(FORCE_REFRESH_KEY, '1');
    if (cityId) {
      sessionStorage.setItem(FORCE_REFRESH_CITY_KEY, cityId);
      sessionStorage.setItem(
        PENDING_SYNC_KEY,
        JSON.stringify({ cityId, cityKey, savedAt: Date.now() })
      );
    }
  } catch (_) {}
}

function getSpotTypeLabel(spot) {
  return spot.type_label || SPOT_TYPE_LABELS[spot.type] || spot.type;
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
  const merged = [];
  const byPhotoId = new Map();
  const byUrl = new Map();

  // 訪問全体の写真リストとスポットごとの写真リストには同じ写真が
  // 両方に入ることがあるため、photo_id と url のどちらかが一致したら
  // 同じ写真として1件にまとめる（スポット紐づけ等の情報は補完する）。
  [...normalizedPrimary, ...normalizedSecondary].forEach((p) => {
    const existing =
      (p.photo_id && byPhotoId.get(p.photo_id)) || (p.url && byUrl.get(p.url)) || null;
    if (existing) {
      if (!existing.spot_id && p.spot_id) existing.spot_id = p.spot_id;
      if (!existing.caption && p.caption) existing.caption = p.caption;
      if (!existing.taken_at && p.taken_at) existing.taken_at = p.taken_at;
      return;
    }
    const photo = { ...p };
    merged.push(photo);
    if (photo.photo_id) byPhotoId.set(photo.photo_id, photo);
    if (photo.url) byUrl.set(photo.url, photo);
  });

  return merged;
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

function countTotalPhotos(extraFilesCount = 0) {
  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  const isEdit = Boolean(editCtx && editCtx.mode === 'edit');
  const deletedUrls = editCtx?.deletedPhotoUrls || null;

  const stateSpots = dedupeSpotsList(state.spots || []);
  const stateSpotPhotos = stateSpots.flatMap((s) =>
    normalizePhotos(s.photos || [], s.spot_id || '', deletedUrls)
  );

  if (!isEdit) {
    return (
      mergePhotoLists(state.photos || [], stateSpotPhotos, '', deletedUrls).length +
      extraFilesCount
    );
  }

  const editSpots = dedupeSpotsList(editCtx.spots || []);
  const editSpotPhotos = editSpots.flatMap((s) =>
    normalizePhotos(s.photos || [], s.spot_id || '', deletedUrls)
  );

  // 訪問全体・スポットごと・編集中リストに同じ写真が重なって入るため、
  // photo_id / url で重複を除いてから数える。
  const allPhotos = mergePhotoLists(
    [...(editCtx.photos || []), ...editSpotPhotos],
    [...(state.photos || []), ...stateSpotPhotos],
    '',
    deletedUrls
  );

  return allPhotos.length + extraFilesCount;
}

async function appendFilesWithLimit(files, spotId = '') {
  const fileList = Array.from(files || []);
  if (!fileList.length) return;

  const currentTotal = countTotalPhotos(0);
  const remaining = Math.max(0, TOTAL_PHOTO_LIMIT - currentTotal);

  if (currentTotal + fileList.length > TOTAL_PHOTO_LIMIT) {
    const msg = `登録できる写真は全体で${TOTAL_PHOTO_LIMIT}枚までです。（現在${currentTotal}枚・あと${remaining}枚まで追加できます）`;
    setStatus(`！${msg}`, true);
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
      const currentTotal = countTotalPhotos(0);
      if (currentTotal >= TOTAL_PHOTO_LIMIT) {
        const msg = `登録できる写真は全体で${TOTAL_PHOTO_LIMIT}枚までです`;
        setStatus(`！${msg}`, true);
        showPhotoLimitModal(msg);
        return;
      }
      void appendFilesWithLimit(files, spotId);
    },
    onRender: renderMediaAll
  });
  renderPhotoPreviewsUI({ state, onRender: renderMediaAll });
  schedulePreupload();
}

function estimatePhotoBytes(photo) {
  const url = String(photo?.url || '');
  if (!url) return 0;
  if (url.startsWith('data:')) {
    const commaIdx = url.indexOf(',');
    const b64 = commaIdx >= 0 ? url.slice(commaIdx + 1) : url;
    return Math.ceil((b64.length * 3) / 4);
  }
  return new Blob([url]).size;
}

function chunkPhotosAdaptive(list, maxItems = PHOTO_CHUNK_SIZE, maxBytes = PHOTO_CHUNK_MAX_BYTES) {
  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const item of list) {
    const itemBytes = estimatePhotoBytes(item);
    const wouldExceedCount = current.length >= maxItems;
    const wouldExceedBytes = current.length > 0 && currentBytes + itemBytes > maxBytes;

    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }

    current.push(item);
    currentBytes += itemBytes;
  }

  if (current.length) chunks.push(current);
  return chunks;
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function postToGasOnce(payloadObj, timeoutMs = 45000) {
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

function waitForVisible(onPause = null) {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
    return Promise.resolve();
  }
  onPause?.();
  return new Promise((resolve) => {
    const onChange = () => {
      if (document.visibilityState !== 'hidden') {
        document.removeEventListener('visibilitychange', onChange);
        resolve();
      }
    };
    document.addEventListener('visibilitychange', onChange);
  });
}

async function postToGas(payloadObj, { timeoutMs = 45000, onRetry = null, onPause = null } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_RETRY_PER_REQUEST; attempt += 1) {
    // 画面が裏に回っている間は送らず、戻ってきたら再開する。
    // 送り直しになっても、GAS側の重複チェックで二重登録は防がれる
    await waitForVisible(onPause);
    try {
      await postToGasOnce(payloadObj, timeoutMs);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt >= MAX_RETRY_PER_REQUEST) break;
      const waitMs = 1000 * Math.pow(2, attempt - 1);
      if (attempt >= 2) {
        onRetry?.(attempt, waitMs);
      }
      await sleep(waitMs);
    }
  }
  throw lastErr;
}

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
}

function renderGeocodeCandidates(items) {
  const wrap = document.getElementById('geocode-candidates');
  if (!wrap) return;
  wrap.innerHTML = '';

  const list = Array.isArray(items) ? items : [];
  if (!list.length) {
    wrap.innerHTML = '<span class="hint">候補が見つかりませんでした。英語名や国名を足すか手入力してください。</span>';
    return;
  }

  const badgeText = { island: '島', spot: '名所', city: '都市', region: '都道府県・州' };

  list.forEach((item) => {
    const addrType = String(item.addresstype || item.type || '').toLowerCase();
    const kind = ['province', 'state', 'region', 'county'].includes(addrType)
      ? 'region'
      : classifyPlaceType(item);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost';
    const shortLabel = (item.display_name || '').split(',').slice(0, 3).join(', ');
    btn.textContent = `[${badgeText[kind]}] ${shortLabel}`;
    btn.onclick = async () => {
      await applyCandidateToForm(form, item);
      fixAppliedFormFields(form, item);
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
  const typeLabel = selectEl?.selectedOptions?.[0]?.textContent?.trim() || SPOT_TYPE_LABELS[type] || type;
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
  const currentTotal = countTotalPhotos(0);
  if (currentTotal >= TOTAL_PHOTO_LIMIT) {
    const msg = `登録できる写真は全体で${TOTAL_PHOTO_LIMIT}枚までです`;
    setStatus(`！${msg}`, true);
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

// ---- 先行アップロード ----
// 写真を選んだ時点から裏で少しずつ送り、保存ボタンでは残りだけ送る。
// 途中で写真を消したら送り済み分も消し、保存せずに離れたら仮の記録ごと消す。
const DRAFT_REGISTRY_KEY = 'voyage_draft_registry_v1';
const preupload = {
  uploadedIds: new Set(),
  running: false,
  chunkSeq: 0,
  sessionId: createRequestId('pre'),
  draftVisitId: '',
  draftCityId: '',
  draftCreated: false,
  submittedOk: false
};

function readDraftRegistry() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DRAFT_REGISTRY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeDraftRegistry(list) {
  try {
    localStorage.setItem(DRAFT_REGISTRY_KEY, JSON.stringify(list));
  } catch (_) {}
}

function sendGasBeacon(payloadObj) {
  if (!GAS_API_URL) return;
  try {
    const blob = new Blob([JSON.stringify(payloadObj)], { type: 'text/plain' });
    if (navigator.sendBeacon?.(GAS_API_URL, blob)) return;
  } catch (_) {}
  try {
    void fetch(GAS_API_URL, {
      method: 'POST',
      mode: 'no-cors',
      keepalive: true,
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(payloadObj)
    });
  } catch (_) {}
}

// 前回保存せずに残った仮の記録を掃除する
function cleanupStaleDrafts() {
  const list = readDraftRegistry();
  if (!list.length) return;
  writeDraftRegistry([]);
  list.forEach((d) => {
    if (d?.visit_id) {
      sendGasBeacon({
        action: 'deleteVisit',
        request_id: createRequestId('cleanup'),
        visit_id: d.visit_id,
        city_id: d.city_id || '',
        skip_drive_trash: false
      });
    }
  });
}

function collectCurrentPhotos() {
  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  const isEdit = Boolean(editCtx && editCtx.mode === 'edit');
  const deletedUrls = editCtx?.deletedPhotoUrls || null;
  const spots = isEdit ? dedupeSpotsList(editCtx.spots || []) : state.spots || [];
  const spotPhotos = spots.flatMap((s) => normalizePhotos(s.photos, s.spot_id || '', deletedUrls));
  const basePhotos = isEdit ? editCtx.photos || [] : state.photos || [];
  return mergePhotoLists(basePhotos, spotPhotos, '', deletedUrls).filter((p) => p?.url);
}

function getPreuploadTarget() {
  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  if (editCtx && editCtx.mode === 'edit') {
    const cityId = editCtx.city?.city_id || '';
    const visitId = editCtx.visit?.visit_id || editCtx.visit?.id || '';
    if (!cityId || !visitId) return null;
    return { isEdit: true, cityId, visitId, spots: dedupeSpotsList(editCtx.spots || []) };
  }
  if (!form) return null;
  const fd = new FormData(form);
  const cityName = String(fd.get('city_name') || '').trim();
  const cityNameEn = String(fd.get('city_name_en') || '').trim();
  if (!cityName && !cityNameEn) return null;
  const countryCode = String(fd.get('country_code') || 'PH').toUpperCase();
  const cityId = `${countryCode}_${cityNameEn || cityName}`.toLowerCase().replace(/\s+/g, '_');
  if (!preupload.draftVisitId) preupload.draftVisitId = `v_${Date.now()}`;
  return {
    isEdit: false,
    cityId,
    visitId: preupload.draftVisitId,
    spots: state.spots || [],
    fd,
    countryCode,
    cityName,
    cityNameEn
  };
}

async function ensureDraftRecord(target) {
  if (target.isEdit || preupload.draftCreated) return;
  const fd = target.fd;
  const cityEntry = {
    city_id: target.cityId,
    country_code: target.countryCode,
    place_type: resolvePlaceType(form, fd, target.cityName, target.cityNameEn),
    state: String(fd.get('state') || form.dataset.state || '').trim(),
    state_en: String(fd.get('state_en') || form.dataset.stateEn || '').trim(),
    city_name: target.cityName,
    city_name_en: target.cityNameEn || target.cityName,
    lat: Number(fd.get('lat')),
    lng: Number(fd.get('lng'))
  };
  await postToGas(
    {
      action: 'createRecord',
      request_id: `${preupload.sessionId}_draft`,
      is_edit: false,
      edit_scope: 'create',
      skip_delete: true,
      country: {
        country_code: target.countryCode,
        country_name: String(fd.get('country_name') || '').trim() || target.countryCode,
        country_name_en: String(fd.get('country_name_en') || '').trim(),
        region: fd.get('region') || REGION_BY_COUNTRY[target.countryCode] || 'WORLD',
        memo: '',
        lat: '',
        lng: ''
      },
      city: cityEntry,
      visit: {
        visit_id: target.visitId,
        visit_start: String(fd.get('visit_start') || ''),
        visit_end: String(fd.get('visit_end') || ''),
        companions: '',
        highlights: '',
        summary: ''
      },
      spots: target.spots,
      photos: []
    },
    { timeoutMs: 30000 }
  );
  preupload.draftCreated = true;
  preupload.draftCityId = target.cityId;
  const registry = readDraftRegistry().filter((d) => d.visit_id !== target.visitId);
  registry.push({ visit_id: target.visitId, city_id: target.cityId, ts: Date.now() });
  writeDraftRegistry(registry);
}

async function deletePreuploadedPhotos(photoIds) {
  if (!photoIds.length) return;
  await postToGas(
    {
      action: 'deletePhotosByIds',
      request_id: createRequestId('delpre'),
      photo_ids: photoIds,
      skip_drive_trash: false
    },
    { timeoutMs: 30000 }
  );
}

async function runPreupload() {
  if (preupload.running || isSubmitting || !GAS_API_URL) return;
  preupload.running = true;
  try {
    for (;;) {
      if (isSubmitting) return;
      const target = getPreuploadTarget();
      if (!target) return;

      // 新規で都市が変わったら、古い仮の記録を消して送り直す
      if (!target.isEdit && preupload.draftCreated && preupload.draftCityId !== target.cityId) {
        const oldVisitId = preupload.draftVisitId;
        const oldCityId = preupload.draftCityId;
        preupload.draftCreated = false;
        preupload.draftCityId = '';
        preupload.draftVisitId = `v_${Date.now()}`;
        preupload.uploadedIds.clear();
        writeDraftRegistry(readDraftRegistry().filter((d) => d.visit_id !== oldVisitId));
        sendGasBeacon({
          action: 'deleteVisit',
          request_id: createRequestId('cleanup'),
          visit_id: oldVisitId,
          city_id: oldCityId,
          skip_drive_trash: false
        });
        continue;
      }

      const current = collectCurrentPhotos();
      const currentIds = new Set(current.map((p) => p.photo_id));
      // 途中で消された写真は、送り済み分も消す
      const removedUploaded = [...preupload.uploadedIds].filter((id) => !currentIds.has(id));
      if (removedUploaded.length) {
        removedUploaded.forEach((id) => preupload.uploadedIds.delete(id));
        await deletePreuploadedPhotos(removedUploaded);
        continue;
      }

      const pending = current.filter(
        (p) => String(p.url).startsWith('data:') && !preupload.uploadedIds.has(p.photo_id)
      );
      if (!pending.length) return;

      await ensureDraftRecord(target);
      const chunks = chunkPhotosAdaptive(pending, getPhotoChunkSize(), PHOTO_CHUNK_MAX_BYTES);
      const chunk = chunks[0];
      preupload.chunkSeq += 1;
      await postToGas(
        {
          action: 'appendPhotos',
          request_id: preupload.sessionId,
          chunk_index: preupload.chunkSeq,
          skip_delete: true,
          city_id: target.cityId,
          visit_id: target.visitId,
          spots: target.spots,
          photos: chunk.map((p) => ({
            photo_id: p.photo_id,
            spot_id: p.spot_id || '',
            url: p.url,
            caption: p.caption || '',
            taken_at: p.taken_at || ''
          }))
        },
        { timeoutMs: 45000 }
      );
      chunk.forEach((p) => preupload.uploadedIds.add(p.photo_id));
    }
  } catch (err) {
    // 先行送信の失敗は保存時に送り直すので、ここでは止めるだけ
    console.warn('先行アップロードを一時停止:', err);
  } finally {
    preupload.running = false;
  }
}

function schedulePreupload() {
  window.setTimeout(() => void runPreupload(), 300);
}

window.addEventListener('pagehide', () => {
  if (preupload.submittedOk) return;
  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  if (editCtx && editCtx.mode === 'edit') {
    // 編集を保存せずに離れたら、先行送信した写真を消す
    if (preupload.uploadedIds.size) {
      sendGasBeacon({
        action: 'deletePhotosByIds',
        request_id: createRequestId('delpre'),
        photo_ids: [...preupload.uploadedIds],
        skip_drive_trash: false
      });
    }
    return;
  }
  if (preupload.draftCreated && preupload.draftVisitId) {
    sendGasBeacon({
      action: 'deleteVisit',
      request_id: createRequestId('cleanup'),
      visit_id: preupload.draftVisitId,
      city_id: preupload.draftCityId,
      skip_drive_trash: false
    });
    writeDraftRegistry(readDraftRegistry().filter((d) => d.visit_id !== preupload.draftVisitId));
  }
});

window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  // 戻ってきた画面では仮の記録は消えているので、送り直しから始める
  preupload.uploadedIds.clear();
  preupload.draftCreated = false;
  preupload.draftCityId = '';
  preupload.draftVisitId = '';
  preupload.sessionId = createRequestId('pre');
  schedulePreupload();
});

cleanupStaleDrafts();
window.setInterval(schedulePreupload, 3000);
form?.addEventListener('input', schedulePreupload);

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (form) form.dataset.handledByAppSubmit = '1';

  if (isSubmitting) return;

  const editCtx = window.__VOYAGE_EDIT_CONTEXT__ || null;
  const isEdit = Boolean(editCtx && editCtx.mode === 'edit');
  const editScope = editCtx?.scope === 'visit' ? 'visit' : 'city';
  const deletedUrls = editCtx?.deletedPhotoUrls || null;

  const submitBtn = form.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn?.textContent || (isEdit ? '変更する' : '保存する');
  isSubmitting = true;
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

  const rawSpotsSource = isEdit ? dedupeSpotsList(editCtx.spots || []) : state.spots || [];

  const mergedSpots = isEdit
    ? rawSpotsSource.map((s, idx) => ({
        ...s,
        spot_id: s.spot_id || `spot_${Date.now()}_${idx}`,
        memo: s.memo ?? '',
        photos: mergePhotoLists(s.photos, [], s.spot_id || '', deletedUrls)
      }))
    : mergeSpotsWithEditContext(state.spots, [], deletedUrls);

  const mergedPhotos = isEdit
    ? mergePhotoLists(editCtx.photos || [], state.photos || [], '', deletedUrls)
    : mergePhotoLists([], state.photos, '', deletedUrls);

  const cityId =
    (isEdit && editCtx?.city?.city_id) ||
    `${countryCode}_${cityNameEn || cityName}`.toLowerCase().replace(/\s+/g, '_');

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
  // mergedPhotos にはスポット写真も含まれるため、単純に足すと
  // スポット写真が二重に送信されてしまう。重複を除いてから送る。
  const sheetPhotos = mergePhotoLists(mergedPhotos, spotPhotos, '', deletedUrls)
    .filter((p) => p?.url && !deletedUrls?.has(p.url))
    .map((p, i) => ({
      photo_id: p.photo_id || `p_${Date.now()}_${i}`,
      spot_id: p.spot_id || '',
      url: p.url,
      caption: p.caption || '',
      taken_at: p.taken_at || visitStart || ''
    }));

  const uploadPhotos = sheetPhotos.filter(
    (p) => String(p.url).startsWith('data:') && !preupload.uploadedIds.has(p.photo_id)
  );
  const totalPhotos = sheetPhotos.length;
  const uploadPhotoCount = uploadPhotos.length;

  if (totalPhotos > TOTAL_PHOTO_LIMIT) {
    const msg = `登録できる写真は全体で${TOTAL_PHOTO_LIMIT}枚までです。（現在${totalPhotos}枚）`;
    setStatus(`！${msg}`, true);
    showPhotoLimitModal(msg);
    isSubmitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
    return;
  }

  const deletedUrlsArray = Array.from(deletedUrls || []).filter(Boolean);

  const submissionFingerprint = JSON.stringify({
    mode: isEdit ? `edit:${editScope}:${cityId}:${editCtx?.visitIndex ?? ''}` : `create:${cityId}`,
    visitStart,
    visitEnd,
    companionsText,
    summaryText,
    deletedUrls: [...deletedUrlsArray].sort(),
    chunkSize: getPhotoChunkSize(),
    photoIds: uploadPhotos.map((p) => p.photo_id || p.url)
  });

  if (!isEdit && preupload.draftVisitId) activeSubmitVisitId = preupload.draftVisitId;
  const guard = getOrCreateSubmissionState(submissionFingerprint, isEdit, editCtx);
  const { requestId, visitId } = guard;
  let baseSent = guard.baseSent;
  const completedSet = new Set(guard.completedChunks);

  if (GAS_API_URL) {
    const chunks = chunkPhotosAdaptive(uploadPhotos, getPhotoChunkSize(), PHOTO_CHUNK_MAX_BYTES);
    const baseAction = isEdit
      ? editScope === 'visit'
        ? 'updateVisit'
        : 'updateCity'
      : 'createRecord';

    // 先行送信済みの分も含めた全体の枚数で表示する
    let sentPhotos =
      totalPhotos -
      uploadPhotoCount +
      chunks.reduce((sum, chunk, idx) => (completedSet.has(idx) ? sum + chunk.length : sum), 0);

    try {
      if (!baseSent) {
        setStatus(
          isEdit
            ? `「${cityName}」の変更情報を保存しています（写真 ${totalPhotos} 枚を準備中）。完了するまでこの画面を閉じないでください。`
            : `「${cityName}」の記録を保存しています（写真 ${totalPhotos} 枚を準備中）。完了するまでこの画面を閉じないでください。`
        );

        await postToGas(
          {
            action: baseAction,
            request_id: requestId,
            is_edit: isEdit,
            edit_scope: isEdit ? editScope : 'create',
            visit_index: isEdit ? editCtx?.visitIndex ?? null : null,
            skip_delete: false,
            skip_drive_trash: deletedUrlsArray.length === 0,
            deleted_photo_urls: deletedUrlsArray,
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
            photos: []
          },
          {
            timeoutMs: 30000,
            onRetry: () => {
              setStatus(
                '通信が不安定なため自動で再送信しています。完了するまでこの画面を閉じないでください。'
              );
            }
          }
        );

        baseSent = true;
        updateSubmissionProgress(submissionFingerprint, { baseSent: true });
      }

      for (let i = 0; i < chunks.length; i += 1) {
        if (completedSet.has(i)) continue;
        const chunk = chunks[i];
        const nextCount = Math.min(sentPhotos + chunk.length, totalPhotos);
        setStatus(
          `写真を送信しています（${nextCount}/${totalPhotos} 枚）。\n完了するまでこの画面を閉じないでください。`
        );

        await postToGas(
          {
            action: 'appendPhotos',
            request_id: requestId,
            chunk_index: i,
            is_edit: isEdit,
            edit_scope: isEdit ? editScope : 'create',
            skip_delete: true,
            city_id: cityId,
            visit_id: visitId,
            city: cityEntry,
            visit: { visit_id: visitId },
            spots: mergedSpots,
            photos: chunk
          },
          {
            timeoutMs: 45000,
            onRetry: () => {
              setStatus(
                `写真の通信に時間がかかっているため自動で再送信しています（${nextCount}/${totalPhotos} 枚予定）。この画面を閉じないでください。`
              );
            }
          }
        );

        completedSet.add(i);
        sentPhotos = nextCount;
        updateSubmissionProgress(submissionFingerprint, {
          baseSent: true,
          completedChunks: Array.from(completedSet)
        });
      }

      clearSubmissionGuard(submissionFingerprint);
      preupload.submittedOk = true;
      writeDraftRegistry(readDraftRegistry().filter((d) => d.visit_id !== visitId));
      markSheetRefresh(cityId, key);
    } catch (err) {
      console.warn('GAS送信スキップ/失敗:', err);
      markSheetRefresh(cityId, key);
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
      setStatus(
        `通信が途切れたため途中で中断されました（${sentPhotos}/${totalPhotos} 枚まで送信済み）。通信が回復したら、もう一度ボタンを押してください。`,
        true
      );
      return;
    }
  } else {
    clearSubmissionGuard(submissionFingerprint);
  }

  markSheetRefresh(cityId, key);

  setStatus(
    isEdit
      ? `「${cityName}」の変更が完了しました。詳細ページへ移動します…`
      : `「${cityName}」の保存が完了しました。地球儀へ移動します…`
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
  }, 500);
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