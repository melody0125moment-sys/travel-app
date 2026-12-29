import { STAY_GAP_DAYS, getCityDedupKey, getUniqueCountryCities } from './travel-data.js';
import { renderCountryPanel } from './side-panel-country.js';
import { renderCityPanel } from './side-panel-city.js';

export const STATE_LABEL_COUNTRIES = new Set(['US', 'CA', 'AU', 'DE']);
export const VISIT_HELP_TEXT = `前回から${STAY_GAP_DAYS}日以内は同一滞在、<br>${STAY_GAP_DAYS}日以上空くと別滞在としてカウント`;

export function formatStateLabel(place) {
  const cc = String(place?.country_code || '').toUpperCase();
  if (!STATE_LABEL_COUNTRIES.has(cc)) return '';
  const ja = String(place?.state || '').trim();
  const en = String(place?.state_en || '').trim();
  if (ja && en && ja !== en) return `${ja} (${en})`;
  return ja || en;
}

export function formatStateLabelEn(place) {
  const cc = String(place?.country_code || '').toUpperCase();
  if (!STATE_LABEL_COUNTRIES.has(cc)) return '';
  return String(place?.state_en || place?.state || '').trim();
}

export function isIslandPlace(place) {
  const kind = String(place?.place_type || '').trim().toLowerCase();
  if (kind === 'island' || kind === '島') return true;
  const text = `${place?.city_name || ''} ${place?.city_name_en || ''}`.trim();
  return /島$|諸島$|列島$|\bislands?\b|\barchipelago\b/i.test(text);
}

export function isUnvisitedPlace(city) {
  const hasVisits = Array.isArray(city?.visits) && city.visits.length > 0;
  return !city?.city_id && !hasVisits && Number(city?.visit_count || 0) === 0;
}

