import { getCityDedupKey, getUniqueCountryCities } from './travel-data.js';

export function createPanel({ onOpenLightbox, cityPageBase = 'html/city.html' } = {}) {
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
      bar.style.margin = '0 0 18px';

      const detailLink = document.createElement('a');
      detailLink.id = 'btn-city-detail-link';
      detailLink.className = 'btn-primary';
      detailLink.textContent = '詳細を見る →';
      applyCompactButtonStyle(detailLink);

      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.id = 'btn-back-to-country';
      backBtn.className = 'btn-ghost';
      backBtn.textContent = '国全体に戻る';
      applyCompactButtonStyle(backBtn);

      bar.appendChild(detailLink);
      bar.appendChild(backBtn);
    } else {
      bar.style.margin = '0 0 18px';
      applyCompactButtonStyle(document.getElementById('btn-city-detail-link'));
      applyCompactButtonStyle(document.getElementById('btn-back-to-country'));
    }

    if (bar.parentElement !== parent || bar.nextElementSibling !== anchor) {
      parent.insertBefore(bar, anchor);
    }
    return bar;
  }

  function ensureVisitLabel() {
    const nameEl = document.getElementById('country-name');
    if (!nameEl?.parentElement) return null;

    let row = document.getElementById('city-title-row');
    if (!row) {
      row = document.createElement('div');
      row.id = 'city-title-row';
      row.style.display = 'flex';
      row.style.alignItems = 'baseline';
      row.style.flexWrap = 'wrap';
      row.style.gap = '8px';

      nameEl.parentElement.insertBefore(row, nameEl);
      row.appendChild(nameEl);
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

    return badge;
  }

  function applyMemoSpacing(memoEl) {
    if (!memoEl) return;
    memoEl.style.marginTop = '14px';
    memoEl.style.marginBottom = '18px';
    memoEl.style.lineHeight = '1.65';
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

  function setVisitedCitiesSectionVisible(visible, cityCount = 0) {
    const listEl = document.getElementById('country-city-list');
    if (!listEl) return;

    const panelRoot = getPanelRoot();
    const heading = findSectionHeading(listEl);
    if (heading && visible) {
      heading.textContent = `VISITED CITIES (${cityCount}都市)`;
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

  function setPhotosHeading(text, count) {
    const grid = document.getElementById('country-photos');
    if (!grid) return;
    const heading = findSectionHeading(grid);
    if (heading) {
      heading.textContent = `${text} (${count}枚)`;
    }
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
      subSpan.textContent = c.city_name_en || `${c.visit_count || 1}回`;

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
    const countryPhotos = countryCities.flatMap((c) =>
      (c.photos || []).map((p) => ({ ...p, caption: `${c.city_name} - ${p.caption || ''}` }))
    );

    const viewMode = mode || (highlightCity ? 'city' : 'country');
    const subEnEl = document.getElementById('country-sub-en');
    const memoEl = document.getElementById('country-memo');
    const actionBar = ensureCityActionBar();
    const visitBadge = ensureVisitLabel();

    hideStatCards();
    applyMemoSpacing(memoEl);

    if (viewMode === 'city') {
      const cityPhotos = city.photos || [];
      const visitCount = Number(city.visit_count) || 1;

      document.getElementById('country-region-badge').textContent =
        `${country.region || 'WORLD'} / ${country.country_name || country.country_code}`;
      document.getElementById('country-name').textContent = city.city_name;
      if (subEnEl) subEnEl.textContent = city.city_name_en || country.country_name_en || '';

      if (actionBar) {
        actionBar.style.display = 'flex';
        const detailLink = document.getElementById('btn-city-detail-link');
        if (detailLink) detailLink.href = buildCityDetailUrl(city);
        const backBtn = document.getElementById('btn-back-to-country');
        if (backBtn) {
          backBtn.onclick = () => {
            render(travelData, city, { highlightCity: false, mode: 'country' });
          };
        }
      }

      if (visitBadge) {
        visitBadge.style.display = 'inline-flex';
        visitBadge.textContent = `${visitCount}回`;
      }

      if (memoEl) memoEl.textContent = city.summary || '';

      setVisitedCitiesSectionVisible(false, countryCities.length);
      setPhotosHeading('CITY PHOTOS', cityPhotos.length);
      renderPhotos('country-photos', cityPhotos);
      return;
    }

    document.getElementById('country-region-badge').textContent = country.region || 'WORLD';
    document.getElementById('country-name').textContent = country.country_name;
    if (subEnEl) subEnEl.textContent = country.country_name_en || '';

    if (actionBar) actionBar.style.display = 'none';
    if (visitBadge) visitBadge.style.display = 'none';

    if (memoEl) memoEl.textContent = country.memo || '';

    setVisitedCitiesSectionVisible(true, countryCities.length);
    setPhotosHeading('ALL COUNTRY PHOTOS', countryPhotos.length);
    renderCityMenu(countryCities, highlightCity ? city : null, {
      onSelectCity: (picked) => render(travelData, picked, { highlightCity: true, mode: 'city' })
    });
    renderPhotos('country-photos', countryPhotos);
  }

  return { render };
}