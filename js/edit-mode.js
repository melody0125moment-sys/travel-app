import { loadTravelData, getCityDedupKey } from './travel-data.js';
import { readImageFile } from './add-media.js';

const SPOT_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  street_food: '屋台',
  cafe: 'カフェ',
  goods: 'ショッピング',
  hotel: '宿泊施設',
  other: 'その他'
};

const EDIT_SEED_KEY = 'voyage_edit_seed_v1';
const EDIT_SEED_TTL_MS = 10 * 60 * 1000;

function readEditSeed({ idParam, keyParam, visitIdParam, visitIndexParam, scope }) {
  try {
    const raw = sessionStorage.getItem(EDIT_SEED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.city || !parsed?.savedAt) return null;
    if (Date.now() - Number(parsed.savedAt) > EDIT_SEED_TTL_MS) {
      sessionStorage.removeItem(EDIT_SEED_KEY);
      return null;
    }

    const sameCity =
      (keyParam && parsed.cityKey === keyParam) ||
      (idParam && String(parsed.cityId) === idParam);
    if (!sameCity) return null;

    if (scope === 'visit') {
      const seedVisitId = String(parsed.visitId || parsed.visit?.visit_id || '').trim();
      const sameVisit =
        (visitIdParam && seedVisitId === visitIdParam) ||
        (visitIndexParam !== null && Number(parsed.visitIndex) === Number(visitIndexParam));
      if (!sameVisit) return null;
    }

    return {
      city: parsed.city,
      visit: parsed.visit || null
    };
  } catch (_) {
    return null;
  }
}

function extractPhotoUrl(photo) {
  if (!photo) return '';
  return typeof photo === 'string' ? photo : photo?.url || '';
}

