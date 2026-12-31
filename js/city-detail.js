import { loadTravelData, getCityDedupKey, clearTravelDataMemoryCache } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';
import { openDeleteModal, bindDeleteActions } from './city-delete.js';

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

const SPOT_ORDER = [
  'world_heritage',
  'landmark',
  'restaurant',
  'street_food',
  'cafe',
  'goods',
  'hotel',
  'other'
];

const SOLO_WORDS = new Set(['ひとり', '一人', 'ひとり旅', '一人旅', 'ソロ']);
const STATE_LABEL_COUNTRIES = new Set(['US', 'CA', 'AU', 'DE']);
const INITIAL_PHOTO_LIMIT = 8;
const PENDING_SYNC_KEY = 'voyage_pending_sync';
const PENDING_SYNC_TTL_MS = 60000;
const EDIT_SEED_KEY = 'voyage_edit_seed_v1';
const EDIT_SEED_TTL_MS = 10 * 60 * 1000;

const lightbox = initLightbox();

let currentCity = null;
let currentVisits = [];
let pendingDeleteTarget = null;
let isBoundActions = false;
let lastRenderedSignature = '';

let isSyncingData = false;
let refreshAbortController = null;
let activeSyncStatus = null;
let hasCheckedPendingSync = false;

const MAX_CONCURRENT_IMG_LOADS = 4;
const photoLoadQueue = [];
let activeImgLoads = 0;

function saveEditSeed(city, visit, originalIndex) {
  if (!city) return;
  try {
    const payload = {
      savedAt: Date.now(),
      cityId: String(city.city_id || '').trim(),
      cityKey: getCityDedupKey(city),
      visitId: String(visit?.visit_id || visit?.id || '').trim(),
      visitIndex: originalIndex,
      city,
      visit: visit || null
    };
    sessionStorage.setItem(EDIT_SEED_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('[city] 編集用データの退避に失敗:', err);
  }
}

function enqueuePhotoLoad(task) {
  photoLoadQueue.push(task);
  drainPhotoLoadQueue();
}

function drainPhotoLoadQueue() {
  while (activeImgLoads < MAX_CONCURRENT_IMG_LOADS && photoLoadQueue.length > 0) {
    const task = photoLoadQueue.shift();
    if (!task) continue;
    activeImgLoads += 1;

    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      activeImgLoads = Math.max(0, activeImgLoads - 1);
      window.setTimeout(drainPhotoLoadQueue, 30);
    };

    try {
      task(done);
    } catch (_) {
      done();
    }
  }
}

function formatStateLabelEn(place, country) {
  const cc = String(place?.country_code || country?.country_code || '').toUpperCase();
  if (!STATE_LABEL_COUNTRIES.has(cc)) return '';
  return String(place?.state_en || place?.state || '').trim();
}

function formatDateLabel(raw) {
  if (!raw) return '';
  const str = String(raw).trim();

  const ymdMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymdMatch) {
    const yyyy = ymdMatch[1];
    const mm = String(Number(ymdMatch[2])).padStart(2, '0');
    const dd = String(Number(ymdMatch[3])).padStart(2, '0');
    return `${yyyy}/${mm}/${dd}`;
  }

  const ymMatch = str.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    const yyyy = ymMatch[1];
    const mm = String(Number(ymMatch[2])).padStart(2, '0');
    return `${yyyy}/${mm}`;
  }

  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;

  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(jst.getUTCDate()).padStart(2, '0');

  if (dd === '01' && /T00:00:00(?:\.000)?Z$/i.test(str)) {
    return `${yyyy}/${mm}`;
  }
  return `${yyyy}/${mm}/${dd}`;
}

function parseVisitSortKey(raw) {
  if (!raw) return Number.POSITIVE_INFINITY;
  const str = String(raw).trim();
  const match = str.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = match[3] ? Number(match[3]) : 1;
    return Date.UTC(year, month, day);
  }
  const time = Date.parse(str);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function getSortedVisits(city) {
  const visits = Array.isArray(city.visits)
    ? city.visits.map((v, originalIndex) => ({ ...v, _originalIndex: originalIndex }))
    : [];
  visits.sort((a, b) => {
    const ka = parseVisitSortKey(a?.visit_start || a?.taken_at || a?.visit_end);
    const kb = parseVisitSortKey(b?.visit_start || b?.taken_at || b?.visit_end);
    if (ka !== kb) return ka - kb;
    return (a?._originalIndex ?? 0) - (b?._originalIndex ?? 0);
  });
  return visits;
}

function getPhotoDedupKey(item, fallbackIndex = 0) {
  if (!item) return '';
  const photo = typeof item === 'string' ? { url: item } : item;
  const url = String(photo.url || '').trim();
  if (!url) return '';
  const photoId = String(photo.photo_id || photo.id || '').trim();
  if (photoId) return `id:${photoId}`;
  return `idx:${fallbackIndex}:${photo.spot_id || ''}:${url}`;
}

