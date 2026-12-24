import { loadTravelData, getCityDedupKey, GAS_API_URL } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';

const SPOT_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  cafe: 'カフェ',
  goods: '雑貨'
};

const SOLO_WORDS = new Set(['ひとり', '一人', 'ひとり旅', '一人旅', 'ソロ']);
const STATE_LABEL_COUNTRIES = new Set(['US', 'CA', 'AU', 'DE']);
const AUTO_RELOAD_ONCE_KEY = 'voyage_auto_reloaded_once';
const INITIAL_PHOTO_LIMIT = 8;

const lightbox = initLightbox();

let currentCity = null;
let currentVisits = [];
let pendingDeleteTarget = null; // { type: 'city' } | { type: 'visit', visit, displayIndex, element }
let isBoundActions = false;
let lastRenderedSignature = '';

// Google Drive 側の同時リクエスト制限 (429 / failed) を抑えるための共有キュー
const MAX_CONCURRENT_IMG_LOADS = 2;
const photoLoadQueue = [];
let activeImgLoads = 0;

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
      window.setTimeout(drainPhotoLoadQueue, 60);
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

  // YYYY-MM-DD / YYYY/MM/DD はタイムゾーン補正なしでそのまま使う
  const ymdMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymdMatch) {
    const yyyy = ymdMatch[1];
    const mm = String(Number(ymdMatch[2])).padStart(2, '0');
    const dd = String(Number(ymdMatch[3])).padStart(2, '0');
    return `${yyyy}/${mm}/${dd}`;
  }

  // YYYY-MM / YYYY/MM
  const ymMatch = str.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    const yyyy = ymMatch[1];
    const mm = String(Number(ymMatch[2])).padStart(2, '0');
    return `${yyyy}/${mm}`;
  }

  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;

  // SheetsのDateシリアライズはUTC基準でズレることがあるためJST(+9h)で補正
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

