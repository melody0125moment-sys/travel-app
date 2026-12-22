export function initLightbox() {
  const modal = document.getElementById('photo-lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  const dl = document.getElementById('lightbox-download');
  const closeBtn = document.getElementById('lightbox-close');
  const backdrop = modal?.querySelector('.lightbox-backdrop');

  let currentUrl = '';
  let currentCaption = '';
  let objectUrl = '';

  function revokeObjectUrl() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }
  }

  function close() {
    modal?.classList.add('hidden');
    revokeObjectUrl();
  }

  function getSafeBaseName(caption) {
    return (caption || 'voyage-photo')
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 60);
  }

  function inferExt(url, mime = '') {
    if (url.startsWith('data:image/jpeg') || mime.includes('jpeg')) return 'jpg';
    if (url.startsWith('data:image/png') || mime.includes('png')) return 'png';
    if (url.startsWith('data:image/webp') || mime.includes('webp')) return 'webp';
    const match = url.split('?')[0].match(/\.(jpe?g|png|webp|gif)$/i);
    return match ? match[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  }

  function open(url, caption = '') {
    if (!modal || !img || !dl) return;
    revokeObjectUrl();

    currentUrl = url;
    currentCaption = caption;

    img.src = url;
    img.alt = caption;
    if (cap) cap.textContent = caption || '写真';

    const baseName = getSafeBaseName(caption);
    const ext = inferExt(url);
    dl.href = url;
    dl.download = `${baseName}.${ext}`;

    modal.classList.remove('hidden');
  }

  dl?.addEventListener('click', async (e) => {
    if (!currentUrl) return;

    // data URL はそのまま download 属性で保存させる
    if (currentUrl.startsWith('data:')) return;

    e.preventDefault();
    const baseName = getSafeBaseName(currentCaption);

    try {
      const res = await fetch(currentUrl, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const ext = inferExt(currentUrl, blob.type);

      revokeObjectUrl();
      objectUrl = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `${baseName}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(revokeObjectUrl, 1500);
    } catch (_) {
      // CORSでBlob化できない外部画像は別タブで開く（手動保存用）
      window.open(currentUrl, '_blank', 'noopener,noreferrer');
    }
  });

  closeBtn?.addEventListener('click', close);
  backdrop?.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return { open, close };
}