import { loadTravelData, getCityDedupKey } from './travel-data.js';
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

const lightbox = initLightbox();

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

function hideSummaryMetaLines() {
  ['city-visit-dates', 'city-companions', 'city-highlights'].forEach((id) => {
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

function createCompactPhotoGrid(photos, fallbackAlt, thumbHeight = 72, minWidth = 96) {
  const grid = document.createElement('div');
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${minWidth}px, 1fr))`;
  grid.style.gap = '8px';

  (photos || []).forEach((p) => {
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.style.margin = '0';
    card.style.cursor = 'pointer';
    card.style.overflow = 'hidden';
    card.style.borderRadius = '8px';

    const img = document.createElement('img');
    img.src = p.url;
    img.alt = p.caption || fallbackAlt || '';
    img.loading = 'lazy';
    img.style.width = '100%';
    img.style.height = `${thumbHeight}px`;
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    card.appendChild(img);

    if (p.caption) {
      const cap = document.createElement('div');
      cap.className = 'photo-caption';
      cap.textContent = p.caption;
      cap.style.fontSize = '11px';
      cap.style.padding = '3px 6px';
      cap.style.whiteSpace = 'nowrap';
      cap.style.overflow = 'hidden';
      cap.style.textOverflow = 'ellipsis';
      card.appendChild(cap);
    }

    card.onclick = () => lightbox.open(p.url, p.caption || '');
    grid.appendChild(card);
  });

  return grid;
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
    const vPhotos = Array.isArray(v.photos) ? v.photos : [];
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

    if (companions.length) {
      const compRow = document.createElement('div');
      compRow.style.display = 'flex';
      compRow.style.alignItems = 'center';
      compRow.style.gap = '6px';
      compRow.style.flexWrap = 'wrap';

      const label = document.createElement('span');
      label.textContent = '同行者';
      label.style.fontSize = '11px';
      label.style.color = '#94a3b8';
      compRow.appendChild(label);

      companions.forEach((name) => {
        const tag = document.createElement('span');
        tag.textContent = name;
        tag.style.fontSize = '12px';
        tag.style.padding = '2px 9px';
        tag.style.borderRadius = '6px';
        tag.style.background = 'rgba(79, 119, 93, 0.18)';
        tag.style.border = '1px solid rgba(79, 119, 93, 0.35)';
        compRow.appendChild(tag);
      });
      body.appendChild(compRow);
    }

    if (v.summary) {
      const p = document.createElement('p');
      p.className = 'meta-item';
      p.style.margin = '8px 0 0';
      p.textContent = v.summary;
      body.appendChild(p);
    }

    // 種別ごとの開閉（世界遺産（〇件）、観光スポット（〇件）…）
    if (spotGroups.length) {
      const groupsWrap = document.createElement('div');
      groupsWrap.style.marginTop = '12px';
      groupsWrap.style.display = 'flex';
      groupsWrap.style.flexDirection = 'column';
      groupsWrap.style.gap = '6px';

      spotGroups.forEach((g) => {
        const gDetails = document.createElement('details');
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

          const sPhotos = Array.isArray(s.photos) ? s.photos : [];
          if (sPhotos.length) {
            const grid = createCompactPhotoGrid(sPhotos, s.name, 72, 96);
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

      const grid = createCompactPhotoGrid(unlinkedPhotos, city.city_name, 72, 96);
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

async function init() {
  const travelData = await loadTravelData('../data.json');
  const params = new URLSearchParams(window.location.search);
  const idParam = params.get('id');
  const keyParam = params.get('key');

  const cities = travelData.cities || [];
  const city =
    cities.find((c) => keyParam && getCityDedupKey(c) === keyParam) ||
    cities.find((c) => idParam && c.city_id === idParam) ||
    cities[0];

  if (!city) {
    document.getElementById('city-name').textContent = '都市データが見つかりません';
    return;
  }

  const visits = getSortedVisits(city);
  const visitCount = visits.length > 0 ? visits.length : Number(city.visit_count) || 0;
  const datedVisits = visits.filter((v) => parseVisitSortKey(v?.visit_start || v?.taken_at || v?.visit_end) !== Number.POSITIVE_INFINITY);
  const latestVisit = datedVisits[datedVisits.length - 1] || visits[visits.length - 1];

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
  document.getElementById('city-photo-count').textContent = `${(city.photos || []).length}枚`;

  hideSummaryMetaLines();
  document.getElementById('city-summary').textContent = latestVisit?.summary || city.summary || '';

  renderVisitTimeline(city, visits);
  renderSpots(city.spots || []);
  renderPhotos(city.photos || []);
  openRequestedVisitFromUrl();
}

init();