function getPhotoDedupKey(item) {
  if (!item) return '';
  const photo = typeof item === 'string' ? { url: item } : item;
  const url = String(photo.url || '').trim();
  if (!url) return '';
  const driveMatch = url.match(/lh3\.googleusercontent\.com\/d\/([^/?#]+)/i);
  if (driveMatch) return `gdrive:${driveMatch[1]}`;
  const thumbMatch = url.match(/drive\.google\.com\/thumbnail\?.*[?&]id=([^&]+)/i);
  if (thumbMatch) return `gdrive:${thumbMatch[1]}`;
  return `url:${url}`;
}

function dedupePhotoList(photos) {
  const seen = new Set();
  const out = [];
  (photos || []).forEach((item) => {
    if (!item) return;
    const photo = typeof item === 'string' ? { url: item, caption: '' } : item;
    const url = String(photo.url || '').trim();
    const key = getPhotoDedupKey({ ...photo, url });
    if (!url || !key || seen.has(key)) return;
    seen.add(key);
    out.push({ ...photo, url });
  });
  return out;
}

function countUniqueCityPhotos(city, visits) {
  const keys = new Set();
  const addPhotos = (list) => {
    (list || []).forEach((p) => {
      const k = getPhotoDedupKey(p);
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

function groupSpotsByType(spots) {
  const map = new Map();
  (spots || []).forEach((s) => {
    const type = s?.type || 'landmark';
    if (!map.has(type)) {
      map.set(type, {
        type,
        label: SPOT_LABELS[type] || type,
        items: []
      });
    }
    map.get(type).items.push(s);
  });
  return Array.from(map.values());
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

    const img = document.createElement('img');
    img.alt = fallbackAlt || '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.style.width = '100%';
    img.style.height = `${thumbHeight}px`;
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    img.style.background = 'rgba(30, 41, 59, 0.7)';

    const candidates = buildRetryPhotoUrls(p.url);
    const backoffMs = [1500, 3500, 7000, 12000];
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
            const wait = backoffMs[attempt] + Math.floor(Math.random() * 500);
            attempt += 1;
            img.removeAttribute('src');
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

function createCompactPhotoGrid(photos, fallbackAlt, thumbHeight = 52, minWidth = 72) {
  const uniquePhotos = dedupePhotoList(photos);
  const wrapper = document.createElement('div');

  const grid = document.createElement('div');
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${minWidth}px, 1fr))`;
  grid.style.gap = '6px';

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

    let expanded = false;
    let extraCards = [];

    toggleBtn.addEventListener('click', () => {
      if (!expanded) {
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
        toggleBtn.textContent = '閉じる';
      } else {
        extraCards.forEach((el) => {
          el.style.display = 'none';
        });
        expanded = false;
        toggleBtn.textContent = `もっと見る（+${remainingPhotos.length}枚）`;
      }
    });

    wrapper.appendChild(toggleBtn);
  }

  return wrapper;
}

function renderPhotos(_photos) {
  const grid = document.getElementById('city-photos');
  if (!grid) return;
  grid.innerHTML = '';
  grid.style.display = 'none';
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

function openDeleteModal(target) {
  pendingDeleteTarget = target;
  const modal = document.getElementById('delete-confirm-modal');
  const titleEl = document.getElementById('delete-modal-title');
  const descEl = document.getElementById('delete-modal-desc');

  if (target?.type === 'visit') {
    const label = `#${target.displayIndex + 1}（${target.dateRange}）`;
    if (titleEl) titleEl.textContent = 'この訪問記録を削除しますか？';
    if (descEl) {
      descEl.textContent = `${currentCity?.city_name || ''}の記録 ${label} を削除します。\n削除すると元に戻せません。`;
    }
  } else {
    if (titleEl) titleEl.textContent = 'この記録を削除しますか？';
    if (descEl) {
      descEl.textContent = `「${currentCity?.city_name || ''}」の記録を削除します。\n削除すると元に戻せません。`;
    }
  }

  modal?.classList.remove('hidden');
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

    // ヘッダは「#番号・日付・同行者バッジだけ」に絞る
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

    // 開いた中身
    const body = document.createElement('div');
    body.style.padding = '10px 14px 14px';
    body.style.borderTop = '1px solid rgba(148, 163, 184, 0.14)';

    // 各訪問記録の編集・削除ボタン（開いたエリアの右上）
    const actionRow = document.createElement('div');
    actionRow.className = 'visit-detail-actions';
    actionRow.style.display = 'flex';
    actionRow.style.justifyContent = 'flex-end';
    actionRow.style.gap = '6px';
    actionRow.style.marginBottom = '10px';

    const editLink = document.createElement('a');
    editLink.href = buildVisitEditUrl(city, v, originalIndex);
    editLink.className = 'btn-icon-action';
    editLink.style.padding = '5px 10px';
    editLink.style.fontSize = '12px';
    editLink.innerHTML = '<i class="fa-regular fa-pen-to-square" aria-hidden="true"></i><span>編集</span>';

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn-icon-action is-danger';
    deleteBtn.style.padding = '5px 10px';
    deleteBtn.style.fontSize = '12px';
    deleteBtn.innerHTML = '<i class="fa-regular fa-trash-can" aria-hidden="true"></i><span>削除</span>';
    deleteBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDeleteModal({
        type: 'visit',
        visit: v,
        displayIndex: idx,
        dateRange,
        element: details
      });
    });

    actionRow.appendChild(editLink);
    actionRow.appendChild(deleteBtn);
    body.appendChild(actionRow);

    if (v.summary) {
      const p = document.createElement('p');
      p.className = 'meta-item';
      p.style.margin = '0';
      p.style.fontSize = '13px';
      p.textContent = v.summary;
      body.appendChild(p);
    }

    // 種別ごとの開閉（世界遺産（〇件）、観光スポット（〇件）…）
    if (spotGroups.length) {
      const groupsWrap = document.createElement('div');
      groupsWrap.style.marginTop = v.summary ? '12px' : '0';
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

    // スポット未紐づけの回写真があれば下にまとめて表示
    const unlinkedPhotos = vPhotos.filter((p) => !p.spot_id);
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
  requestAnimationFrame(() => {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function syncEditLink(city) {
  const editLink = document.getElementById('btn-edit-city');
  if (!editLink || !city) return;

  const nextParams = new URLSearchParams();
  nextParams.set('mode', 'edit');
  if (city.city_id) nextParams.set('id', String(city.city_id));
  const key = getCityDedupKey(city);
  if (key) nextParams.set('key', key);
  editLink.href = `add.html?${nextParams.toString()}`;
}

function getApiEndpoint() {
  const globalCfg = window.VOYAGE_CONFIG || window.APP_CONFIG || {};
  return String(
    globalCfg.apiUrl ||
      globalCfg.GAS_WEB_APP_URL ||
      document.querySelector('meta[name="voyage-api-url"]')?.getAttribute('content') ||
      GAS_API_URL ||
      ''
  ).trim();
}

async function requestDelete(target) {
  const endpoint = getApiEndpoint();
  const isVisit = target?.type === 'visit';
  const payload = isVisit
    ? {
        action: 'deleteVisit',
        city_id: currentCity?.city_id || '',
        city_key: getCityDedupKey(currentCity || {}),
        visit_id: target.visit?.visit_id || target.visit?.id || '',
        visit_index: target.visit?._originalIndex ?? target.displayIndex
      }
    : {
        action: 'deleteCity',
        city_id: currentCity?.city_id || '',
        city_key: getCityDedupKey(currentCity || {}),
        country_code: currentCity?.country_code || '',
        city_name: currentCity?.city_name || ''
      };

  if (!endpoint) {
    throw new Error('削除APIのURLが設定されていません。GAS側のエンドポイントを接続してください。');
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`削除リクエストに失敗しました（HTTP ${res.status}）`);
  }

  const data = await res.json().catch(() => ({}));
  if (data && data.ok === false) {
    throw new Error(data.error || '削除処理に失敗しました。');
  }
}

function bindCityActions() {
  if (isBoundActions) return;
  isBoundActions = true;

  const modal = document.getElementById('delete-confirm-modal');
  const descEl = document.getElementById('delete-modal-desc');
  const confirmBtn = document.getElementById('btn-confirm-delete');
  const cityDeleteBtn = document.getElementById('btn-delete-city');

  cityDeleteBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    openDeleteModal({ type: 'city' });
  });

  if (!confirmBtn) return;

  confirmBtn.addEventListener('click', async () => {
    const target = pendingDeleteTarget || { type: 'city' };
    const defaultHtml = confirmBtn.innerHTML;
    confirmBtn.disabled = true;
    confirmBtn.textContent = '削除中...';

    try {
      await requestDelete(target);
      modal?.classList.add('hidden');

      if (target.type === 'visit') {
        const targetIndex = target.visit?._originalIndex;
        currentVisits = currentVisits.filter((v, i) =>
          typeof targetIndex === 'number' ? v._originalIndex !== targetIndex : i !== target.displayIndex
        );
        currentCity.visits = currentVisits;
        lastRenderedSignature = '';
        document.getElementById('city-visits').textContent = `${currentVisits.length}回`;
        document.getElementById('city-photo-count').textContent = `${countUniqueCityPhotos(currentCity, currentVisits)}枚`;
        renderVisitTimeline(currentCity, currentVisits);
        pendingDeleteTarget = null;
      } else {
        try {
          sessionStorage.setItem('voyage_force_refresh', '1');
        } catch (_) {}
        window.location.href = '../index.html';
      }
    } catch (err) {
      console.error('記録の削除失敗:', err);
      if (descEl) {
        descEl.textContent = err?.message || '削除に失敗しました。時間をおいて再度お試しください。';
      }
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = defaultHtml;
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

  currentCity = city;
  currentVisits = visits;
  lastRenderedSignature = nextSignature;
  syncEditLink(city);
  bindCityActions();

  const visitCount = visits.length > 0 ? visits.length : Number(city.visit_count) || 0;

  const country = (travelData.countries || []).find((c) => c.country_code === city.country_code);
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

  return photoCount;
}

async function init() {
  let hadForceFlag = false;
  try {
    hadForceFlag = Boolean(
      sessionStorage.getItem('voyage_force_refresh') ||
        sessionStorage.getItem('voyage_force_refresh_city')
    );
  } catch (_) {}

  const travelData = await loadTravelData('../data.json', {
    forceRefresh: hadForceFlag,
    onBackgroundUpdate: (latestData) => {
      if (hadForceFlag) return;

      const params = new URLSearchParams(window.location.search);
      const idParam = params.get('id');
      const keyParam = params.get('key');
      const cities = latestData?.cities || [];
      const nextCity =
        cities.find((c) => keyParam && getCityDedupKey(c) === keyParam) ||
        cities.find((c) => idParam && c.city_id === idParam) ||
        cities[0];

      if (!nextCity) return;

      const currentCards = document.querySelectorAll('#city-visit-timeline .photo-card').length;
      const currentButtons = document.querySelectorAll('#city-visit-timeline button').length;
      const nextCount = countUniqueCityPhotos(nextCity, getSortedVisits(nextCity));

      // すでにボタン付きで描画されているときに、少ないデータで上書きして消えるのを防ぐ
      if (currentButtons > 0 && currentCards > 0 && nextCount < currentCards) return;

      // 最新データで枚数が増えた／ボタンがまだ無いときは署名判定をリセットして再描画
      if (nextCount > currentCards || currentButtons === 0) {
        lastRenderedSignature = '';
      }

      renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: true });
    }
  });
  renderCityData(travelData);

  // 初回描画直後に「写真が多いのにボタンがない」状態なら1回だけ再描画
  window.setTimeout(() => {
    const cards = document.querySelectorAll('#city-visit-timeline .photo-card').length;
    const buttons = document.querySelectorAll('#city-visit-timeline button').length;
    if (cards > INITIAL_PHOTO_LIMIT && buttons === 0 && currentCity) {
      lastRenderedSignature = '';
      renderCityData(
        { cities: [currentCity], countries: travelData?.countries || [] },
        { preserveOpenVisits: true, skipIfUnchanged: false }
      );
    }
  }, 350);

  if (hadForceFlag) {
    try {
      sessionStorage.removeItem('voyage_force_refresh');
      sessionStorage.removeItem('voyage_force_refresh_city');

      // 編集から戻った直後に画像が欠ける対策として、1回だけフルリロード（無限ループ防止）
      if (!sessionStorage.getItem(AUTO_RELOAD_ONCE_KEY)) {
        sessionStorage.setItem(AUTO_RELOAD_ONCE_KEY, '1');
        window.location.replace(window.location.href);
        return;
      }
      sessionStorage.removeItem(AUTO_RELOAD_ONCE_KEY);
    } catch (_) {}
  } else {
    try {
      sessionStorage.removeItem(AUTO_RELOAD_ONCE_KEY);
    } catch (_) {}
  }
}

window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    void loadTravelData('../data.json', {
      forceRefresh: true,
      onBackgroundUpdate: (latestData) => {
        renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: true });
      }
    }).then((latestData) => {
      if (latestData) {
        renderCityData(latestData, { preserveOpenVisits: true, skipIfUnchanged: true });
      }
    });
  }
});

init();