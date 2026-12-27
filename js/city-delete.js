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

function collectPhotoIdentifiers(photos) {
  const urls = [];
  const ids = [];
  const seenUrls = new Set();
  const seenIds = new Set();

  (Array.isArray(photos) ? photos : []).forEach((p) => {
    if (!p) return;
    if (typeof p === 'string') {
      const u = p.trim();
      if (u && !seenUrls.has(u)) {
        seenUrls.add(u);
        urls.push(u);
      }
      return;
    }
    const u = String(p.url || '').trim();
    const id = String(p.photo_id || p.id || '').trim();
    if (u && !seenUrls.has(u)) {
      seenUrls.add(u);
      urls.push(u);
    }
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      ids.push(id);
    }
  });

  return { urls, ids };
}

export async function requestDelete(target, currentCity, extra = {}) {
  const endpoint = getApiEndpoint();
  const isVisit = target?.type === 'visit';

  const targetPhotos = isVisit
    ? target?.visit?.photos || []
    : [
        ...(currentCity?.photos || []),
        ...(currentCity?.visits || []).flatMap((v) => v?.photos || []),
        ...(currentCity?.spots || []).flatMap((s) => s?.photos || [])
      ];
  const collected = collectPhotoIdentifiers(targetPhotos);
  const extraPhotos = collectPhotoIdentifiers(extra?.deletedPhotos || []);

  const deletedPhotoUrls = [...new Set([...collected.urls, ...extraPhotos.urls])];
  const deletedPhotoIds = [...new Set([...collected.ids, ...extraPhotos.ids])];

  const payload = isVisit
    ? {
        action: 'deleteVisit',
        city_id: currentCity?.city_id || '',
        city_key: getCityDedupKey(currentCity || {}),
        visit_id: target.visit?.visit_id || target.visit?.id || '',
        visit_index: target.visit?._originalIndex ?? target.displayIndex,
        deleted_photo_urls: deletedPhotoUrls,
        deleted_photo_ids: deletedPhotoIds
      }
    : {
        action: 'deleteCity',
        city_id: currentCity?.city_id || '',
        city_key: getCityDedupKey(currentCity || {}),
        country_code: currentCity?.country_code || '',
        city_name: currentCity?.city_name || '',
        deleted_photo_urls: deletedPhotoUrls,
        deleted_photo_ids: deletedPhotoIds
      };

  if (!isVisit && !payload.city_id && !payload.city_key && !payload.city_name) {
    throw new Error('削除対象の都市情報が取得できませんでした（city_id 未設定）。');
  }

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
  return data;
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

function findCancelButton(modal) {
  if (!modal) return null;
  return (
    modal.querySelector(
      '#btn-cancel-delete, [data-cancel-delete], [data-close-delete-modal], [data-dismiss="modal"]'
    ) ||
    Array.from(modal.querySelectorAll('button')).find((btn) =>
      /キャンセル|戻る|閉じる/.test((btn.textContent || '').trim())
    ) ||
    null
  );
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

  const closeModal = () => {
    if (!modal) return;
    if (confirmBtn?.disabled) return;
    modal.classList.add('hidden');
    setPendingTarget?.(null);
  };

  if (cityDeleteBtn && cityDeleteBtn.dataset.boundDelete !== '1') {
    cityDeleteBtn.dataset.boundDelete = '1';
    cityDeleteBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openDeleteModal(
        { type: 'city' },
        {
          currentCity: getCurrentCity?.(),
          onSelectTarget: setPendingTarget
        }
      );
    });
  }

  if (modal && modal.dataset.boundClose !== '1') {
    modal.dataset.boundClose = '1';

    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModal();
        return;
      }

      const cancelEl = e.target.closest(
        '#btn-cancel-delete, [data-cancel-delete], [data-close-delete-modal], [data-dismiss="modal"]'
      );
      const textBtn = !cancelEl ? e.target.closest('button') : null;
      const isCancelText =
        textBtn &&
        textBtn.id !== 'btn-confirm-delete' &&
        /キャンセル|戻る|閉じる/.test((textBtn.textContent || '').trim());

      if (cancelEl || isCancelText) {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
        closeModal();
      }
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