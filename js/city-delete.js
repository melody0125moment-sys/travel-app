import { getCityDedupKey, GAS_API_URL } from './travel-data.js';

export function getApiEndpoint() {
  const globalCfg = window.VOYAGE_CONFIG || window.APP_CONFIG || {};
  return String(
    globalCfg.apiUrl ||
      globalCfg.GAS_WEB_APP_URL ||
      document.querySelector('meta[name="voyage-api-url"]')?.getAttribute('content') ||
      GAS_API_URL ||
      ''
  ).trim();
}

export async function requestDelete(target, currentCity) {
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

export function openDeleteModal(target, { currentCity, onSelectTarget }) {
  onSelectTarget?.(target);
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

export function bindDeleteActions({
  getCurrentCity,
  getPendingTarget,
  setPendingTarget,
  onVisitDeleted,
  onCityDeleted
}) {
  const modal = document.getElementById('delete-confirm-modal');
  const descEl = document.getElementById('delete-modal-desc');
  const confirmBtn = document.getElementById('btn-confirm-delete');
  const cityDeleteBtn = document.getElementById('btn-delete-city');

  if (cityDeleteBtn && cityDeleteBtn.dataset.boundDelete !== '1') {
    cityDeleteBtn.dataset.boundDelete = '1';
    cityDeleteBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openDeleteModal({ type: 'city' }, {
        currentCity: getCurrentCity?.(),
        onSelectTarget: setPendingTarget
      });
    });
  }

  if (!confirmBtn || confirmBtn.dataset.boundDelete === '1') return;
  confirmBtn.dataset.boundDelete = '1';

  confirmBtn.addEventListener('click', async () => {
    const target = getPendingTarget?.() || { type: 'city' };
    const currentCity = getCurrentCity?.();
    const defaultHtml = confirmBtn.innerHTML;
    confirmBtn.disabled = true;
    confirmBtn.textContent = '削除中...';

    try {
      await requestDelete(target, currentCity);
      modal?.classList.add('hidden');

      if (target.type === 'visit') {
        onVisitDeleted?.(target);
        setPendingTarget?.(null);
      } else {
        onCityDeleted?.();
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