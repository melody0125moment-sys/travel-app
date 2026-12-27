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

  function syncOpenButton(url) {
    if (!dl) return;
    dl.textContent = '画像を開く';
    dl.setAttribute('aria-label', '画像を開く');
    dl.removeAttribute('download');

    if (url && !url.startsWith('data:')) {
      dl.target = '_blank';
      dl.rel = 'noopener noreferrer';
    } else {
      dl.removeAttribute('target');
      dl.removeAttribute('rel');
    }
  }

  function open(url, caption = '') {
    if (!modal || !img || !dl) return;
    revokeObjectUrl();

    currentUrl = url;
    currentCaption = caption;

    img.src = url;
    img.alt = caption;
    if (cap) cap.textContent = caption || '写真';

    dl.href = url;
    syncOpenButton(url);

    modal.classList.remove('hidden');
  }

  dl?.addEventListener('click', (e) => {
    if (!currentUrl) return;

    // data URL はそのままリンク遷移に任せる
    if (currentUrl.startsWith('data:')) return;

    e.preventDefault();
    window.open(currentUrl, '_blank', 'noopener,noreferrer');
  });

  closeBtn?.addEventListener('click', close);
  backdrop?.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return { open, close };
}