function dedupePhotoList(photos) {
  const seen = new Set();
  const out = [];
  (photos || []).forEach((item, idx) => {
    if (!item) return;
    const photo = typeof item === 'string' ? { url: item, caption: '' } : item;
    const url = String(photo.url || '').trim();
    if (!url) return;
    const key = getPhotoDedupKey({ ...photo, url }, idx);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ ...photo, url });
  });
  return out;
}

function countUniqueCityPhotos(city, visits) {
  const keys = new Set();
  let seq = 0;
  const addPhotos = (list) => {
    (list || []).forEach((p) => {
      if (!p) return;
      const url = typeof p === 'string' ? p.trim() : String(p.url || '').trim();
      if (!url) return;
      const k = getPhotoDedupKey(p, seq++);
      if (k) keys.add(k);
    });
  };
  addPhotos(city?.photos);
  (visits || []).forEach((v) => {
    addPhotos(v?.photos);
    (v?.spots || []).forEach((s) => addPhotos(s?.photos));
  });
  (city?.spots || []).forEach((s) => addPhotos(s?.photos));
  return keys.size;
}

function buildCitySignature(city, visits) {
  const photoCount = countUniqueCityPhotos(city, visits);
  const visitSig = (visits || [])
    .map((v) => {
      const spots = Array.isArray(v?.spots) ? v.spots : [];
      const spotPhotos = spots.reduce((sum, s) => sum + dedupePhotoList(s?.photos).length, 0);
      const vPhotos = dedupePhotoList(v?.photos).length;
      return `${v?.visit_id || v?.visit_start || ''}:${spots.length}:${spotPhotos}:${vPhotos}:${v?.summary || ''}`;
    })
    .join('|');
  return `${city?.city_id || ''}|${photoCount}|${visitSig}`;
}

function hideSummaryMetaLines() {
  ['city-visit-dates', 'city-companions', 'city-highlights', 'city-summary'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = '';
    el.style.display = 'none';
  });
}

function splitCompanions(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[\/／・,、|]+/)
    .map((s) => s.trim())
    .filter((s) => s && !SOLO_WORDS.has(s));
}

function normalizeSpotType(rawType) {
  const t = String(rawType || '').trim();
  if (!t) return 'other';
  if (t === 'food_stall' || t === 'stall' || t === '屋台') return 'street_food';
  if (t === 'その他') return 'other';
  if (t === '宿泊施設') return 'hotel';
  return t;
}

function groupSpotsByType(spots) {
  const map = new Map();
  (spots || []).forEach((s) => {
    const type = normalizeSpotType(s?.type);
    if (!map.has(type)) {
      map.set(type, {
        type,
        label: SPOT_LABELS[type] || type,
        items: []
      });
    }
    map.get(type).items.push(s);
  });

  return Array.from(map.values()).sort((a, b) => {
    const ia = SPOT_ORDER.indexOf(a.type);
    const ib = SPOT_ORDER.indexOf(b.type);
    const ra = ia === -1 ? SPOT_ORDER.length : ia;
    const rb = ib === -1 ? SPOT_ORDER.length : ib;
    return ra - rb;
  });
}

