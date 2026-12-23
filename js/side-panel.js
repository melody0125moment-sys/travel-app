import {
  STAY_GAP_DAYS,
  countCityVisits,
  countCountryVisits,
  getCityDedupKey,
  getUniqueCountryCities
} from './travel-data.js';

const STATE_LABEL_COUNTRIES = new Set(['US', 'CA', 'AU', 'DE']);

function formatStateLabel(place) {
  const cc = String(place?.country_code || '').toUpperCase();
  if (!STATE_LABEL_COUNTRIES.has(cc)) return '';
  const ja = String(place?.state || '').trim();
  const en = String(place?.state_en || '').trim();
  if (ja && en && ja !== en) return `${ja} (${en})`;
  return ja || en;
}

function formatStateLabelEn(place) {
  const cc = String(place?.country_code || '').toUpperCase();
  if (!STATE_LABEL_COUNTRIES.has(cc)) return '';
  return String(place?.state_en || place?.state || '').trim();
}

function isIslandPlace(place) {
  const kind = String(place?.place_type || '').trim().toLowerCase();
  if (kind === 'island' || kind === '島') return true;
  const text = `${place?.city_name || ''} ${place?.city_name_en || ''}`.trim();
  return /島$|諸島$|列島$|\bislands?\b|\barchipelago\b/i.test(text);
}

function isUnvisitedPlace(city) {
  const hasVisits = Array.isArray(city?.visits) && city.visits.length > 0;
  return !city?.city_id && !hasVisits && Number(city?.visit_count || 0) === 0;
}