export function formatVisitDateJp(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  const match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCFullYear()}年${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日`;
}

function parseVisitSortKey(raw) {
  if (!raw) return Number.POSITIVE_INFINITY;
  const str = String(raw).trim();
  const match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const time = Date.parse(str);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

export function extractCityVisits(city) {
  const cityName = city?.city_name || city?.city_name_en || '';
  const cityId = city?.city_id || '';
  const cityKey = getCityDedupKey(city);
  const rawVisits = Array.isArray(city?.visits) ? city.visits : [];
  if (rawVisits.length) {
    return rawVisits.map((v, idx) => ({
      ...v,
      city_name: v?.city_name || cityName,
      city_id: cityId,
      city_key: cityKey,
      visit_id: v?.visit_id || v?.id || '',
      visit_index: idx
    }));
  }
  if (city?.visit_dates || city?.companions) {
    const parts = String(city.visit_dates || '').split(/[〜～~]/);
    return [{
      city_name: cityName, city_id: cityId, city_key: cityKey, visit_id: '', visit_index: 0,
      visit_start: (parts[0] || '').trim(), visit_end: (parts[1] || '').trim(), companions: city.companions || ''
    }];
  }
  return [];
}

const sortVisits = (list) =>
  list.sort((a, b) => {
    const ka = parseVisitSortKey(a?.visit_start || a?.taken_at || a?.visit_end);
    const kb = parseVisitSortKey(b?.visit_start || b?.taken_at || b?.visit_end);
    return ka !== kb ? ka - kb : String(a?.city_name || '').localeCompare(String(b?.city_name || ''), 'ja');
  });

export const getSortedCityVisits = (city) => sortVisits(extractCityVisits(city));
export const getSortedCountryVisits = (countryCities) =>
  sortVisits((countryCities || []).flatMap((city) => extractCityVisits(city)));

export function getPanelRoot() {
  const nameEl = document.getElementById('country-name');
  return document.getElementById('side-panel') || nameEl?.closest('aside, section, .side-panel, [class*="panel"]') || nameEl?.parentElement;
}

export function applyCompactButtonStyle(el) {
  if (!el) return;
  Object.assign(el.style, {
    padding: '6px 12px', fontSize: '12px', lineHeight: '1.3', borderRadius: '999px', whiteSpace: 'nowrap'
  });
}

export function applyBadgeSpacing(badgeEl) {
  if (!badgeEl) return;
  badgeEl.style.display = 'inline-flex';
  badgeEl.style.alignItems = 'center';
  badgeEl.style.marginBottom = '12px';
}

export function hideStatCards() {
  const panelRoot = getPanelRoot();
  [document.getElementById('country-city-count'), document.getElementById('country-photo-count')].forEach((el) => {
    if (!el) return;
    let cur = el.parentElement;
    let target = el;
    while (cur && cur !== panelRoot && cur !== document.body) {
      if (cur.querySelector('#country-name, #country-memo, #country-city-list, #country-photos')) break;
      target = cur;
      cur = cur.parentElement;
    }
    target.style.display = 'none';
  });
}

export function findSectionHeading(targetEl) {
  if (!targetEl) return null;
  const panelRoot = getPanelRoot();
  const prev = targetEl.previousElementSibling;
  if (prev && prev !== panelRoot && prev.id !== 'country-name' && !prev.contains(document.getElementById('country-name'))) {
    return prev;
  }
  const parent = targetEl.parentElement;
  if (parent && parent !== panelRoot && !parent.contains(document.getElementById('country-name'))) {
    const heading = parent.querySelector('h2, h3, h4, .section-title, [class*="heading"]');
    if (heading && heading.id !== 'country-name') return heading;
  }
  return null;
}

export function setPhotosSectionVisible(visible, text = 'ALL COUNTRY PHOTOS', count = 0) {
  const grid = document.getElementById('country-photos');
  const heading = document.getElementById('country-photos-title') || (grid ? findSectionHeading(grid) : null);
  if (!visible) {
    if (grid) { grid.innerHTML = ''; grid.style.display = 'none'; }
    if (heading) heading.style.display = 'none';
    return;
  }
  if (grid) grid.style.display = '';
  if (heading) { heading.style.display = ''; heading.textContent = `${text} (${count}枚)`; }
}

export function closeVisitHelpPopover() {
  const pop = document.getElementById('city-visit-popover');
  const help = document.getElementById('city-visit-help');
  if (pop) pop.style.display = 'none';
  if (help) help.setAttribute('aria-expanded', 'false');
}

function positionVisitHelpPopover(row, help, pop) {
  if (!row || !help || !pop) return;
  const rowRect = row.getBoundingClientRect();
  const helpRect = help.getBoundingClientRect();
  Object.assign(pop.style, { left: '0', right: 'auto', width: 'max-content', maxWidth: `${Math.max(120, rowRect.width)}px`, top: 'calc(100% + 8px)', transform: 'none' });
  const popRect = pop.getBoundingClientRect();
  const helpCenterX = helpRect.left - rowRect.left + helpRect.width / 2;
  const clampedLeft = Math.max(0, Math.min(Math.max(0, rowRect.width - popRect.width), helpCenterX - popRect.width / 2));
  pop.style.left = `${clampedLeft}px`;
  const arrow = document.getElementById('city-visit-popover-arrow');
  if (arrow) {
    const updatedPopRect = pop.getBoundingClientRect();
    Object.assign(arrow.style, {
      left: `${Math.max(12, Math.min(updatedPopRect.width - 12, helpCenterX - (updatedPopRect.left - rowRect.left)))}px`,
      top: '-5px', transform: 'translateX(-50%) rotate(45deg)',
      borderLeft: '1px solid rgba(148, 163, 184, 0.35)', borderTop: '1px solid rgba(148, 163, 184, 0.35)',
      borderRight: 'none', borderBottom: 'none'
    });
  }
}

export function ensureVisitLabel() {
  const nameEl = document.getElementById('country-name');
  if (!nameEl?.parentElement) return null;
  let row = document.getElementById('city-title-row');
  if (!row) {
    row = document.createElement('div');
    row.id = 'city-title-row';
    nameEl.parentElement.insertBefore(row, nameEl);
    row.appendChild(nameEl);
  }
  Object.assign(row.style, { position: 'relative', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '4px', marginBottom: '12px' });

  let badge = document.getElementById('city-visit-label');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'city-visit-label';
    Object.assign(badge.style, {
      display: 'inline-flex', alignItems: 'center', padding: '2px 8px', borderRadius: '999px',
      fontSize: '11px', lineHeight: '1.3', background: 'rgba(148, 163, 184, 0.16)',
      border: '1px solid rgba(148, 163, 184, 0.28)', color: '#cbd5e1', whiteSpace: 'nowrap'
    });
    row.appendChild(badge);
  }

  let help = document.getElementById('city-visit-help');
  if (!help) {
    help = document.createElement('button');
    help.type = 'button';
    help.id = 'city-visit-help';
    help.textContent = 'i';
    help.setAttribute('aria-expanded', 'false');
    Object.assign(help.style, {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '18px', height: '18px',
      padding: '0', borderRadius: '999px', fontSize: '11px', fontWeight: '700', lineHeight: '1',
      cursor: 'pointer', background: 'rgba(148, 163, 184, 0.14)', border: '1px solid rgba(148, 163, 184, 0.35)', color: '#cbd5e1'
    });
    help.addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = document.getElementById('city-visit-popover');
      if (!pop) return;
      const nextOpen = pop.style.display !== 'block';
      pop.style.display = nextOpen ? 'block' : 'none';
      help.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      if (nextOpen) positionVisitHelpPopover(row, help, pop);
    });
    row.appendChild(help);
  } else {
    help.textContent = 'i';
  }

  let pop = document.getElementById('city-visit-popover');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'city-visit-popover';
    pop.role = 'tooltip';
    Object.assign(pop.style, {
      display: 'none', position: 'absolute', top: '50%', left: '0', right: 'auto', width: 'max-content', maxWidth: '100%',
      transform: 'translateY(-50%)', boxSizing: 'border-box', zIndex: '30', padding: '7px 11px', borderRadius: '10px',
      fontSize: '11px', lineHeight: '1.45', whiteSpace: 'normal', color: '#e2e8f0', background: '#0f172a',
      border: '1px solid rgba(148, 163, 184, 0.35)', boxShadow: '0 8px 24px rgba(2, 6, 23, 0.55)'
    });
    const arrow = document.createElement('span');
    arrow.id = 'city-visit-popover-arrow';
    Object.assign(arrow.style, {
      position: 'absolute', left: '-5px', top: '50%', transform: 'translateY(-50%) rotate(45deg)',
      width: '8px', height: '8px', background: '#0f172a',
      borderLeft: '1px solid rgba(148, 163, 184, 0.35)', borderBottom: '1px solid rgba(148, 163, 184, 0.35)'
    });
    const textEl = document.createElement('span');
    textEl.id = 'city-visit-popover-text';
    pop.append(arrow, textEl);
    row.appendChild(pop);
    document.addEventListener('click', (e) => { if (!row.contains(e.target)) closeVisitHelpPopover(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeVisitHelpPopover(); });
  }
  return badge;
}

export function setVisitHelpMessage(show, text) {
  const rowEl = document.getElementById('city-title-row');
  const helpEl = document.getElementById('city-visit-help');
  const popEl = document.getElementById('city-visit-popover');
  if (!helpEl) return;
  const plainText = String(text || '').replace(/<br\s*\/?>/gi, '');
  helpEl.style.display = show ? 'inline-flex' : 'none';
  helpEl.title = plainText;
  helpEl.setAttribute('aria-label', plainText);
  if (!popEl) return;
  let textEl = document.getElementById('city-visit-popover-text');
  if (!textEl) {
    textEl = document.createElement('span');
    textEl.id = 'city-visit-popover-text';
    popEl.appendChild(textEl);
  }
  const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  textEl.innerHTML = String(text || '').split(/<br\s*\/?>/i).map(escapeHtml).join('<br>');
  if (show && popEl.style.display === 'block') requestAnimationFrame(() => positionVisitHelpPopover(rowEl, helpEl, popEl));
  if (!show) closeVisitHelpPopover();
}

export function ensureCityActionBar() {
  const anchor = document.getElementById('country-region-badge') || document.getElementById('country-name');
  const parent = anchor?.parentElement;
  if (!parent) return null;
  let bar = document.getElementById('city-detail-action-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'city-detail-action-bar';
    Object.assign(bar.style, { display: 'flex', flexWrap: 'wrap', gap: '8px', margin: '0 0 16px' });
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.id = 'btn-back-to-country';
    backBtn.className = 'btn-ghost';
    backBtn.textContent = '国を見る';
    applyCompactButtonStyle(backBtn);
    bar.appendChild(backBtn);
  } else {
    bar.style.margin = '0 0 16px';
    document.getElementById('btn-city-detail-link')?.remove();
    applyCompactButtonStyle(document.getElementById('btn-back-to-country'));
  }

  let reloadBtn = document.getElementById('btn-reload-panel');
  if (!reloadBtn) {
    reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.id = 'btn-reload-panel';
    reloadBtn.className = 'btn-ghost';
    reloadBtn.textContent = '更新';
    reloadBtn.dataset.refreshing = '0';
    reloadBtn.addEventListener('click', async () => {
      if (reloadBtn.dataset.refreshing === '1') return;
      reloadBtn.dataset.refreshing = '1';
      const prevText = '更新';
      reloadBtn.disabled = true;
      reloadBtn.textContent = '更新中...';
      try {
        const mod = await import('./travel-data.js');
        mod.clearTravelDataMemoryCache();
        try {
          sessionStorage.setItem('voyage_force_refresh', '1');
        } catch (_) {}
        const fresh = await mod.loadTravelData('data.json', { forceRefresh: true });
        window.dispatchEvent(new CustomEvent('voyage:data-refreshed', { detail: fresh }));
        reloadBtn.textContent = '更新済み';
        window.setTimeout(() => {
          if (reloadBtn.dataset.refreshing !== '1') reloadBtn.textContent = prevText;
        }, 1200);
      } catch (err) {
        console.warn('[side-panel] 更新に失敗:', err);
        reloadBtn.textContent = '再試行';
        window.setTimeout(() => {
          if (reloadBtn.dataset.refreshing !== '1') reloadBtn.textContent = prevText;
        }, 2500);
      } finally {
        reloadBtn.disabled = false;
        reloadBtn.dataset.refreshing = '0';
      }
    });
    bar.appendChild(reloadBtn);
  }
  applyCompactButtonStyle(reloadBtn);

  if (bar.parentElement !== parent || bar.nextElementSibling !== anchor) parent.insertBefore(bar, anchor);
  return bar;
}

function ensureCityTimelineSection(placement = 'before-photos') {
  const cityListEl = document.getElementById('country-city-list');
  const memoEl = document.getElementById('country-memo');
  const photosGrid = document.getElementById('country-photos');
  const anchor = placement === 'after-cities' ? cityListEl?.nextElementSibling || photosGrid : photosGrid || memoEl;
  const parent = cityListEl?.parentElement || anchor?.parentElement || getPanelRoot();
  if (!parent) return null;
  let wrap = document.getElementById('city-panel-timeline');
  if (!wrap) {
    wrap = document.createElement('section');
    wrap.id = 'city-panel-timeline';
    Object.assign(wrap.style, { marginTop: '20px', userSelect: 'none', webkitUserSelect: 'none' });
  }
  if (placement === 'after-cities' && cityListEl?.parentElement === parent) {
    if (wrap.previousElementSibling !== cityListEl) cityListEl.insertAdjacentElement('afterend', wrap);
  } else if (anchor?.parentElement === parent) {
    if (wrap.nextElementSibling !== anchor) parent.insertBefore(wrap, anchor);
  } else if (wrap.parentElement !== parent) {
    parent.appendChild(wrap);
  }
  return wrap;
}

export function renderTimelineSection({
  titleText, visits, showCityName = false, buildVisitUrl = null,
  detailUrl = '', detailLabel = '詳細を見る →', addUrl = '', addLabel = '+ 記録を追加',
  emptyText = '訪問履歴はまだ登録されていません。', placement = 'before-photos', visible = true
}) {
  const wrap = ensureCityTimelineSection(placement);
  if (!wrap) return;
  if (!visible) { wrap.innerHTML = ''; wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.innerHTML = '';

  const head = document.createElement('div');
  Object.assign(head.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' });
  const title = document.createElement('h3');
  title.className = 'section-title';
  title.style.margin = '0';
  title.textContent = titleText;
  head.appendChild(title);

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' });
  if (detailUrl) {
    const detailLink = document.createElement('a');
    detailLink.href = detailUrl;
    detailLink.className = 'btn-primary';
    detailLink.textContent = detailLabel;
    applyCompactButtonStyle(detailLink);
    actions.appendChild(detailLink);
  }
  if (addUrl) {
    const addLink = document.createElement('a');
    addLink.href = addUrl;
    addLink.className = 'btn-ghost';
    addLink.textContent = addLabel;
    applyCompactButtonStyle(addLink);
    actions.appendChild(addLink);
  }
  if (actions.childElementCount > 0) head.appendChild(actions);
  wrap.appendChild(head);

  if (!visits.length) {
    const empty = document.createElement('p');
    empty.className = 'meta-item';
    Object.assign(empty.style, { margin: '0', fontSize: '12px', color: '#94a3b8' });
    empty.textContent = emptyText;
    wrap.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  Object.assign(list.style, { display: 'flex', flexDirection: 'column', gap: '8px' });
  visits.forEach((v) => {
    const href = buildVisitUrl ? buildVisitUrl(v) : '';
    const row = document.createElement(href ? 'a' : 'div');
    Object.assign(row.style, {
      display: 'block', padding: '10px 12px', borderRadius: '10px',
      border: '1px solid rgba(148, 163, 184, 0.18)', background: 'rgba(255, 255, 255, 0.04)',
      fontSize: '12px', lineHeight: '1.5', color: '#e2e8f0', textDecoration: 'none'
    });
    if (href) {
      row.href = href;
      row.style.cursor = 'pointer';
      row.addEventListener('mouseenter', () => { row.style.borderColor = 'rgba(147, 197, 253, 0.55)'; row.style.background = 'rgba(255, 255, 255, 0.08)'; });
      row.addEventListener('mouseleave', () => { row.style.borderColor = 'rgba(148, 163, 184, 0.18)'; row.style.background = 'rgba(255, 255, 255, 0.04)'; });
    }
    const startLabel = formatVisitDateJp(v?.visit_start);
    const endLabel = formatVisitDateJp(v?.visit_end);
    const dateText = endLabel && endLabel !== startLabel ? `${startLabel} ～ ${endLabel}` : startLabel || '日付未設定';
    const topLine = document.createElement('div');
    Object.assign(topLine.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontWeight: '600' });
    const dateSpan = document.createElement('span');
    dateSpan.textContent = dateText;
    topLine.appendChild(dateSpan);
    if (showCityName && v?.city_name) {
      const cityTag = document.createElement('span');
      Object.assign(cityTag.style, { fontSize: '11px', fontWeight: '500', color: '#93c5fd', whiteSpace: 'nowrap' });
      cityTag.textContent = v.city_name;
      topLine.appendChild(cityTag);
    }
    row.appendChild(topLine);
    const companionsText = String(v?.companions || '').trim();
    if (companionsText) {
      const compSpan = document.createElement('div');
      Object.assign(compSpan.style, { marginTop: '2px', color: '#94a3b8' });
      compSpan.textContent = `同行者：${companionsText}`;
      row.appendChild(compSpan);
    }
    list.appendChild(row);
  });
  wrap.appendChild(list);
}

export function createPanel({ onOpenLightbox, onSelectCity, onBackToCountry, cityPageBase = 'html/city.html' } = {}) {
  const addPageBase = cityPageBase.includes('/html/')
    ? cityPageBase.replace(/city\.html(?:\?.*)?$/, 'add.html')
    : 'html/add.html';

  const buildCityDetailUrl = (city) => {
    const params = new URLSearchParams();
    if (city.city_id) params.set('id', city.city_id);
    params.set('key', getCityDedupKey(city));
    return `${cityPageBase}?${params.toString()}`;
  };

  const buildAddCountryUrl = (country) => {
    const params = new URLSearchParams();
    const cc = String(country?.country_code || '').trim().toUpperCase();
    const countryName = String(country?.country_name || cc || '').trim();
    const countryNameEn = String(country?.country_name_en || '').trim();
    const region = String(country?.region || '').trim();
    const hasCjk = (s) => /[\u3000-\u9fff]/.test(String(s || ''));
    const safeCountryEn = hasCjk(countryNameEn) ? '' : countryNameEn;
    const safeRegion = region && region !== 'WORLD' ? region : '';

    if (cc) params.set('country_code', cc);
    if (countryName) params.set('country_name', countryName);
    if (safeCountryEn) params.set('country_name_en', safeCountryEn);
    if (safeRegion) params.set('region', safeRegion);
    params.set('autofill', '1');
    return `${addPageBase}?${params.toString()}`;
  };

  const buildAddPlaceUrl = (city, country) => {
    const params = new URLSearchParams();
    const cc = String(city?.country_code || country?.country_code || '').trim().toUpperCase();
    const cityName = String(city?.city_name || '').trim();
    const cityNameEn = String(city?.city_name_en || '').trim();
    let countryName = String(country?.country_name || '').trim();
    if (!countryName || (cityName && countryName === cityName && cc && cc !== cityName)) countryName = cc;
    const countryNameEn = String(country?.country_name_en || '').trim();
    const region = String(country?.region || city?.region || '').trim();
    const hasCjk = (s) => /[\u3000-\u9fff]/.test(String(s || ''));
    const safeCountryEn = hasCjk(countryNameEn) ? '' : countryNameEn;
    const safeCityEn = hasCjk(cityNameEn) ? '' : cityNameEn;
    const safeRegion = region && region !== 'WORLD' ? region : '';

    if (cc) params.set('country_code', cc);
    if (countryName) params.set('country_name', countryName);
    if (safeCountryEn) params.set('country_name_en', safeCountryEn);
    if (safeRegion) params.set('region', safeRegion);
    if (city?.state) params.set('state', String(city.state).trim());
    if (city?.state_en) params.set('state_en', String(city.state_en).trim());
    if (cityName) params.set('city_name', cityName);
    if (safeCityEn) params.set('city_name_en', safeCityEn);
    if (Number.isFinite(Number(city?.lat))) params.set('lat', String(city.lat));
    if (Number.isFinite(Number(city?.lng))) params.set('lng', String(city.lng));
    params.set('place_type', isIslandPlace(city) ? 'island' : 'city');
    params.set('autofill', '1');
    return `${addPageBase}?${params.toString()}`;
  };

  const buildVisitDetailUrl = (visit) => {
    const params = new URLSearchParams();
    if (visit?.city_id) params.set('id', visit.city_id);
    if (visit?.city_key) params.set('key', visit.city_key);
    if (visit?.visit_id) params.set('visit', visit.visit_id);
    else if (typeof visit?.visit_index === 'number') params.set('visit_index', String(visit.visit_index));
    params.set('open_visit', '1');
    return `${cityPageBase}?${params.toString()}`;
  };

  function render(travelData, city, { highlightCity = false, mode, isLoading = false } = {}) {
    if (!city) return;
    const country = (travelData.countries || []).find((c) => c.country_code === city.country_code) || {
      country_code: city.country_code, country_name: city.country_code, country_name_en: '', region: 'WORLD', memo: ''
    };
    const countryCities = getUniqueCountryCities(travelData, country.country_code);
    const viewMode = mode || (highlightCity ? 'city' : 'country');

    if (viewMode === 'city') {
      renderCityPanel({
        travelData, country, city, buildCityDetailUrl, buildAddPlaceUrl, buildVisitDetailUrl,
        onBackToCountry: (data, targetCity) =>
          typeof onBackToCountry === 'function'
            ? onBackToCountry(data, targetCity)
            : render(data, targetCity, { highlightCity: false, mode: 'country' })
      });
      return;
    }

    renderCountryPanel({
      travelData, country, city, countryCities, highlightCity, isLoading,
      buildCityDetailUrl, buildAddCountryUrl, buildVisitDetailUrl,
      onSelectCity: (picked) => {
        if (typeof onSelectCity === 'function') onSelectCity(picked);
        else render(travelData, picked, { highlightCity: true, mode: 'city' });
      }
    });
  }

  return {
    render,
    renderPhotos: (containerId, photos) => {
      const grid = document.getElementById(containerId);
      if (!grid) return;
      grid.innerHTML = '';
      (photos || []).forEach((p) => {
        const card = document.createElement('div');
        card.className = 'photo-card';
        card.innerHTML = `<img src="${p.url}" alt="${p.caption || ''}" loading="lazy" /><div class="photo-caption">${p.caption || ''}</div>`;
        card.onclick = () => onOpenLightbox?.(p.url, p.caption || '');
        grid.appendChild(card);
      });
    }
  };
}