function extractDriveFileId(url) {
  const str = String(url || '').trim();
  if (!str) return '';
  const lh3Match = str.match(/lh3\.googleusercontent\.com\/d\/([^/?#]+)/i);
  if (lh3Match) return lh3Match[1];
  const thumbMatch = str.match(/drive\.google\.com\/thumbnail\?.*[?&]id=([^&]+)/i);
  if (thumbMatch) return thumbMatch[1];
  const openMatch = str.match(/drive\.google\.com\/(?:file\/d\/|open\?.*[?&]id=)([^/?#&]+)/i);
  return openMatch ? openMatch[1] : '';
}

function buildRetryPhotoUrls(originalUrl) {
  const base = String(originalUrl || '').trim();
  const urls = [base];
  const driveId = extractDriveFileId(base);
  if (driveId) {
    const thumbUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w600`;
    const lh3Url = `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}`;
    if (!urls.includes(thumbUrl)) urls.push(thumbUrl);
    if (!urls.includes(lh3Url)) urls.push(lh3Url);
  }
  return urls;
}

function appendPhotoCards(grid, photos, fallbackAlt, thumbHeight) {
  photos.forEach((p) => {
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.style.margin = '0';
    card.style.cursor = 'pointer';
    card.style.overflow = 'hidden';
    card.style.borderRadius = '6px';
    card.style.height = `${thumbHeight}px`;

    const img = document.createElement('img');
    img.alt = fallbackAlt || '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    img.style.background = 'rgba(30, 41, 59, 0.7)';

    const candidates = buildRetryPhotoUrls(p.url);
    const backoffMs = [800, 2000];
    let attempt = 0;

    const scheduleLoad = (delayMs = 0) => {
      enqueuePhotoLoad((done) => {
        const start = () => {
          const targetUrl = candidates[attempt % candidates.length];
          if (!targetUrl) {
            done();
            return;
          }

          let settled = false;
          const finishOnce = () => {
            if (settled) return;
            settled = true;
            img.onload = null;
            img.onerror = null;
            done();
          };

          img.onload = () => {
            finishOnce();
          };

          img.onerror = () => {
            finishOnce();
            if (attempt >= backoffMs.length) return;
            const wait = backoffMs[attempt];
            attempt += 1;
            scheduleLoad(wait);
          };

          img.src = targetUrl;
        };

        if (delayMs > 0) {
          window.setTimeout(start, delayMs);
        } else {
          start();
        }
      });
    };

    scheduleLoad(0);

    card.appendChild(img);
    card.onclick = () => lightbox.open(img.currentSrc || p.url, p.caption || '');
    grid.appendChild(card);
  });
}

// 反映待ちの再描画で「もっと見る」が閉じてしまわないよう、開いた状態を覚えておく
const expandedPhotoGridKeys = new Set();

function createCompactPhotoGrid(photos, fallbackAlt, thumbHeight = 52, minWidth = 72) {
  const uniquePhotos = dedupePhotoList(photos);
  const wrapper = document.createElement('div');
  wrapper.style.width = '100%';
  wrapper.style.maxWidth = '100%';
  wrapper.style.minWidth = '0';
  wrapper.style.overflow = 'hidden';
  wrapper.style.boxSizing = 'border-box';

  const grid = document.createElement('div');
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${minWidth}px, 1fr))`;
  grid.style.gap = '6px';
  grid.style.width = '100%';

  const initialPhotos = uniquePhotos.slice(0, INITIAL_PHOTO_LIMIT);
  const remainingPhotos = uniquePhotos.slice(INITIAL_PHOTO_LIMIT);

  appendPhotoCards(grid, initialPhotos, fallbackAlt, thumbHeight);
  wrapper.appendChild(grid);

  if (remainingPhotos.length > 0) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn-ghost';
    toggleBtn.style.marginTop = '8px';
    toggleBtn.style.padding = '5px 10px';
    toggleBtn.style.fontSize = '12px';
    toggleBtn.textContent = `もっと見る（+${remainingPhotos.length}枚）`;

    const gridKey = `${fallbackAlt}__${uniquePhotos[0]?.photo_id || uniquePhotos[0]?.url || ''}`;
    let expanded = false;
    let extraCards = [];

    const setExpanded = (next) => {
      if (next) {
        if (!extraCards.length) {
          const beforeCount = grid.children.length;
          appendPhotoCards(grid, remainingPhotos, fallbackAlt, thumbHeight);
          extraCards = Array.from(grid.children).slice(beforeCount);
        } else {
          extraCards.forEach((el) => {
            el.style.display = '';
          });
        }
        expanded = true;
        expandedPhotoGridKeys.add(gridKey);
        wrapper.dataset.photoExpanded = '1';
        toggleBtn.textContent = '閉じる';
      } else {
        extraCards.forEach((el) => {
          el.style.display = 'none';
        });
        expanded = false;
        expandedPhotoGridKeys.delete(gridKey);
        wrapper.dataset.photoExpanded = '0';
        toggleBtn.textContent = `もっと見る（+${remainingPhotos.length}枚）`;
      }
    };

    toggleBtn.addEventListener('click', () => setExpanded(!expanded));

    if (expandedPhotoGridKeys.has(gridKey)) setExpanded(true);

    wrapper.appendChild(toggleBtn);
  }

  return wrapper;
}

function renderPhotos(_photos) {
  const grid = document.getElementById('city-photos');
  const section = document.getElementById('city-photos-section');
  if (grid) {
    grid.innerHTML = '';
    grid.style.display = 'none';
  }
  if (section) {
    section.style.display = 'none';
  }
}

function renderSpots(spots) {
  const container = document.getElementById('city-spots');
  if (!container) return;
  container.innerHTML = '';
  container.style.display = 'none';
}

function buildVisitEditUrl(city, visit, originalIndex) {
  const nextParams = new URLSearchParams();
  nextParams.set('mode', 'edit');
  nextParams.set('scope', 'visit');
  if (city?.city_id) nextParams.set('id', String(city.city_id));
  const cityKey = getCityDedupKey(city);
  if (cityKey) nextParams.set('key', cityKey);

  const visitId = visit?.visit_id || visit?.id || '';
  if (visitId) nextParams.set('visit_id', String(visitId));
  nextParams.set('visit_index', String(originalIndex));

  return `add.html?${nextParams.toString()}`;
}

function buildAddPlaceUrl(city, country) {
  const nextParams = new URLSearchParams();
  nextParams.set('mode', 'add_visit');
  if (city?.city_id) nextParams.set('id', String(city.city_id));
  const cityKey = getCityDedupKey(city);
  if (cityKey) nextParams.set('key', cityKey);

  const countryCode = String(city?.country_code || country?.country_code || '').trim();
  if (countryCode) nextParams.set('country_code', countryCode);

  const countryName = String(country?.country_name || city?.country_name || '').trim();
  if (countryName) nextParams.set('country_name', countryName);

  const countryNameEn = String(country?.country_name_en || city?.country_name_en || '').trim();
  if (countryNameEn) nextParams.set('country_name_en', countryNameEn);

  const region = String(country?.region || city?.region || '').trim();
  if (region) nextParams.set('region', region);

  const cityName = String(city?.city_name || '').trim();
  if (cityName) nextParams.set('city_name', cityName);

  const cityNameEn = String(city?.city_name_en || '').trim();
  if (cityNameEn) nextParams.set('city_name_en', cityNameEn);

  if (city?.lat != null && city?.lat !== '') nextParams.set('lat', String(city.lat));
  if (city?.lng != null && city?.lng !== '') nextParams.set('lng', String(city.lng));

  return `add.html?${nextParams.toString()}`;
}

function syncCityHeaderActions(city, country = null) {
  if (!city) return;

  document.getElementById('btn-back-to-log')?.remove();
  document.getElementById('btn-edit-city')?.remove();
  document.getElementById('btn-delete-city')?.remove();

  const refreshBtn = document.getElementById('btn-refresh-city');
  const actionParent = refreshBtn?.parentElement;
  if (actionParent) {
    actionParent.querySelectorAll('a, button').forEach((el) => {
      if (el.id === 'btn-refresh-city') return;
      if (/編集|削除/.test(el.textContent || '')) {
        el.remove();
      }
    });
  }

  const titleEl = document.getElementById('city-name');
  if (!titleEl || !titleEl.parentNode) return;

  let row = titleEl.closest('.city-title-row');
  if (!row) {
    row = document.createElement('div');
    row.className = 'city-title-row';
    row.style.display = 'inline-flex';
    row.style.alignItems = 'center';
    row.style.flexWrap = 'wrap';
    row.style.gap = '10px';
    titleEl.parentNode.insertBefore(row, titleEl);
    row.appendChild(titleEl);
  }

  let addBtn = document.getElementById('btn-add-city-record');
  if (!addBtn) {
    addBtn = document.createElement('a');
    addBtn.id = 'btn-add-city-record';
    addBtn.className = 'btn-icon-action';
    addBtn.style.padding = '4px 11px';
    addBtn.style.fontSize = '12px';
    addBtn.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i><span>記録を追加</span>';
    row.appendChild(addBtn);
  }
  addBtn.href = buildAddPlaceUrl(city, country);
}

function setTimelineSyncStatus(text, state = 'loading') {
  activeSyncStatus = text ? { text, state } : null;

  const targetDetails =
    document.querySelector('#city-visit-timeline > div > details[open]') ||
    document.querySelector('#city-visit-timeline > div > details:last-of-type');
  const body = targetDetails?.querySelector('.visit-detail-body');
  if (!body) return;

  let statusEl = body.querySelector('.visit-sync-status');
  if (!text) {
    statusEl?.remove();
    return;
  }

  if (!statusEl) {
    statusEl = document.createElement('span');
    statusEl.className = 'visit-sync-status';
    const actionRow = body.querySelector('.visit-detail-actions');
    if (actionRow) {
      actionRow.insertBefore(statusEl, actionRow.firstChild);
    } else {
      body.prepend(statusEl);
    }
  }

  statusEl.style.display = 'inline-flex';
  statusEl.style.alignItems = 'center';
  statusEl.style.gap = '6px';
  statusEl.style.marginRight = 'auto';
  statusEl.style.padding = '4px 10px';
  statusEl.style.borderRadius = '8px';
  statusEl.style.fontSize = '12px';
  statusEl.style.whiteSpace = 'nowrap';

  if (state === 'done') {
    statusEl.style.border = '1px solid rgba(74, 222, 128, 0.45)';
    statusEl.style.background = 'rgba(21, 128, 61, 0.28)';
    statusEl.style.color = '#bbf7d0';
  } else if (state === 'error') {
    statusEl.style.border = '1px solid rgba(248, 113, 113, 0.5)';
    statusEl.style.background = 'rgba(127, 29, 29, 0.35)';
    statusEl.style.color = '#fecaca';
  } else {
    statusEl.style.border = '1px solid rgba(56, 189, 248, 0.5)';
    statusEl.style.background = 'rgba(14, 116, 144, 0.28)';
    statusEl.style.color = '#e0f2fe';
  }

  statusEl.textContent = text;
}

function renderVisitTimeline(city, visits) {
  const summaryEl = document.getElementById('city-summary');
  const anchorParent = summaryEl?.parentElement || document.querySelector('.add-card');
  if (!anchorParent) return;

  let wrap = document.getElementById('city-visit-timeline');
  if (!wrap) {
    wrap = document.createElement('section');
    wrap.id = 'city-visit-timeline';
    wrap.style.marginTop = '20px';
    if (summaryEl && summaryEl.nextSibling) {
      anchorParent.insertBefore(wrap, summaryEl.nextSibling);
    } else {
      anchorParent.appendChild(wrap);
    }
  }

  wrap.innerHTML = '';

  const heading = document.createElement('h3');
  heading.className = 'section-title';
  heading.textContent = `VISIT TIMELINE (${visits.length}回)`;
  wrap.appendChild(heading);

  if (!visits.length) {
    const empty = document.createElement('p');
    empty.className = 'meta-item';
    empty.textContent = '訪問履歴はまだ登録されていません。';
    wrap.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '8px';

  visits.forEach((v, idx) => {
    const details = document.createElement('details');
    const visitId = v.visit_id || v.id || '';
    const originalIndex = typeof v._originalIndex === 'number' ? v._originalIndex : idx;
    if (visitId) details.dataset.visitId = String(visitId);
    details.dataset.visitIndex = String(originalIndex);
    details.dataset.sortedIndex = String(idx);

    details.style.borderRadius = '12px';
    details.style.border = '1px solid rgba(148, 163, 184, 0.22)';
    details.style.background = 'rgba(15, 23, 42, 0.45)';
    details.style.overflow = 'hidden';

    const start = formatDateLabel(v.visit_start);
    const end = formatDateLabel(v.visit_end);
    const dateRange = end && end !== start ? `${start} 〜 ${end}` : start || '日付未設定';

    const companions = splitCompanions(v.companions);
    const vPhotos = dedupePhotoList(v.photos);
    const vSpots = Array.isArray(v.spots) ? v.spots : [];
    const spotGroups = groupSpotsByType(vSpots);

    const summary = document.createElement('summary');
    summary.style.listStyle = 'none';
    summary.style.cursor = 'pointer';
    summary.style.padding = '11px 14px';
    summary.style.display = 'flex';
    summary.style.alignItems = 'center';
    summary.style.gap = '8px';
    summary.style.flexWrap = 'wrap';

    const badge = document.createElement('span');
    badge.textContent = `#${idx + 1}`;
    badge.style.fontSize = '12px';
    badge.style.padding = '2px 8px';
    badge.style.borderRadius = '999px';
    badge.style.background = 'rgba(79, 119, 93, 0.28)';
    badge.style.border = '1px solid rgba(79, 119, 93, 0.6)';

    const dateEl = document.createElement('strong');
    dateEl.textContent = dateRange;
    dateEl.style.fontSize = '14px';

    summary.appendChild(badge);
    summary.appendChild(dateEl);

    if (companions.length) {
      const compLabel = document.createElement('span');
      compLabel.textContent = ' 同行者：';
      compLabel.style.fontSize = '11px';
      compLabel.style.color = '#94a3b8';
      compLabel.style.marginLeft = '2px';
      summary.appendChild(compLabel);

      companions.forEach((name) => {
        const chip = document.createElement('span');
        chip.textContent = name;
        chip.style.fontSize = '11px';
        chip.style.padding = '2px 8px';
        chip.style.borderRadius = '999px';
        chip.style.background = 'rgba(148, 163, 184, 0.14)';
        chip.style.color = '#cbd5e1';
        summary.appendChild(chip);
      });
    }

    const toggleBtn = document.createElement('span');
    toggleBtn.textContent = '開く ▾';
    toggleBtn.style.marginLeft = 'auto';
    toggleBtn.style.fontSize = '12px';
    toggleBtn.style.padding = '3px 9px';
    toggleBtn.style.borderRadius = '8px';
    toggleBtn.style.border = '1px solid rgba(148, 163, 184, 0.3)';
    toggleBtn.style.color = '#cbd5e1';
    summary.appendChild(toggleBtn);

    details.addEventListener('toggle', () => {
      toggleBtn.textContent = details.open ? '閉じる ▴' : '開く ▾';
    });

    details.appendChild(summary);

    const body = document.createElement('div');
    body.className = 'visit-detail-body';
    body.style.padding = '10px 14px 14px';
    body.style.borderTop = '1px solid rgba(148, 163, 184, 0.14)';

    const actionRow = document.createElement('div');
    actionRow.className = 'visit-detail-actions';
    actionRow.style.display = 'flex';
    actionRow.style.justifyContent = 'flex-end';
    actionRow.style.alignItems = 'center';
    actionRow.style.gap = '6px';
    actionRow.style.marginBottom = '10px';

    const editLink = document.createElement('a');
    editLink.href = buildVisitEditUrl(city, v, originalIndex);
    editLink.className = 'btn-icon-action';
    editLink.style.padding = '5px 10px';
    editLink.style.fontSize = '12px';
    editLink.innerHTML = '<i class="fa-regular fa-pen-to-square" aria-hidden="true"></i><span>編集</span>';
    editLink.addEventListener('click', (e) => {
      e.preventDefault();
      saveEditSeed(city, v, originalIndex);
      window.location.href = editLink.href;
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn-icon-action is-danger';
    deleteBtn.style.padding = '5px 10px';
    deleteBtn.style.fontSize = '12px';
    deleteBtn.innerHTML = '<i class="fa-regular fa-trash-can" aria-hidden="true"></i><span>削除</span>';
    deleteBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDeleteModal(
        {
          type: 'visit',
          visit: v,
          displayIndex: idx,
          dateRange,
          element: details
        },
        {
          currentCity,
          onSelectTarget: (t) => {
            pendingDeleteTarget = t;
          }
        }
      );
    });

    actionRow.appendChild(editLink);
    actionRow.appendChild(deleteBtn);
    body.appendChild(actionRow);

    if (spotGroups.length) {
      const groupsWrap = document.createElement('div');
      groupsWrap.style.marginTop = '0';
      groupsWrap.style.display = 'flex';
      groupsWrap.style.flexDirection = 'column';
      groupsWrap.style.gap = '6px';

      spotGroups.forEach((g) => {
        const gDetails = document.createElement('details');
        gDetails.dataset.spotType = g.type;
        gDetails.style.borderRadius = '8px';
        gDetails.style.border = '1px solid rgba(148, 163, 184, 0.18)';
        gDetails.style.background = 'rgba(2, 6, 23, 0.35)';
        gDetails.style.overflow = 'hidden';

        const gSummary = document.createElement('summary');
        gSummary.style.cursor = 'pointer';
        gSummary.style.padding = '8px 12px';
        gSummary.style.fontSize = '13px';
        gSummary.style.fontWeight = '600';
        gSummary.textContent = `${g.label}（${g.items.length}件）`;
        gDetails.appendChild(gSummary);

        const gBody = document.createElement('div');
        gBody.style.padding = '8px 12px 12px';
        gBody.style.borderTop = '1px solid rgba(148, 163, 184, 0.12)';
        gBody.style.display = 'flex';
        gBody.style.flexDirection = 'column';
        gBody.style.gap = '10px';

        g.items.forEach((s) => {
          const spotBox = document.createElement('div');

          const title = document.createElement('div');
          title.style.fontSize = '13px';
          title.style.fontWeight = '600';
          title.textContent = s.name;
          spotBox.appendChild(title);

          if (s.memo) {
            const memo = document.createElement('div');
            memo.style.fontSize = '12px';
            memo.style.color = '#94a3b8';
            memo.style.marginTop = '2px';
            memo.textContent = s.memo;
            spotBox.appendChild(memo);
          }

          const sPhotos = dedupePhotoList(s.photos);
          if (sPhotos.length) {
            const grid = createCompactPhotoGrid(sPhotos, s.name, 52, 72);
            grid.style.marginTop = '6px';
            spotBox.appendChild(grid);
          }

          gBody.appendChild(spotBox);
        });

        gDetails.appendChild(gBody);
        groupsWrap.appendChild(gDetails);
      });

      body.appendChild(groupsWrap);
    }

    const baseUnlinked = vPhotos.filter((p) => !p.spot_id);
    const orphanCityPhotos =
      idx === visits.length - 1
        ? dedupePhotoList(city?.photos).filter((p) => !p.spot_id && !p.visit_id)
        : [];
    const unlinkedPhotos = dedupePhotoList([...baseUnlinked, ...orphanCityPhotos]);

    const memoText = String(v.summary || '').trim();
    if (memoText) {
      const memoBox = document.createElement('div');
      memoBox.className = 'city-visit-memo';
      memoBox.style.marginTop = spotGroups.length ? '14px' : '0';
      memoBox.style.marginBottom = unlinkedPhotos.length ? '12px' : '0';

      const memoLabel = document.createElement('span');
      memoLabel.className = 'city-visit-memo-label';
      memoLabel.textContent = 'VISIT MEMO';

      const memoBody = document.createElement('p');
      memoBody.style.margin = '0';
      memoBody.textContent = memoText;

      memoBox.appendChild(memoLabel);
      memoBox.appendChild(memoBody);
      body.appendChild(memoBox);
    }

    if (unlinkedPhotos.length) {
      const label = document.createElement('div');
      label.className = 'section-title city-unlinked-photos-title';
      label.textContent = 'CITY PHOTOS';
      body.appendChild(label);

      const grid = createCompactPhotoGrid(unlinkedPhotos, city.city_name, 52, 72);
      grid.style.marginTop = '8px';
      body.appendChild(grid);
    }

    details.appendChild(body);
    list.appendChild(details);
  });

  wrap.appendChild(list);
}

function openRequestedVisitFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const targetVisitId = params.get('visit') || params.get('visit_id');
  const targetVisitIndex = params.get('visit_index');
  const shouldOpen = params.get('open_visit') === '1' || Boolean(targetVisitId || targetVisitIndex !== null);

  if (!shouldOpen) return;

  const wrap = document.getElementById('city-visit-timeline');
  if (!wrap) return;

  let targetEl = null;
  if (targetVisitId) {
    targetEl = wrap.querySelector(`[data-visit-id="${CSS.escape(targetVisitId)}"]`);
  }
  if (!targetEl && targetVisitIndex !== null) {
    targetEl = wrap.querySelector(`[data-visit-index="${CSS.escape(targetVisitIndex)}"]`);
  }
  if (!targetEl) return;

  targetEl.open = true;
}

function syncEditLink(_city) {
  document.getElementById('btn-edit-city')?.remove();
}

function stopRefreshLoop(label = '更新') {
  if (refreshAbortController) {
    refreshAbortController.abort();
    refreshAbortController = null;
  }
  const refreshBtn = document.getElementById('btn-refresh-city');
  const icon = refreshBtn?.querySelector('i');
  const labelEl = refreshBtn?.querySelector('span');
  icon?.classList.remove('fa-spin');
  refreshBtn?.classList.remove('is-loading');
  if (refreshBtn) refreshBtn.disabled = false;
  if (labelEl) labelEl.textContent = label;
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runRefreshLoop() {
  const refreshBtn = document.getElementById('btn-refresh-city');
  if (!refreshBtn) return;

  if (refreshAbortController) {
    stopRefreshLoop('更新');
    setTimelineSyncStatus('中断しました', 'done');
    window.setTimeout(() => {
      if (!refreshAbortController) setTimelineSyncStatus('', 'done');
    }, 1200);
    return;
  }

  const controller = new AbortController();
  refreshAbortController = controller;

  const icon = refreshBtn.querySelector('i');
  const labelEl = refreshBtn.querySelector('span');
  const beforeSignature = lastRenderedSignature;

  refreshBtn.classList.add('is-loading');
  icon?.classList.add('fa-spin');
  if (labelEl) labelEl.textContent = '中断';
  setTimelineSyncStatus('読み込み中...', 'loading');

  const maxAttempts = 5;
  const delaysMs = [2000, 3500, 5000, 7000];
  let updated = false;

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (controller.signal.aborted) break;

      setTimelineSyncStatus(
        attempt === 1 ? '読み込み中...' : `反映待ち (${attempt}/${maxAttempts})...`,
        'loading'
      );

      const latestData = await loadTravelData('../data.json', {
        forceRefresh: true
      });
      if (controller.signal.aborted) break;

      if (latestData) {
        renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: false });
        if (lastRenderedSignature && lastRenderedSignature !== beforeSignature) {
          updated = true;
          break;
        }
      }

      if (attempt < maxAttempts) {
        await sleepAbortable(delaysMs[attempt - 1] ?? 5000, controller.signal);
      }
    }

    if (controller.signal.aborted) return;

    if (updated) {
      setTimelineSyncStatus('更新完了', 'done');
      stopRefreshLoop('更新完了');
    } else {
      setTimelineSyncStatus('まだ反映されません（時間をおいて再試行）', 'error');
      stopRefreshLoop('更新');
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      setTimelineSyncStatus('更新失敗', 'error');
      stopRefreshLoop('更新');
    }
  } finally {
    refreshAbortController = null;
    window.setTimeout(() => {
      if (!refreshAbortController) setTimelineSyncStatus('', 'done');
      const currentLabel = refreshBtn.querySelector('span');
      if (!refreshAbortController && currentLabel?.textContent === '更新完了') {
        currentLabel.textContent = '更新';
      }
    }, 1800);
  }
}

function consumePendingSyncForCity(city) {
  if (hasCheckedPendingSync || !city) return false;
  hasCheckedPendingSync = true;
  try {
    const raw = sessionStorage.getItem(PENDING_SYNC_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const savedAt = Number(parsed?.savedAt || 0);
    const pendingCityId = String(parsed?.cityId || '').trim();
    const pendingCityKey = String(parsed?.cityKey || '').trim();
    if (!savedAt || (!pendingCityId && !pendingCityKey)) return false;
    if (Date.now() - savedAt > PENDING_SYNC_TTL_MS) {
      sessionStorage.removeItem(PENDING_SYNC_KEY);
      return false;
    }
    const cityIdMatch = pendingCityId && String(city.city_id || '').trim() === pendingCityId;
    const cityKeyMatch = pendingCityKey && getCityDedupKey(city) === pendingCityKey;
    if (cityIdMatch || cityKeyMatch) {
      sessionStorage.removeItem(PENDING_SYNC_KEY);
      return true;
    }
  } catch (_) { }
  return false;
}

function consumeForceRefreshFlag() {
  try {
    const force = sessionStorage.getItem('voyage_force_refresh') === '1';
    if (force) {
      sessionStorage.removeItem('voyage_force_refresh');
    }
    return force;
  } catch (_) {
    return false;
  }
}

function bindCityActions() {
  if (isBoundActions) return;
  isBoundActions = true;

  const refreshBtn = document.getElementById('btn-refresh-city');
  refreshBtn?.addEventListener('click', () => {
    void runRefreshLoop();
  });

  bindDeleteActions({
    getCurrentCity: () => currentCity,
    getPendingTarget: () => pendingDeleteTarget,
    setPendingTarget: (next) => {
      pendingDeleteTarget = next;
    },
    onVisitDeleted: (target) => {
      const targetIndex = target.visit?._originalIndex;
      currentVisits = currentVisits.filter((v, i) =>
        typeof targetIndex === 'number' ? v._originalIndex !== targetIndex : i !== target.displayIndex
      );
      if (currentCity) {
        currentCity.visits = currentVisits;
      }
      clearTravelDataMemoryCache();
      try {
        sessionStorage.setItem('voyage_force_refresh', '1');
      } catch (_) { }
      lastRenderedSignature = '';
      document.getElementById('city-visits').textContent = `${currentVisits.length}回`;
      document.getElementById('city-photo-count').textContent = `${countUniqueCityPhotos(currentCity, currentVisits)}枚`;
      renderVisitTimeline(currentCity, currentVisits);
    },
    onCityDeleted: () => {
      clearTravelDataMemoryCache();
      try {
        sessionStorage.setItem('voyage_force_refresh', '1');
      } catch (_) { }
      window.location.href = '../index.html';
    }
  });
}

function renderCityData(travelData, { preserveOpenVisits = false, skipIfUnchanged = false } = {}) {
  const params = new URLSearchParams(window.location.search);
  const idParam = params.get('id');
  const keyParam = params.get('key');

  const cities = travelData?.cities || [];
  const city =
    cities.find((c) => keyParam && getCityDedupKey(c) === keyParam) ||
    cities.find((c) => idParam && c.city_id === idParam) ||
    cities[0];

  if (!city) {
    document.getElementById('city-name').textContent = '都市データが見つかりません';
    return 0;
  }

  const visits = getSortedVisits(city);
  const nextSignature = buildCitySignature(city, visits);
  const photoCount = countUniqueCityPhotos(city, visits);

  if (skipIfUnchanged && nextSignature && nextSignature === lastRenderedSignature) {
    return photoCount;
  }

  const openVisitKeys = new Set();
  const openSpotTypeKeys = new Set();
  if (preserveOpenVisits) {
    document.querySelectorAll('#city-visit-timeline > div > details[open]').forEach((el) => {
      const k = el.dataset.visitId || el.dataset.visitIndex;
      if (k) openVisitKeys.add(k);
      el.querySelectorAll('details[data-spot-type][open]').forEach((sub) => {
        const st = sub.dataset.spotType;
        if (k && st) openSpotTypeKeys.add(`${k}::${st}`);
      });
    });
  }

  const country = (travelData?.countries || []).find((c) => c.country_code === city.country_code) || null;

  currentCity = city;
  currentVisits = visits;
  lastRenderedSignature = nextSignature;
  syncCityHeaderActions(city, country);
  syncEditLink(city);
  bindCityActions();

  const visitCount = visits.length > 0 ? visits.length : Number(city.visit_count) || 0;

  const countryEn = country?.country_name_en || city.country_code || '';
  const stateEn = formatStateLabelEn(city, country);
  const badgeParts = [country?.region, countryEn, stateEn].filter(Boolean);

  document.title = `${city.city_name} - Voyage Log`;
  document.getElementById('city-country-badge').textContent = badgeParts.length
    ? badgeParts.join(' / ')
    : city.country_code;
  document.getElementById('city-name').textContent = city.city_name;
  document.getElementById('city-sub-en').textContent = city.city_name_en || '';
  document.getElementById('city-coords').textContent = `${Number(city.lat).toFixed(4)}° N, ${Number(city.lng).toFixed(4)}° E`;
  document.getElementById('city-visits').textContent = `${visitCount}回`;
  document.getElementById('city-photo-count').textContent = `${photoCount}枚`;

  hideSummaryMetaLines();

  renderVisitTimeline(city, visits);
  renderSpots(city.spots || []);
  renderPhotos(city.photos || []);

  if (preserveOpenVisits && (openVisitKeys.size || openSpotTypeKeys.size)) {
    document.querySelectorAll('#city-visit-timeline > div > details').forEach((el) => {
      const k = el.dataset.visitId || el.dataset.visitIndex;
      if (k && openVisitKeys.has(k)) el.open = true;
      el.querySelectorAll('details[data-spot-type]').forEach((sub) => {
        const st = sub.dataset.spotType;
        if (k && st && openSpotTypeKeys.has(`${k}::${st}`)) sub.open = true;
      });
    });
  } else {
    openRequestedVisitFromUrl();
  }

  if (activeSyncStatus) {
    setTimelineSyncStatus(activeSyncStatus.text, activeSyncStatus.state);
  }

  return photoCount;
}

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

async function init() {
  const forceOnInit = consumeForceRefreshFlag();
  if (forceOnInit) {
    clearTravelDataMemoryCache();
  }

  isSyncingData = true;
  const travelData = await loadTravelData('../data.json', {
    forceRefresh: forceOnInit,
    onBackgroundUpdate: (latestData) => {
      isSyncingData = false;
      if (latestData) {
        renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: true });
      }
      if (!refreshAbortController) {
        setTimelineSyncStatus('', 'done');
      }
    }
  });
  renderCityData(travelData);
  mountBackToTopButton(100);

  if (consumePendingSyncForCity(currentCity) && !refreshAbortController) {
    void runRefreshLoop();
    return;
  }

  if (isSyncingData && !refreshAbortController) {
    setTimelineSyncStatus('読み込み中...', 'loading');
  }
}

window.addEventListener('pageshow', () => {
  if (refreshAbortController) return;
  const force = consumeForceRefreshFlag();
  if (!force) return;

  isSyncingData = true;
  setTimelineSyncStatus('読み込み中...', 'loading');
  clearTravelDataMemoryCache();
  void loadTravelData('../data.json', {
    forceRefresh: true
  })
    .then((latestData) => {
      isSyncingData = false;
      if (latestData) {
        renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: true });
      }
      if (!refreshAbortController) {
        setTimelineSyncStatus('', 'done');
      }
    })
    .catch((err) => {
      console.warn('[city] pageshow 再取得に失敗:', err);
      isSyncingData = false;
      if (!refreshAbortController) {
        setTimelineSyncStatus('更新失敗', 'error');
        window.setTimeout(() => {
          if (!refreshAbortController) setTimelineSyncStatus('', 'done');
        }, 1800);
      }
    });
});

init();