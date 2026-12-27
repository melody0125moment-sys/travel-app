async function loadBitmapOrImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) {
      // フォールバックへ
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function estimateDataUrlBytes(dataUrl) {
  const str = String(dataUrl || '');
  const commaIdx = str.indexOf(',');
  if (commaIdx < 0) return new Blob([str]).size;
  const b64 = str.slice(commaIdx + 1);
  return Math.ceil((b64.length * 3) / 4);
}

function formatSizeMeta(originalBytes, compressedBytes) {
  if (!compressedBytes) return '';
  const kb = Math.max(1, Math.round(compressedBytes / 1024));
  if (!originalBytes) return `${kb}KB`;
  const diffPct = Math.round(((compressedBytes - originalBytes) / originalBytes) * 100);
  const sign = diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`;
  return `${kb}KB (${sign})`;
}

export async function readImageFile(file, spotId = '') {
  let gps = null;
  if (window.exifr?.gps) {
    try {
      gps = await window.exifr.gps(file);
    } catch (_) {}
  }

  const caption = file.name.replace(/\.[^.]+$/, '');
  const source = await loadBitmapOrImage(file);
  const width = source.width || source.naturalWidth || 1;
  const height = source.height || source.naturalHeight || 1;

  const maxSide = 1280;
  const longest = Math.max(width, height);
  const scale = longest > maxSide ? maxSide / longest : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  if (typeof source.close === 'function') {
    try {
      source.close();
    } catch (_) {}
  }

  let dataUrl = canvas.toDataURL('image/webp', 0.78);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  }

  const originalBytes = Number(file?.size) || 0;
  const compressedBytes = estimateDataUrlBytes(dataUrl);

  return {
    url: dataUrl,
    caption,
    spot_id: spotId,
    gps,
    meta: {
      width: canvas.width,
      height: canvas.height,
      originalBytes,
      compressedBytes
    }
  };
}

export async function appendFilesToState(files, spotId = '', { state, setStatus, onRender }) {
  if (!files.length) return;
  setStatus?.('読み込み中...');
  let addedCount = 0;

  try {
    for (const file of files) {
      try {
        const item = await readImageFile(file, spotId);
        state.photos.push(item);
        addedCount += 1;
        const latEl = document.getElementById('lat');
        const lngEl = document.getElementById('lng');
        if (item.gps?.latitude && item.gps?.longitude && latEl && lngEl && !latEl.value) {
          latEl.value = item.gps.latitude.toFixed(6);
          lngEl.value = item.gps.longitude.toFixed(6);
        }
      } catch (err) {
        console.warn('[add-media] 画像読み込み失敗:', file?.name, err);
      }
    }
    onRender?.();
  } finally {
    if (addedCount > 0) {
      setStatus?.(`${addedCount}枚追加したよ`);
    } else {
      setStatus?.('画像の読み込みに失敗したよ', true);
    }
  }
}

export function renderSpots({ state, getSpotTypeLabel, onFilesSelected, onRender }) {
  const ul = document.getElementById('spot-list');
  if (!ul) return;
  ul.innerHTML = '';
  ul.style.display = 'flex';
  ul.style.flexDirection = 'column';
  ul.style.gap = '14px';
  ul.style.marginTop = '14px';

  state.spots.forEach((s, idx) => {
    const linked = state.photos
      .map((photo, photoIdx) => ({ photo, photoIdx }))
      .filter(({ photo }) => photo.spot_id === s.spot_id);

    const card = document.createElement('li');
    card.className = 'spot-entry-card';
    card.style.padding = '16px';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '12px';

    const head = document.createElement('div');
    head.className = 'spot-entry-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'spot-title-wrap';

    const badge = document.createElement('span');
    badge.className = 'spot-type-badge';
    badge.textContent = getSpotTypeLabel(s);

    const nameEl = document.createElement('span');
    nameEl.className = 'spot-name-text';
    nameEl.textContent = s.name;

    titleWrap.appendChild(badge);
    titleWrap.appendChild(nameEl);

    const actions = document.createElement('div');
    actions.className = 'spot-actions';

    const addPhotoBtn = document.createElement('button');
    addPhotoBtn.type = 'button';
    addPhotoBtn.className = 'btn-mini';
    addPhotoBtn.textContent = '+ 写真を追加';
    addPhotoBtn.onclick = () => {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.multiple = true;
      picker.onchange = (e) => onFilesSelected(Array.from(e.target.files || []), s.spot_id);
      picker.click();
    };

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn-mini is-danger';
    del.textContent = '削除';
    del.onclick = () => {
      const removedId = state.spots[idx]?.spot_id;
      state.spots.splice(idx, 1);
      if (removedId) {
        for (let i = state.photos.length - 1; i >= 0; i -= 1) {
          if (state.photos[i].spot_id === removedId) {
            state.photos.splice(i, 1);
          }
        }
      }
      onRender();
    };

    actions.appendChild(addPhotoBtn);
    actions.appendChild(del);
    head.appendChild(titleWrap);
    head.appendChild(actions);
    card.appendChild(head);

    if (linked.length) {
      const miniGrid = document.createElement('div');
      miniGrid.className = 'spot-photos-mini';
      miniGrid.style.marginTop = '2px';
      miniGrid.style.marginBottom = '2px';
      linked.forEach(({ photo, photoIdx }) => {
        const thumb = document.createElement('div');
        thumb.className = 'spot-photo-thumb';

        const img = document.createElement('img');
        img.src = photo.url;
        img.alt = photo.caption;

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'photo-remove-btn';
        rm.textContent = '×';
        rm.onclick = () => {
          state.photos.splice(photoIdx, 1);
          onRender();
        };

        thumb.appendChild(img);
        thumb.appendChild(rm);
        miniGrid.appendChild(thumb);
      });
      card.appendChild(miniGrid);
    }

    const memoWrap = document.createElement('div');
    memoWrap.style.display = 'flex';
    memoWrap.style.flexDirection = 'column';
    memoWrap.style.gap = '6px';

    const memoLabel = document.createElement('label');
    memoLabel.className = 'spot-memo-label';
    memoLabel.textContent = '訪問メモ';

    const memoInput = document.createElement('input');
    memoInput.type = 'text';
    memoInput.className = 'spot-memo-input';
    memoInput.value = s.memo || '';
    memoInput.setAttribute('aria-label', `${s.name}の訪問メモ`);
    memoInput.oninput = () => {
      state.spots[idx].memo = memoInput.value;
    };

    memoWrap.appendChild(memoLabel);
    memoWrap.appendChild(memoInput);
    card.appendChild(memoWrap);

    ul.appendChild(card);
  });
}

export function renderPhotoPreviews({ state, onRender }) {
  const wrap = document.getElementById('photo-preview-list');
  if (!wrap) return;
  wrap.innerHTML = '';
  wrap.className = 'photo-preview-grid photo-preview-grid--compact';

  const unlinked = state.photos
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => !p.spot_id);

  unlinked.forEach(({ p, idx }) => {
    const card = document.createElement('div');
    card.className = 'photo-preview-card photo-preview-card--compact';

    const img = document.createElement('img');
    img.src = p.url;
    img.alt = p.caption;
    img.className = 'photo-preview-img photo-preview-img--compact';

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'photo-remove-btn photo-remove-btn--compact';
    del.setAttribute('aria-label', `${p.caption}を削除`);
    del.textContent = '×';
    del.onclick = () => {
      state.photos.splice(idx, 1);
      onRender();
    };

    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.alignItems = 'center';
    footer.style.justifyContent = 'space-between';
    footer.style.gap = '6px';
    footer.style.marginTop = '4px';
    footer.style.fontSize = '11px';

    const sizeText = formatSizeMeta(p.meta?.originalBytes, p.meta?.compressedBytes);
    if (sizeText) {
      const metaEl = document.createElement('span');
      metaEl.textContent = sizeText;
      metaEl.style.color = '#94a3b8';
      footer.appendChild(metaEl);
    }

    if (p.url) {
      const openLink = document.createElement('a');
      openLink.href = p.url;
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      openLink.textContent = '画像を開く';
      openLink.style.color = '#bae6fd';
      openLink.style.textDecoration = 'underline';
      footer.appendChild(openLink);
    }

    card.appendChild(img);
    card.appendChild(del);
    if (footer.childNodes.length) card.appendChild(footer);
    wrap.appendChild(card);
  });
}