function buildRetryUrls(url) {
  const base = String(url || '').trim();
  const urls = [base];
  const driveMatch =
    base.match(/lh3\.googleusercontent\.com\/d\/([^/?#]+)/i) ||
    base.match(/drive\.google\.com\/thumbnail\?.*[?&]id=([^&]+)/i) ||
    base.match(/drive\.google\.com\/(?:file\/d\/|open\?.*[?&]id=)([^/?#&]+)/i);
  if (driveMatch?.[1]) {
    const id = encodeURIComponent(driveMatch[1]);
    const candidates = [
      `https://drive.google.com/thumbnail?id=${id}&sz=w600`,
      `https://lh3.googleusercontent.com/d/${id}`,
      `https://drive.google.com/uc?export=view&id=${id}`
    ];
    candidates.forEach((c) => {
      if (!urls.includes(c)) urls.push(c);
    });
  }
  return urls;
}

function attachImageWithRetry(img, url, _index = 0, onFail = null) {
  const candidates = buildRetryUrls(url);
  let attempt = 0;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.style.background = 'rgba(30, 41, 59, 0.7)';

  img.onerror = () => {
    attempt += 1;
    if (attempt < candidates.length * 2) {
      const nextUrl = candidates[attempt % candidates.length];
      window.setTimeout(() => {
        img.src = nextUrl;
      }, 1500 * attempt);
      return;
    }
    if (typeof onFail === 'function') {
      onFail();
    }
  };

  img.src = candidates[0];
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

async function readFilesAsDataUrls(files) {
  const results = [];
  for (const file of Array.from(files || [])) {
    try {
      const item = await readImageFile(file);
      if (item?.url) {
        results.push({
          photo_id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          url: item.url,
          caption: item.caption || file.name || '',
          taken_at: ''
        });
      }
    } catch (err) {
      console.warn('[edit-mode] 画像読み込み失敗:', file?.name, err);
    }
  }
  return results;
}

function openDeleteConfirmModal({ title, description, onConfirm }) {
  document.getElementById('voyage-confirm-modal')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'voyage-confirm-modal';
  backdrop.style.cssText =
    'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,0.72);backdrop-filter:blur(4px);';

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.style.cssText =
    'width:100%;max-width:400px;padding:20px;border-radius:14px;border:1px solid rgba(148,163,184,0.28);background:#0f172a;color:#e2e8f0;box-shadow:0 20px 50px rgba(0,0,0,0.45);';

  const h3 = document.createElement('h3');
  h3.textContent = title || '削除の確認';
  h3.style.cssText = 'margin:0 0 8px;font-size:16px;';

  const p = document.createElement('p');
  p.textContent = description || 'この項目を削除しますか？';
  p.style.cssText =
    'margin:0 0 18px;font-size:13px;line-height:1.6;color:#94a3b8;white-space:pre-line;';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn-ghost';
  cancelBtn.textContent = 'キャンセル';

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.textContent = '削除する';
  confirmBtn.style.cssText =
    'padding:8px 14px;border:none;border-radius:8px;background:#e11d48;color:#fff;font-size:13px;font-weight:600;cursor:pointer;';

  const close = () => backdrop.remove();
  cancelBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  confirmBtn.addEventListener('click', () => {
    close();
    onConfirm?.();
  });

  actions.append(cancelBtn, confirmBtn);
  dialog.append(h3, p, actions);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
}

function createSpotTypeSelect(currentType) {
  const select = document.createElement('select');
  select.style.cssText =
    'padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#e2e8f0;font-size:12px;';

  const entries = Object.entries(SPOT_LABELS);
  const normalizedCurrent = String(currentType || 'landmark');
  if (!Object.prototype.hasOwnProperty.call(SPOT_LABELS, normalizedCurrent)) {
    entries.unshift([normalizedCurrent, normalizedCurrent]);
  }

  entries.forEach(([value, label]) => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    if (value === normalizedCurrent) opt.selected = true;
    select.appendChild(opt);
  });

  return select;
}

function renderSpotsEditor(spots, photos) {
  const listEl = document.getElementById('spot-list');
  if (!listEl) return;

  listEl.innerHTML = '';
  let globalPhotoIndex = 0;

  spots.forEach((spot, sIdx) => {
    spot.photos = Array.isArray(spot.photos) ? spot.photos : [];
    const editingKey = spot.spot_id || `idx_${sIdx}`;
    const isEditingThisSpot = Boolean(window.__VOYAGE_EDIT_CONTEXT__?.editingSpotKey === editingKey);

    const li = document.createElement('li');
    li.className = 'tag-item edit-spot-item';
    li.style.cssText =
      'display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:10px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.45);';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

    const titleRow = document.createElement('div');
    titleRow.style.cssText = 'display:flex;align-items:center;gap:8px;';

    const buttonRow = document.createElement('div');
    buttonRow.style.cssText = 'display:flex;align-items:center;gap:8px;justify-content:flex-end;flex-wrap:nowrap;';

    const badge = document.createElement('span');
    badge.textContent = SPOT_LABELS[spot.type] || spot.type;
    badge.style.cssText =
      'font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.16);color:#bae6fd;';

    const title = document.createElement('strong');
    title.textContent = spot.name || '';
    title.style.cssText = 'min-width:0;overflow-wrap:anywhere;';

    const editSpotBtn = document.createElement('button');
    editSpotBtn.type = 'button';
    editSpotBtn.className = 'btn-ghost';
    editSpotBtn.textContent = isEditingThisSpot ? '閉じる' : '変更';
    editSpotBtn.style.cssText = 'padding:3px 9px;font-size:11px;white-space:nowrap;';

    const addPhotoBtn = document.createElement('button');
    addPhotoBtn.type = 'button';
    addPhotoBtn.className = 'btn-ghost';
    addPhotoBtn.textContent = '+ 写真追加';
    addPhotoBtn.style.cssText = 'padding:3px 9px;font-size:11px;white-space:nowrap;';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    fileInput.style.display = 'none';

    fileInput.addEventListener('change', async () => {
      const added = await readFilesAsDataUrls(fileInput.files);
      if (added.length) {
        const deletedUrls = window.__VOYAGE_EDIT_CONTEXT__?.deletedPhotoUrls;
        added.forEach((item) => deletedUrls?.delete(extractPhotoUrl(item)));
        spot.photos.push(...added);
        renderSpotsEditor(spots, photos);
        renderStandalonePhotosEditor(photos, spots);
      }
      fileInput.value = '';
    });

    addPhotoBtn.addEventListener('click', () => fileInput.click());

    const delSpotBtn = document.createElement('button');
    delSpotBtn.type = 'button';
    delSpotBtn.className = 'btn-mini is-danger';
    delSpotBtn.textContent = '削除';
    delSpotBtn.style.cssText = 'padding:3px 9px;font-size:11px;white-space:nowrap;';
    delSpotBtn.addEventListener('click', () => {
      const spotLabel = spot.name || SPOT_LABELS[spot.type] || 'スポット';
      openDeleteConfirmModal({
        title: 'スポットを削除',
        description: `「${spotLabel}」を削除します。\n紐づく写真も編集内容から外れます。`,
        onConfirm: () => {
          const removedSpot = spots.splice(sIdx, 1)[0];
          const deletedUrls = window.__VOYAGE_EDIT_CONTEXT__?.deletedPhotoUrls;
          (removedSpot?.photos || []).forEach((p) => {
            const u = extractPhotoUrl(p);
            if (u) deletedUrls?.add(u);
          });
          if (window.__VOYAGE_EDIT_CONTEXT__?.editingSpotKey === editingKey) {
            window.__VOYAGE_EDIT_CONTEXT__.editingSpotKey = null;
          }
          renderSpotsEditor(spots, photos);
          renderStandalonePhotosEditor(photos, spots);
        }
      });
    });

    editSpotBtn.addEventListener('click', () => {
      const ctx = window.__VOYAGE_EDIT_CONTEXT__;
      if (!ctx) return;
      ctx.editingSpotKey = ctx.editingSpotKey === editingKey ? null : editingKey;
      renderSpotsEditor(spots, photos);
      renderStandalonePhotosEditor(photos, spots);
    });

    titleRow.append(badge, title, editSpotBtn);
    buttonRow.append(addPhotoBtn, delSpotBtn);
    head.append(buttonRow, titleRow, fileInput);
    li.appendChild(head);

    if (isEditingThisSpot) {
      const editorRow = document.createElement('div');
      editorRow.style.cssText =
        'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px;border-radius:8px;background:rgba(2,6,23,0.45);border:1px solid rgba(148,163,184,0.2);';

      const typeSelect = createSpotTypeSelect(spot.type);
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = spot.name || '';
      nameInput.placeholder = 'スポット名を入力';
      nameInput.style.cssText =
        'flex:1;min-width:160px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;font-size:13px;';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn-primary';
      applyBtn.textContent = '反映';
      applyBtn.style.cssText = 'padding:6px 12px;font-size:12px;';

      const commitSpotEdit = () => {
        const nextName = nameInput.value.trim();
        if (!nextName) {
          nameInput.focus();
          return;
        }
        spot.type = typeSelect.value || 'landmark';
        spot.name = nextName;
        if (window.__VOYAGE_EDIT_CONTEXT__) {
          window.__VOYAGE_EDIT_CONTEXT__.editingSpotKey = null;
        }
        renderSpotsEditor(spots, photos);
        renderStandalonePhotosEditor(photos, spots);
      };

      applyBtn.addEventListener('click', commitSpotEdit);
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitSpotEdit();
        }
      });

      editorRow.append(typeSelect, nameInput, applyBtn);
      li.appendChild(editorRow);
    }

    if (spot.photos.length) {
      const grid = document.createElement('div');
      grid.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';

      spot.photos.forEach((p, pIdx) => {
        const url = extractPhotoUrl(p);
        if (!url) return;

        const card = document.createElement('div');
        card.style.cssText =
          'position:relative;width:88px;height:66px;border-radius:6px;overflow:hidden;border:1px solid rgba(148,163,184,0.25);';

        const img = document.createElement('img');
        img.alt = p?.caption || spot.name || '';
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
        attachImageWithRetry(img, url, globalPhotoIndex++, () => {
          card.style.display = 'none';
        });

        const delPhotoBtn = document.createElement('button');
        delPhotoBtn.type = 'button';
        delPhotoBtn.textContent = '×';
        delPhotoBtn.title = 'この写真を削除';
        delPhotoBtn.style.cssText =
          'position:absolute;top:2px;right:2px;width:20px;height:20px;border:none;border-radius:999px;background:rgba(15,23,42,0.85);color:#fff;font-size:12px;line-height:1;cursor:pointer;';
        delPhotoBtn.addEventListener('click', () => {
          const removed = spot.photos.splice(pIdx, 1)[0];
          const removedUrl = extractPhotoUrl(removed);
          if (removedUrl) {
            window.__VOYAGE_EDIT_CONTEXT__?.deletedPhotoUrls?.add(removedUrl);
          }
          renderSpotsEditor(spots, photos);
          renderStandalonePhotosEditor(photos, spots);
        });

        card.append(img, delPhotoBtn);
        grid.appendChild(card);
      });

      li.appendChild(grid);
    }

    const memoWrap = document.createElement('div');
    memoWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';

    const memoLabel = document.createElement('label');
    memoLabel.className = 'spot-memo-label';
    memoLabel.textContent = '訪問メモ';

    const memoInput = document.createElement('textarea');
    memoInput.className = 'spot-memo-input';
    memoInput.rows = 3;
    memoInput.value = spot.memo || '';
    memoInput.placeholder = 'このスポットのメモ（任意）';
    memoInput.style.minHeight = '78px';
    memoInput.style.resize = 'vertical';
    memoInput.addEventListener('input', () => {
      spot.memo = memoInput.value;
    });

    memoWrap.append(memoLabel, memoInput);
    li.appendChild(memoWrap);

    listEl.appendChild(li);
  });
}

function renderStandalonePhotosEditor(photos, spots) {
  const previewEl = document.getElementById('photo-preview-list');
  if (!previewEl) return;

  const spotUrls = new Set(
    (spots || []).flatMap((s) => (s.photos || []).map(extractPhotoUrl).filter(Boolean))
  );
  const deletedUrls = window.__VOYAGE_EDIT_CONTEXT__?.deletedPhotoUrls || new Set();
  const filtered = (photos || []).filter((p) => {
    const u = extractPhotoUrl(p);
    return u && !spotUrls.has(u) && !deletedUrls.has(u);
  });

  previewEl.innerHTML = '';
  previewEl.style.cssText =
    'display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;';

  filtered.forEach((p, idxInGrid) => {
    const url = extractPhotoUrl(p);
    const idx = photos.indexOf(p);

    const card = document.createElement('div');
    card.style.cssText =
      'position:relative;width:88px;height:66px;border-radius:6px;overflow:hidden;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.45);';

    const img = document.createElement('img');
    img.alt = p?.caption || '';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
    attachImageWithRetry(img, url, idxInGrid, () => {
      card.style.display = 'none';
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = '×';
    delBtn.title = 'この写真を削除';
    delBtn.style.cssText =
      'position:absolute;top:2px;right:2px;width:20px;height:20px;border:none;border-radius:999px;background:rgba(15,23,42,0.85);color:#fff;font-size:12px;line-height:1;cursor:pointer;';
    delBtn.addEventListener('click', () => {
      if (idx >= 0) {
        const removed = photos.splice(idx, 1)[0];
        const removedUrl = extractPhotoUrl(removed);
        if (removedUrl) {
          window.__VOYAGE_EDIT_CONTEXT__?.deletedPhotoUrls?.add(removedUrl);
        }
      }
      renderStandalonePhotosEditor(photos, spots);
    });

    card.append(img, delBtn);
    previewEl.appendChild(card);
  });
}

function ensureOptionExists(selectEl, value, label = value) {
  if (!selectEl || !value) return;
  const exists = Array.from(selectEl.options || []).some((opt) => opt.value === value);
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    selectEl.appendChild(opt);
  }
}

function applyDateToSelects(rawDate, prefix) {
  if (!rawDate) return;
  const m = String(rawDate).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return;
  const y = m[1];
  const mo = String(Number(m[2])).padStart(2, '0');
  const d = String(Number(m[3])).padStart(2, '0');

  const yEl = document.getElementById(`${prefix}_year`);
  const mEl = document.getElementById(`${prefix}_month`);
  const dEl = document.getElementById(`${prefix}_day`);
  const hEl = document.getElementById(prefix);

  if (yEl) {
    ensureOptionExists(yEl, y, `${y}年`);
    yEl.value = y;
    yEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (mEl) {
    ensureOptionExists(mEl, mo, `${Number(mo)}月`);
    mEl.value = mo;
    mEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (dEl) {
    ensureOptionExists(dEl, d, `${Number(d)}日`);
    dEl.value = d;
    dEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (hEl) {
    hEl.value = `${y}-${mo}-${d}`;
  }
}

function applyCompanions(rawCompanions) {
  const compInput = document.getElementById('companions');
  if (!compInput || !rawCompanions) return;
  if (document.getElementById('companion-chip-list')?.children.length) return;

  compInput.value = String(rawCompanions);
  const addBtn = compInput.parentElement?.querySelector('.companion-add-btn');
  if (addBtn) {
    addBtn.click();
  } else {
    compInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
}

let isEditListenersBound = false;

export async function initEditMode() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') !== 'edit') return;

  const scope = params.get('scope') === 'visit' ? 'visit' : 'city';
  const idParam = (params.get('id') || '').trim();
  const keyParam = (params.get('key') || '').trim();
  const cityNameParam = (params.get('city_name') || '').trim();
  const visitIdParam = (params.get('visit_id') || '').trim();
  const visitIndexParam = params.get('visit_index');

  const form = document.getElementById('record-form');
  if (!form) return;

  const submitBtn = form.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.textContent = '変更する';
  const heading = document.querySelector('.add-header h2');
  if (heading) heading.textContent = scope === 'visit' ? '訪問記録を編集' : '旅行記録を編集';

  const seed = readEditSeed({ idParam, keyParam, visitIdParam, visitIndexParam, scope });

  let travelData = null;
  let city = seed?.city || null;

  if (!city) {
    travelData = await loadTravelData('../data.json', { forceRefresh: true }).catch(() => null);
    if (!travelData?.cities?.length) {
      travelData = await loadTravelData('../data.json').catch(() => null);
    }

    const cities = travelData?.cities || [];
    city =
      cities.find((c) => keyParam && getCityDedupKey(c) === keyParam) ||
      cities.find((c) => idParam && String(c.city_id) === idParam) ||
      cities.find((c) => cityNameParam && String(c.city_name || '').trim() === cityNameParam);
  }
  if (!city) return;

  const countryObj = (travelData?.countries || []).find(
    (co) =>
      String(co?.country_code || '').trim().toUpperCase() ===
      String(city.country_code || '').trim().toUpperCase()
  );

  const visits = Array.isArray(city.visits) ? city.visits : [];
  const visit =
    scope === 'visit'
      ? seed?.visit ||
        visits.find((v) => visitIdParam && String(v?.visit_id || v?.id || '') === visitIdParam) ||
        (visitIndexParam !== null ? visits[Number(visitIndexParam)] : null)
      : null;

  const source = scope === 'visit' && visit ? visit : city;
  const rawSpots =
    scope === 'visit' && visit
      ? Array.isArray(visit?.spots)
        ? visit.spots
        : []
      : city.spots || [];
  const spots = dedupeSpotsList(rawSpots).map((s, i) => ({
    spot_id: s?.spot_id || `spot_${i}`,
    type: s?.type || 'landmark',
    name: s?.name || '',
    memo: s?.memo || '',
    photos: Array.isArray(s?.photos) ? [...s.photos] : []
  }));

  const photos = [
    ...(scope === 'visit' && visit
      ? Array.isArray(visit?.photos)
        ? visit.photos
        : []
      : city.photos || [])
  ];

  const deletedPhotoUrls = new Set();

  const rerender = () => {
    renderSpotsEditor(spots, photos);
    renderStandalonePhotosEditor(photos, spots);
  };

  window.__VOYAGE_EDIT_CONTEXT__ = {
    mode: 'edit',
    scope,
    city,
    country: countryObj || null,
    visit,
    visitIndex: visitIndexParam !== null ? Number(visitIndexParam) : null,
    spots,
    photos,
    deletedPhotoUrls,
    editingSpotKey: null,
    rerender
  };

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null && v !== '') {
      if (el.tagName === 'SELECT') {
        ensureOptionExists(el, String(v));
      }
      el.value = String(v);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const applyAllFields = () => {
    setVal('country_code', city.country_code);
    setVal('country_name', city.country_name || countryObj?.country_name || '');
    setVal('country_name_en', city.country_name_en || countryObj?.country_name_en || '');
    setVal('state', city.state);
    setVal('state_en', city.state_en);
    setVal('city_name', city.city_name);
    setVal('city_name_en', city.city_name_en);
    setVal('lat', city.lat);
    setVal('lng', city.lng);
    setVal('summary', source?.summary);
    applyDateToSelects(source?.visit_start, 'visit_start');
    applyDateToSelects(source?.visit_end, 'visit_end');
    applyCompanions(source?.companions);
  };

  applyAllFields();
  rerender();

  // モバイルブラウザの初期化順・再描画タイミングで上書きされるのを防ぐ
  requestAnimationFrame(() => {
    applyAllFields();
    rerender();
  });
  window.setTimeout(() => {
    applyAllFields();
    rerender();
  }, 150);

  if (!isEditListenersBound) {
    isEditListenersBound = true;

    const photosInput = document.getElementById('photos');
    photosInput?.addEventListener(
      'change',
      async (e) => {
        e.stopImmediatePropagation();
        const ctx = window.__VOYAGE_EDIT_CONTEXT__;
        if (!ctx) return;
        const added = await readFilesAsDataUrls(photosInput.files);
        if (added.length) {
          added.forEach((item) => ctx.deletedPhotoUrls.delete(extractPhotoUrl(item)));
          ctx.photos.push(...added);
          ctx.rerender();
        }
        photosInput.value = '';
      },
      true
    );

    const addSpotBtn = document.getElementById('btn-add-spot');
    addSpotBtn?.addEventListener(
      'click',
      (e) => {
        e.stopImmediatePropagation();
        const ctx = window.__VOYAGE_EDIT_CONTEXT__;
        if (!ctx) return;
        const selectEl = document.getElementById('spot_type');
        const nameEl = document.getElementById('spot_name');
        const name = nameEl?.value.trim();
        if (!name) return;
        const type = selectEl?.value || 'landmark';
        ctx.spots.push({
          spot_id: `spot_${Date.now()}_${ctx.spots.length}`,
          type,
          name,
          memo: '',
          photos: []
        });
        if (nameEl) nameEl.value = '';
        ctx.rerender();
      },
      true
    );
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void initEditMode();
  });
} else {
  void initEditMode();
}

window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    void initEditMode();
  }
});