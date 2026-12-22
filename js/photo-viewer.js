export function initLightbox() {
  const modal = document.getElementById('photo-lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  const dl = document.getElementById('lightbox-download');
  const closeBtn = document.getElementById('lightbox-close');
  const backdrop = modal?.querySelector('.lightbox-backdrop');

  function close() {
    modal?.classList.add('hidden');
  }

  function open(url, caption = '') {
    if (!modal || !img || !dl) return;
    img.src = url;
    img.alt = caption;
    if (cap) cap.textContent = caption || '写真';

    const safeName = (caption || 'voyage-photo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const ext = url.startsWith('data:image/jpeg')
      ? 'jpg'
      : url.startsWith('data:image/png')
        ? 'png'
        : 'webp';
    dl.href = url;
    dl.download = `${safeName}.${ext}`;

    modal.classList.remove('hidden');
  }

  closeBtn?.addEventListener('click', close);
  backdrop?.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return { open, close };
}