function formatVisitDateJp(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  const match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
  }

  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;

  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCFullYear()}年${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日`;
}

function parseVisitSortKey(raw) {
  if (!raw) return Number.POSITIVE_INFINITY;
  const str = String(raw).trim();
  const match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const time = Date.parse(str);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function extractCityVisits(city) {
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
    return [
      {
        city_name: cityName,
        city_id: cityId,
        city_key: cityKey,
        visit_id: '',
        visit_index: 0,
        visit_start: (parts[0] || '').trim(),
        visit_end: (parts[1] || '').trim(),
        companions: city.companions || ''
      }
    ];
  }

  return [];
}

function getSortedCityVisits(city) {
  const visits = extractCityVisits(city);
  visits.sort((a, b) => {
    const ka = parseVisitSortKey(a?.visit_start || a?.taken_at || a?.visit_end);
    const kb = parseVisitSortKey(b?.visit_start || b?.taken_at || b?.visit_end);
    if (ka !== kb) return ka - kb;
    return String(a?.city_name || '').localeCompare(String(b?.city_name || ''), 'ja');
  });
  return visits;
}

function getSortedCountryVisits(countryCities) {
  const combined = (countryCities || []).flatMap((city) => extractCityVisits(city));
  combined.sort((a, b) => {
    const ka = parseVisitSortKey(a?.visit_start || a?.taken_at || a?.visit_end);
    const kb = parseVisitSortKey(b?.visit_start || b?.taken_at || b?.visit_end);
    if (ka !== kb) return ka - kb;
    return String(a?.city_name || '').localeCompare(String(b?.city_name || ''), 'ja');
  });
  return combined;
}

export function createPanel({ onOpenLightbox, cityPageBase = 'html/city.html' } = {}) {
  const addPageBase = cityPageBase.includes('/html/')
    ? cityPageBase.replace(/city\.html(?:\?.*)?$/, 'add.html')
    : 'html/add.html';

  function renderPhotos(containerId, photos) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    grid.innerHTML = '';

    (photos || []).forEach((p) => {
      const card = document.createElement('div');
      card.className = 'photo-card';
      card.innerHTML = `
        <img src="${p.url}" alt="${p.caption || ''}" loading="lazy" />
        <div class="photo-caption">${p.caption || ''}</div>
      `;
      card.onclick = () => onOpenLightbox?.(p.url, p.caption || '');
      grid.appendChild(card);
    });
  }

  function buildCityDetailUrl(city) {
    const params = new URLSearchParams();
    if (city.city_id) params.set('id', city.city_id);
    params.set('key', getCityDedupKey(city));
    return `${cityPageBase}?${params.toString()}`;
  }

  function buildAddPlaceUrl(city, country) {
    const params = new URLSearchParams();
    const cc = String(city?.country_code || country?.country_code || '').trim().toUpperCase();
    const cityName = String(city?.city_name || '').trim();
    const cityNameEn = String(city?.city_name_en || '').trim();
    let countryName = String(country?.country_name || '').trim();
    if (!countryName || (cityName && countryName === cityName && cc && cc !== cityName)) {
      countryName = cc;
    }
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
  }

  function buildVisitDetailUrl(visit) {
    const params = new URLSearchParams();
    if (visit?.city_id) params.set('id', visit.city_id);
    if (visit?.city_key) params.set('key', visit.city_key);
    if (visit?.visit_id) {
      params.set('visit', visit.visit_id);
    } else if (typeof visit?.visit_index === 'number') {
      params.set('visit_index', String(visit.visit_index));
    }
    params.set('open_visit', '1');
    return `${cityPageBase}?${params.toString()}`;
  }

  function getPanelRoot() {
    const nameEl = document.getElementById('country-name');
    return (
      document.getElementById('side-panel') ||
      nameEl?.closest('aside, section, .side-panel, [class*="panel"]') ||
      nameEl?.parentElement
    );
  }

  function applyCompactButtonStyle(el) {
    if (!el) return;
    el.style.padding = '6px 12px';
    el.style.fontSize = '12px';
    el.style.lineHeight = '1.3';
    el.style.borderRadius = '999px';
    el.style.whiteSpace = 'nowrap';
  }

  function ensureCityActionBar() {
    const badgeEl = document.getElementById('country-region-badge');
    const nameEl = document.getElementById('country-name');
    const anchor = badgeEl || nameEl;
    const parent = anchor?.parentElement;
    if (!parent) return null;

    let bar = document.getElementById('city-detail-action-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'city-detail-action-bar';
      bar.style.display = 'flex';
      bar.style.flexWrap = 'wrap';
      bar.style.gap = '8px';
      bar.style.margin = '0 0 16px';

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

    if (bar.parentElement !== parent || bar.nextElementSibling !== anchor) {
      parent.insertBefore(bar, anchor);
    }
    return bar;
  }

  function closeVisitHelpPopover() {
    const pop = document.getElementById('city-visit-popover');
    const help = document.getElementById('city-visit-help');
    if (pop) pop.style.display = 'none';
    if (help) help.setAttribute('aria-expanded', 'false');
  }

  function positionVisitHelpPopover(row, help, pop) {
    if (!row || !help || !pop) return;
    const rowRect = row.getBoundingClientRect();
    const helpRect = help.getBoundingClientRect();

    pop.style.left = '0';
    pop.style.right = 'auto';
    pop.style.width = 'max-content';
    pop.style.maxWidth = `${Math.max(120, rowRect.width)}px`;
    pop.style.top = 'calc(100% + 8px)';
    pop.style.transform = 'none';

    const popRect = pop.getBoundingClientRect();
    const helpCenterX = helpRect.left - rowRect.left + helpRect.width / 2;

    const maxLeft = Math.max(0, rowRect.width - popRect.width);
    const desiredLeft = helpCenterX - popRect.width / 2;
    const clampedLeft = Math.max(0, Math.min(maxLeft, desiredLeft));
    pop.style.left = `${clampedLeft}px`;

    const arrow = document.getElementById('city-visit-popover-arrow');
    if (arrow) {
      const updatedPopRect = pop.getBoundingClientRect();
      const arrowX = helpCenterX - (updatedPopRect.left - rowRect.left);
      const clampedArrowX = Math.max(12, Math.min(updatedPopRect.width - 12, arrowX));
      arrow.style.left = `${clampedArrowX}px`;
      arrow.style.top = '-5px';
      arrow.style.transform = 'translateX(-50%) rotate(45deg)';
      arrow.style.borderLeft = '1px solid rgba(148, 163, 184, 0.35)';
      arrow.style.borderTop = '1px solid rgba(148, 163, 184, 0.35)';
      arrow.style.borderRight = 'none';
      arrow.style.borderBottom = 'none';
    }
  }

  function ensureVisitLabel() {
    const nameEl = document.getElementById('country-name');
    if (!nameEl?.parentElement) return null;

    let row = document.getElementById('city-title-row');
    if (!row) {
      row = document.createElement('div');
      row.id = 'city-title-row';
      row.style.position = 'relative';
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.flexWrap = 'wrap';
      row.style.gap = '6px';
      row.style.marginTop = '4px';
      row.style.marginBottom = '12px';

      nameEl.parentElement.insertBefore(row, nameEl);
      row.appendChild(nameEl);
    } else {
      row.style.position = 'relative';
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.gap = '6px';
      row.style.marginTop = '4px';
      row.style.marginBottom = '12px';
    }

    let badge = document.getElementById('city-visit-label');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'city-visit-label';
      badge.style.display = 'inline-flex';
      badge.style.alignItems = 'center';
      badge.style.padding = '2px 8px';
      badge.style.borderRadius = '999px';
      badge.style.fontSize = '11px';
      badge.style.lineHeight = '1.3';
      badge.style.background = 'rgba(148, 163, 184, 0.16)';
      badge.style.border = '1px solid rgba(148, 163, 184, 0.28)';
      badge.style.color = '#cbd5e1';
      badge.style.whiteSpace = 'nowrap';
      row.appendChild(badge);
    }

    let help = document.getElementById('city-visit-help');
    if (!help) {
      help = document.createElement('button');
      help.type = 'button';
      help.id = 'city-visit-help';
      help.textContent = 'i';
      help.setAttribute('aria-expanded', 'false');
      help.style.display = 'inline-flex';
      help.style.alignItems = 'center';
      help.style.justifyContent = 'center';
      help.style.width = '18px';
      help.style.height = '18px';
      help.style.padding = '0';
      help.style.borderRadius = '999px';
      help.style.fontSize = '11px';
      help.style.fontWeight = '700';
      help.style.lineHeight = '1';
      help.style.cursor = 'pointer';
      help.style.background = 'rgba(148, 163, 184, 0.14)';
      help.style.border = '1px solid rgba(148, 163, 184, 0.35)';
      help.style.color = '#cbd5e1';

      help.addEventListener('click', (e) => {
        e.stopPropagation();
        const pop = document.getElementById('city-visit-popover');
        if (!pop) return;
        const nextOpen = pop.style.display !== 'block';
        pop.style.display = nextOpen ? 'block' : 'none';
        help.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (nextOpen) {
          positionVisitHelpPopover(row, help, pop);
        }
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
      pop.style.display = 'none';
      pop.style.position = 'absolute';
      pop.style.top = '50%';
      pop.style.left = '0';
      pop.style.right = 'auto';
      pop.style.width = 'max-content';
      pop.style.maxWidth = '100%';
      pop.style.transform = 'translateY(-50%)';
      pop.style.boxSizing = 'border-box';
      pop.style.zIndex = '30';
      pop.style.padding = '7px 11px';
      pop.style.borderRadius = '10px';
      pop.style.fontSize = '11px';
      pop.style.lineHeight = '1.45';
      pop.style.whiteSpace = 'normal';
      pop.style.overflowX = 'visible';
      pop.style.color = '#e2e8f0';
      pop.style.background = '#0f172a';
      pop.style.border = '1px solid rgba(148, 163, 184, 0.35)';
      pop.style.boxShadow = '0 8px 24px rgba(2, 6, 23, 0.55)';

      const arrow = document.createElement('span');
      arrow.id = 'city-visit-popover-arrow';
      arrow.style.position = 'absolute';
      arrow.style.left = '-5px';
      arrow.style.top = '50%';
      arrow.style.transform = 'translateY(-50%) rotate(45deg)';
      arrow.style.width = '8px';
      arrow.style.height = '8px';
      arrow.style.background = '#0f172a';
      arrow.style.borderLeft = '1px solid rgba(148, 163, 184, 0.35)';
      arrow.style.borderBottom = '1px solid rgba(148, 163, 184, 0.35)';
      pop.appendChild(arrow);

      const textEl = document.createElement('span');
      textEl.id = 'city-visit-popover-text';
      pop.appendChild(textEl);

      row.appendChild(pop);

      document.addEventListener('click', (e) => {
        if (!row.contains(e.target)) closeVisitHelpPopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeVisitHelpPopover();
      });
    }

    return badge;
  }

  function applyBadgeSpacing(badgeEl) {
    if (!badgeEl) return;
    badgeEl.style.display = 'inline-flex';
    badgeEl.style.alignItems = 'center';
    badgeEl.style.marginBottom = '12px';
  }

  function hideStatCards() {
    const panelRoot = getPanelRoot();
    const leftEl = document.getElementById('country-city-count');
    const rightEl = document.getElementById('country-photo-count');

    [leftEl, rightEl].forEach((el) => {
      if (!el) return;
      let cur = el.parentElement;
      let target = el;
      while (cur && cur !== panelRoot && cur !== document.body) {
        const hasOtherMeaningfulId = cur.querySelector(
          '#country-name, #country-memo, #country-city-list, #country-photos'
        );
        if (hasOtherMeaningfulId) break;
        target = cur;
        cur = cur.parentElement;
      }
      target.style.display = 'none';
    });
  }

  function findSectionHeading(targetEl) {
    if (!targetEl) return null;
    const panelRoot = getPanelRoot();

    const prev = targetEl.previousElementSibling;
    if (
      prev &&
      prev !== panelRoot &&
      prev.id !== 'country-name' &&
      !prev.contains(document.getElementById('country-name'))
    ) {
      return prev;
    }

    const parent = targetEl.parentElement;
    if (parent && parent !== panelRoot && !parent.contains(document.getElementById('country-name'))) {
      const heading = parent.querySelector('h2, h3, h4, .section-title, [class*="heading"]');
      if (heading && heading.id !== 'country-name') return heading;
    }
    return null;
  }

  function setVisitedCitiesSectionVisible(visible, countryCities = []) {
    const listEl = document.getElementById('country-city-list');
    if (!listEl) return;

    const panelRoot = getPanelRoot();
    const heading = findSectionHeading(listEl);
    if (heading && visible) {
      const islandCount = countryCities.filter(isIslandPlace).length;
      const cityCount = countryCities.length - islandCount;
      const label =
        islandCount > 0 && cityCount > 0
          ? `${cityCount}都市・${islandCount}島`
          : islandCount > 0
            ? `${islandCount}島`
            : `${cityCount}都市`;
      heading.textContent = `VISITED PLACES (${label})`;
    }

    const section = listEl.closest('[data-section="cities"], .visited-cities-section');
    if (
      section &&
      panelRoot &&
      section !== panelRoot &&
      !section.contains(document.getElementById('country-name'))
    ) {
      section.style.display = visible ? '' : 'none';
      return;
    }

    listEl.style.display = visible ? '' : 'none';
    if (heading) heading.style.display = visible ? '' : 'none';
  }

  function setPhotosSectionVisible(visible, text = 'ALL COUNTRY PHOTOS', count = 0) {
    const grid = document.getElementById('country-photos');
    const heading =
      document.getElementById('country-photos-title') || (grid ? findSectionHeading(grid) : null);

    if (!visible) {
      if (grid) {
        grid.innerHTML = '';
        grid.style.display = 'none';
      }
      if (heading) heading.style.display = 'none';
      return;
    }

    if (grid) grid.style.display = '';
    if (heading) {
      heading.style.display = '';
      heading.textContent = `${text} (${count}枚)`;
    }
  }

  function ensureCityTimelineSection(placement = 'before-photos') {
    const cityListEl = document.getElementById('country-city-list');
    const memoEl = document.getElementById('country-memo');
    const photosGrid = document.getElementById('country-photos');
    const anchor =
      placement === 'after-cities' ? cityListEl?.nextElementSibling || photosGrid : photosGrid || memoEl;
    const parent = cityListEl?.parentElement || anchor?.parentElement || getPanelRoot();
    if (!parent) return null;

    let wrap = document.getElementById('city-panel-timeline');
    if (!wrap) {
      wrap = document.createElement('section');
      wrap.id = 'city-panel-timeline';
      wrap.style.marginTop = '20px';
      wrap.style.userSelect = 'none';
      wrap.style.webkitUserSelect = 'none';
    }

    if (placement === 'after-cities' && cityListEl && cityListEl.parentElement === parent) {
      if (wrap.previousElementSibling !== cityListEl) {
        cityListEl.insertAdjacentElement('afterend', wrap);
      }
    } else if (anchor && anchor.parentElement === parent) {
      if (wrap.nextElementSibling !== anchor) {
        parent.insertBefore(wrap, anchor);
      }
    } else if (wrap.parentElement !== parent) {
      parent.appendChild(wrap);
    }

    return wrap;
  }

  function renderTimelineSection({
    titleText,
    visits,
    showCityName = false,
    linkVisits = false,
    detailUrl = '',
    detailLabel = '詳細を見る →',
    emptyText = '訪問履歴はまだ登録されていません。',
    placement = 'before-photos',
    visible = true
  }) {
    const wrap = ensureCityTimelineSection(placement);
    if (!wrap) return;

    if (!visible) {
      wrap.innerHTML = '';
      wrap.style.display = 'none';
      return;
    }

    wrap.style.display = '';
    wrap.innerHTML = '';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.alignItems = 'center';
    head.style.justifyContent = 'space-between';
    head.style.gap = '8px';
    head.style.marginBottom = '10px';

    const title = document.createElement('h3');
    title.className = 'section-title';
    title.style.margin = '0';
    title.textContent = titleText;
    head.appendChild(title);

    if (detailUrl) {
      const detailLink = document.createElement('a');
      detailLink.href = detailUrl;
      detailLink.className = 'btn-primary';
      detailLink.textContent = detailLabel;
      applyCompactButtonStyle(detailLink);
      head.appendChild(detailLink);
    }

    wrap.appendChild(head);

    if (!visits.length) {
      const empty = document.createElement('p');
      empty.className = 'meta-item';
      empty.style.margin = '0';
      empty.style.fontSize = '12px';
      empty.style.color = '#94a3b8';
      empty.textContent = emptyText;
      wrap.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '8px';

    visits.forEach((v) => {
      const isClickable = linkVisits && (v?.city_id || v?.city_key);
      const row = document.createElement(isClickable ? 'a' : 'div');
      row.style.display = 'block';
      row.style.padding = '10px 12px';
      row.style.borderRadius = '10px';
      row.style.border = '1px solid rgba(148, 163, 184, 0.18)';
      row.style.background = 'rgba(255, 255, 255, 0.04)';
      row.style.fontSize = '12px';
      row.style.lineHeight = '1.5';
      row.style.color = '#e2e8f0';
      row.style.textDecoration = 'none';

      if (isClickable) {
        row.href = buildVisitDetailUrl(v);
        row.style.cursor = 'pointer';
        row.style.transition = 'border-color 0.15s ease, background 0.15s ease';
        row.addEventListener('mouseenter', () => {
          row.style.borderColor = 'rgba(147, 197, 253, 0.55)';
          row.style.background = 'rgba(255, 255, 255, 0.08)';
        });
        row.addEventListener('mouseleave', () => {
          row.style.borderColor = 'rgba(148, 163, 184, 0.18)';
          row.style.background = 'rgba(255, 255, 255, 0.04)';
        });
      }

      const startLabel = formatVisitDateJp(v?.visit_start);
      const endLabel = formatVisitDateJp(v?.visit_end);
      const dateText =
        endLabel && endLabel !== startLabel
          ? `${startLabel} ～ ${endLabel}`
          : startLabel || '日付未設定';

      const topLine = document.createElement('div');
      topLine.style.display = 'flex';
      topLine.style.alignItems = 'center';
      topLine.style.justifyContent = 'space-between';
      topLine.style.gap = '8px';
      topLine.style.fontWeight = '600';

      const dateSpan = document.createElement('span');
      dateSpan.textContent = dateText;
      topLine.appendChild(dateSpan);

      if (showCityName && v?.city_name) {
        const cityTag = document.createElement('span');
        cityTag.style.fontSize = '11px';
        cityTag.style.fontWeight = '500';
        cityTag.style.color = '#93c5fd';
        cityTag.style.whiteSpace = 'nowrap';
        cityTag.textContent = v.city_name;
        topLine.appendChild(cityTag);
      }

      row.appendChild(topLine);

      const companionsText = String(v?.companions || '').trim();
      if (companionsText) {
        const compSpan = document.createElement('div');
        compSpan.style.marginTop = '2px';
        compSpan.style.color = '#94a3b8';
        compSpan.textContent = `同行者：${companionsText}`;
        row.appendChild(compSpan);
      }

      list.appendChild(row);
    });

    wrap.appendChild(list);
  }

  function renderCityMenu(countryCities, activeCity, { onSelectCity } = {}) {
    const listEl = document.getElementById('country-city-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const activeKey = activeCity ? getCityDedupKey(activeCity) : '';
    countryCities.forEach((c) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = buildCityDetailUrl(c);
      link.className = `city-menu-item ${getCityDedupKey(c) === activeKey ? 'is-active' : ''}`;

      const nameSpan = document.createElement('span');
      nameSpan.textContent = c.city_name;

      const subSpan = document.createElement('span');
      subSpan.className = 'city-menu-sub';
      const kindLabel = isIslandPlace(c) ? '島' : '都市';
      const stateLabel = formatStateLabel(c);
      const subParts = [c.city_name_en, stateLabel, kindLabel].filter(Boolean);
      subSpan.textContent = subParts.length ? subParts.join(' · ') : `${kindLabel} · ${c.visit_count || 1}回`;

      link.appendChild(nameSpan);
      link.appendChild(subSpan);

      if (onSelectCity) {
        link.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          onSelectCity(c);
        });
      }

      li.appendChild(link);
      listEl.appendChild(li);
    });
  }

  function render(travelData, city, { highlightCity = false, mode } = {}) {
    if (!city) return;

    const country = (travelData.countries || []).find(
      (c) => c.country_code === city.country_code
    ) || {
      country_code: city.country_code,
      country_name: city.country_code,
      country_name_en: '',
      region: 'WORLD',
      memo: ''
    };

    const countryCities = getUniqueCountryCities(travelData, country.country_code);
    const viewMode = mode || (highlightCity ? 'city' : 'country');
    const badgeEl = document.getElementById('country-region-badge');
    const subEnEl = document.getElementById('country-sub-en');
    const memoEl = document.getElementById('country-memo');
    const actionBar = ensureCityActionBar();
    const visitBadge = ensureVisitLabel();
    const rowEl = document.getElementById('city-title-row');
    const helpEl = document.getElementById('city-visit-help');
    const popEl = document.getElementById('city-visit-popover');

    const escapeHtml = (str) =>
      String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const setHelpMessage = (show, text) => {
      if (!helpEl) return;
      const plainText = String(text || '').replace(/<br\s*\/?>/gi, '');
      helpEl.style.display = show ? 'inline-flex' : 'none';
      helpEl.title = plainText;
      helpEl.setAttribute('aria-label', plainText);
      if (popEl) {
        let textEl = document.getElementById('city-visit-popover-text');
        if (!textEl) {
          textEl = document.createElement('span');
          textEl.id = 'city-visit-popover-text';
          popEl.appendChild(textEl);
        }
        const parts = String(text || '').split(/<br\s*\/?>/i);
        textEl.innerHTML = parts.map(escapeHtml).join('<br>');
        if (show && popEl.style.display === 'block') {
          requestAnimationFrame(() => positionVisitHelpPopover(rowEl, helpEl, popEl));
        }
        if (!show) closeVisitHelpPopover();
      }
    };

    hideStatCards();
    applyBadgeSpacing(badgeEl);

    if (viewMode === 'city') {
      const unvisited = isUnvisitedPlace(city);
      const visitCount = unvisited ? 0 : countCityVisits(city, STAY_GAP_DAYS);
      const countryLabel = country.country_name || country.country_code;
      const countryLabelEn = country.country_name_en || country.country_code;
      const stateLabelEn = formatStateLabelEn(city);

      if (badgeEl) {
        const badgeParts = [country.region || 'WORLD', countryLabelEn, stateLabelEn].filter(Boolean);
        badgeEl.textContent = badgeParts.join(' / ');
      }
      document.getElementById('country-name').textContent = city.city_name;
      if (subEnEl) {
        const cityEn = String(city.city_name_en || '').trim();
        subEnEl.textContent = cityEn;
        subEnEl.style.display = cityEn ? '' : 'none';
      }

      if (actionBar) {
        actionBar.style.display = 'flex';
        const backBtn = document.getElementById('btn-back-to-country');
        if (backBtn) {
          backBtn.textContent = `${countryLabel}を見る`;
          backBtn.onclick = () => {
            render(travelData, city, { highlightCity: false, mode: 'country' });
          };
        }
      }

      if (visitBadge) {
        visitBadge.style.display = 'inline-flex';
        visitBadge.textContent = unvisited ? '未訪問' : `${visitCount || 1}回`;
      }
      const cityHelpText = `前回から${STAY_GAP_DAYS}日以内は同一滞在、<br>${STAY_GAP_DAYS}日以上空くと別滞在としてカウント`;
      setHelpMessage(!unvisited, cityHelpText);

      if (memoEl) {
        memoEl.textContent = '';
        memoEl.style.display = 'none';
      }

      setVisitedCitiesSectionVisible(false, countryCities);
      setPhotosSectionVisible(false);
      renderTimelineSection({
        titleText: unvisited ? 'PLACE INFO' : 'VISIT TIMELINE',
        visits: unvisited ? [] : getSortedCityVisits(city),
        showCityName: false,
        linkVisits: !unvisited,
        detailUrl: unvisited ? buildAddPlaceUrl(city, country) : buildCityDetailUrl(city),
        detailLabel: unvisited ? '+ この場所で記録を追加' : '詳細を見る →',
        emptyText: 'まだ訪問記録はありません。上のボタンから追加できます。',
        placement: 'before-photos',
        visible: true
      });
      return;
    }

    if (badgeEl) badgeEl.textContent = country.region || 'WORLD';
    document.getElementById('country-name').textContent = country.country_name;
    if (subEnEl) {
      subEnEl.style.display = '';
      subEnEl.textContent = country.country_name_en || '';
    }

    if (actionBar) actionBar.style.display = 'none';

    const countryVisitCount = countCountryVisits(travelData, country.country_code, STAY_GAP_DAYS);
    if (visitBadge) {
      if (countryVisitCount > 0) {
        visitBadge.style.display = 'inline-flex';
        visitBadge.textContent = `${countryVisitCount}回`;
      } else {
        visitBadge.style.display = 'none';
        visitBadge.textContent = '';
      }
    }
    const countryHelpText = `前回から${STAY_GAP_DAYS}日以内は同一滞在、<br>${STAY_GAP_DAYS}日以上空くと別滞在としてカウント`;
    setHelpMessage(countryVisitCount > 0, countryHelpText);

    if (memoEl) {
      memoEl.textContent = '';
      memoEl.style.display = 'none';
    }

    setVisitedCitiesSectionVisible(true, countryCities);
    setPhotosSectionVisible(false);
    renderCityMenu(countryCities, highlightCity ? city : null, {
      onSelectCity: (picked) => render(travelData, picked, { highlightCity: true, mode: 'city' })
    });
    renderTimelineSection({
      titleText: 'VISITED TIMELINES',
      visits: getSortedCountryVisits(countryCities),
      showCityName: true,
      linkVisits: true,
      detailUrl: '',
      placement: 'after-cities',
      visible: true
    });
  }

  return { render };
}