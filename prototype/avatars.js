// Kino: profile avatars — 12 built-in cinephile illustrations + private image import (all metadata stripped).
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const STORAGE_KEY = 'kino-avatars';
  const AVATAR_SIZE = 256;
  const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
  const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);

  // ---------- 12 built-in cinephile SVG avatars (all centred inside circular safe zone) ----------

  const svgWrap = (bg, fg, accent, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 120 120">`
    + `<rect width="120" height="120" fill="${bg}"/>`
    + `<circle cx="60" cy="60" r="54" fill="none" stroke="${accent}" stroke-opacity=".22" stroke-width="1.5"/>`
    + `<g fill="none" stroke="${fg}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${inner.replaceAll('$A', accent).replaceAll('$F', fg)}</g></svg>`;

  const PRESETS = Object.freeze([
    {
      id: 'reel', label: t('Bobine 35 mm'),
      svg: svgWrap('#2b0d14', '#f2e4c9', '#d4a64a',
        '<circle cx="60" cy="60" r="30" fill="$A" fill-opacity=".16" stroke="$A"/><circle cx="60" cy="60" r="6" fill="$A" stroke="none"/>'
        + '<circle cx="60" cy="41" r="5.5" fill="#2b0d14"/><circle cx="78" cy="54" r="5.5" fill="#2b0d14"/><circle cx="71" cy="75" r="5.5" fill="#2b0d14"/>'
        + '<circle cx="49" cy="75" r="5.5" fill="#2b0d14"/><circle cx="42" cy="54" r="5.5" fill="#2b0d14"/>'),
    },
    {
      id: 'clap', label: t('Clap de cinéma'),
      svg: svgWrap('#1b1a19', '#f2ede4', '#d9a74a',
        '<rect x="32" y="51" width="56" height="34" rx="4" fill="$F" fill-opacity=".08"/>'
        + '<path d="M32 51l53-13 3 11-53 13z" fill="$A" fill-opacity=".22" stroke="$A"/>'
        + '<path d="M43 48l5 10M57 45l5 10M71 42l5 10" stroke="$A"/><path d="M40 65h40M40 75h24" stroke-opacity=".6"/>'),
    },
    {
      id: 'camera', label: t('Caméra argentique'),
      svg: svgWrap('#102033', '#eef2f7', '#e6b24c',
        '<circle cx="44" cy="43" r="10" fill="$A" fill-opacity=".2" stroke="$A"/><circle cx="65" cy="44" r="8.5" fill="$A" fill-opacity=".2" stroke="$A"/>'
        + '<rect x="32" y="54" width="42" height="27" rx="5" fill="$F" fill-opacity=".1"/><path d="M74 61l15-8v28l-15-8z" fill="$A" fill-opacity=".25" stroke="$A"/>'),
    },
    {
      id: 'projector', label: t('Projecteur'),
      svg: svgWrap('#14110f', '#f4ebd9', '#e0533c',
        '<path d="M62 59l30-16v36l-30-16z" fill="$A" fill-opacity=".3" stroke="none"/>'
        + '<rect x="29" y="50" width="34" height="22" rx="4" fill="$F" fill-opacity=".1"/><circle cx="38" cy="40" r="8" stroke="$A"/><circle cx="56" cy="41" r="6.5" stroke="$A"/>'
        + '<path d="M37 72l-5 14M55 72l5 14"/>'),
    },
    {
      id: 'ticket', label: t('Billet d’or'),
      svg: svgWrap('#3a1019', '#f7ecd6', '#e0b354',
        '<path d="M27 45h66v9a6 6 0 0 0 0 12v9H27v-9a6 6 0 0 0 0-12z" fill="$A" fill-opacity=".22" stroke="$A"/>'
        + '<path d="M47 45v30" stroke-dasharray="3.5 4.5" stroke="$A"/><path d="M58 56h22M58 65h14"/>'),
    },
    {
      id: 'moon', label: t('Voyage dans la Lune'),
      svg: svgWrap('#131b3a', '#f7e9c6', '#f0c35a',
        '<circle cx="56" cy="61" r="24" fill="$A" fill-opacity=".24" stroke="$A"/>'
        + '<circle cx="48" cy="54" r="3.2" fill="$F" stroke="none"/><path d="M45 68c5 4 13 4 18 0"/>'
        + '<path d="M65 51l21-10-7 19z" fill="#d9543f" stroke="$F"/><circle cx="32" cy="36" r="2.2" fill="$A" stroke="none"/><circle cx="86" cy="82" r="2" fill="$A" stroke="none"/>'),
    },
    {
      id: 'masks', label: t('Comédie & Tragédie'),
      svg: svgWrap('#26142e', '#f5ecde', '#e2b55a',
        '<path d="M30 39h28v19c0 11-6 18-14 20-8-2-14-9-14-20z" fill="$A" fill-opacity=".2" stroke="$A"/>'
        + '<path d="M37 53h4M47 53h4M38 63c3 3 9 3 12 0" stroke="$A"/>'
        + '<path d="M62 44h28v19c0 11-6 18-14 20-8-2-14-9-14-20z" fill="$F" fill-opacity=".1"/>'
        + '<path d="M69 58h4M79 58h4M70 70c3-3 9-3 12 0"/>'),
    },
    {
      id: 'vhs', label: t('Cassette VHS'),
      svg: svgWrap('#0c1b24', '#e0eef0', '#ffb000',
        '<rect x="27" y="40" width="66" height="40" rx="5" fill="$F" fill-opacity=".08"/>'
        + '<rect x="36" y="51" width="48" height="19" rx="3.5" stroke="$A" fill="$A" fill-opacity=".14"/>'
        + '<circle cx="48" cy="60.5" r="5.5"/><circle cx="72" cy="60.5" r="5.5"/><path d="M33 45h54" stroke="#4fd1d9"/>'),
    },
    {
      id: 'popcorn', label: t('Pop-corn'),
      svg: svgWrap('#2f1111', '#f9f1e2', '#e8b64d',
        '<path d="M38 51h44l-6 35H44z" fill="#c7382c" fill-opacity=".45" stroke="$F"/>'
        + '<path d="M50 51l2.5 35M60 51v35M70 51l-2.5 35" stroke-opacity=".65"/>'
        + '<circle cx="47" cy="44" r="7.5" fill="$A" stroke="$F"/><circle cx="60" cy="40" r="8.5" fill="$A" stroke="$F"/><circle cx="73" cy="44" r="7.5" fill="$A" stroke="$F"/>'),
    },
    {
      id: 'seat', label: t('Fauteuil de salle'),
      svg: svgWrap('#240a10', '#f5e7cf', '#d4a64a',
        '<rect x="39" y="34" width="42" height="30" rx="8" fill="#8f1e2e" stroke="$A"/>'
        + '<rect x="35" y="63" width="50" height="13" rx="4" fill="#731624" stroke="$A"/>'
        + '<path d="M30 55v21M90 55v21M42 76v10M78 76v10"/>'),
    },
    {
      id: 'star', label: t('Étoile de l’écran'),
      svg: svgWrap('#161826', '#f5ebd8', '#e6b84f',
        '<polygon points="60,29 68.5,49 90,51 73.5,65 78.5,86 60,75 41.5,86 46.5,65 30,51 51.5,49" fill="$A" fill-opacity=".28" stroke="$A"/>'
        + '<circle cx="60" cy="60" r="5.5" fill="$F" stroke="none"/>'),
    },
    {
      id: 'strip', label: t('Pellicule'),
      svg: svgWrap('#15261e', '#f2ece1', '#d9a74a',
        '<rect x="34" y="30" width="52" height="60" rx="4" fill="$F" fill-opacity=".08"/>'
        + '<rect x="46" y="36" width="28" height="20" rx="2" fill="$A" fill-opacity=".26" stroke="$A"/>'
        + '<rect x="46" y="64" width="28" height="20" rx="2" fill="$A" fill-opacity=".26" stroke="$A"/>'
        + '<path d="M40 37v6M40 49v6M40 65v6M40 77v6M80 37v6M80 49v6M80 65v6M80 77v6" stroke="$A"/>'),
    },
  ]);

  function presetUrl(id) {
    const p = PRESETS.find((x) => x.id === id);
    return p ? `data:image/svg+xml;utf8,${encodeURIComponent(p.svg)}` : '';
  }

  // ---------- Binary metadata stripping (JPEG & PNG, pure and tested) ----------

  function isPng(b) {
    return b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47
      && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A;
  }

  function stripPngMetadata(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const kept = [bytes.subarray(0, 8)];
    let pos = 8;
    while (pos + 12 <= bytes.length) {
      const len = view.getUint32(pos, false);
      const end = pos + 12 + len;
      if (end > bytes.length) break;
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      if (PNG_KEEP.has(type)) kept.push(bytes.subarray(pos, end));
      pos = end;
      if (type === 'IEND') break;
    }
    const total = kept.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of kept) { out.set(part, offset); offset += part.length; }
    return out;
  }

  function stripJpegMetadata(bytes) {
    const kept = [bytes.subarray(0, 2)]; // SOI (FF D8)
    let pos = 2;
    while (pos + 1 < bytes.length) {
      if (bytes[pos] !== 0xFF) break;
      while (pos < bytes.length && bytes[pos] === 0xFF) pos += 1;
      if (pos >= bytes.length) break;
      const marker = bytes[pos];
      pos += 1;
      if (marker === 0xD9) { // EOI
        kept.push(new Uint8Array([0xFF, 0xD9]));
        break;
      }
      if (marker === 0xDA) { // SOS: keep header + entropy-coded scan up to EOI
        kept.push(bytes.subarray(pos - 2));
        break;
      }
      if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
        kept.push(new Uint8Array([0xFF, marker]));
        continue;
      }
      if (pos + 2 > bytes.length) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2 || pos + segLen > bytes.length) break;
      // Drop APP1..APP15 (EXIF, XMP, IPTC, ICC, Adobe…) and COM comments.
      const isMetadata = (marker >= 0xE1 && marker <= 0xEF) || marker === 0xFE;
      if (!isMetadata) kept.push(bytes.subarray(pos - 2, pos + segLen));
      pos += segLen;
    }
    const total = kept.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of kept) { out.set(part, offset); offset += part.length; }
    return out;
  }

  /** Removes EXIF, GPS, XMP, ICC, comments and text chunks from JPEG or PNG bytes. */
  function stripImageMetadata(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xD8) return stripJpegMetadata(bytes);
    if (isPng(bytes)) return stripPngMetadata(bytes);
    return bytes;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  // ---------- Local storage per profile ----------

  function readAll() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch { return {}; }
  }

  function writeAll(map) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch { /* ignore */ }
  }

  function getLocal(profileId) {
    return profileId ? readAll()[profileId] || null : null;
  }

  function setLocal(profileId, record) {
    if (!profileId) return;
    const all = readAll();
    all[profileId] = record;
    writeAll(all);
  }

  function clearLocal(profileId) {
    if (!profileId) return;
    const all = readAll();
    delete all[profileId];
    writeAll(all);
  }

  function localUrl(profileId) {
    const rec = getLocal(profileId);
    if (!rec) return '';
    if (rec.kind === 'preset') return presetUrl(rec.presetId);
    if (rec.kind === 'custom' && typeof rec.dataUrl === 'string') return rec.dataUrl;
    return '';
  }

  /** Effective avatar URL for a profile (server UserImage when signed in, else local cache). */
  function avatarUrl(profile) {
    if (!profile?.id) return '';
    if (profile.server && window.KinoServer?.userAvatarUrl) {
      const remote = window.KinoServer.userAvatarUrl();
      if (remote) return remote;
    }
    return localUrl(profile.id);
  }

  // ---------- Crop math (pure, tested) & browser canvas sanitization ----------

  const PREVIEW_SIZE = 260;

  /**
   * Computes the square source crop rectangle in image coordinates, clamping pan offsets
   * so the circular avatar never shows empty borders.
   */
  function computeCropRect({ imgW, imgH, zoom = 1, offsetX = 0, offsetY = 0 }) {
    const w = Math.max(1, Number(imgW) || 1);
    const h = Math.max(1, Number(imgH) || 1);
    const z = Math.max(1, Math.min(4, Number(zoom) || 1));
    const side = Math.min(w, h) / z;
    const maxOffsetX = Math.max(0, (w - side) / 2);
    const maxOffsetY = Math.max(0, (h - side) / 2);
    const dx = Math.max(-maxOffsetX, Math.min(maxOffsetX, Number(offsetX) || 0));
    const dy = Math.max(-maxOffsetY, Math.min(maxOffsetY, Number(offsetY) || 0));
    return {
      sx: (w - side) / 2 - dx,
      sy: (h - side) / 2 - dy,
      sw: side,
      sh: side,
      maxOffsetX,
      maxOffsetY,
    };
  }

  function loadDrawable(blobOrUrl) {
    return new Promise((resolve, reject) => {
      const isBlob = typeof Blob !== 'undefined' && blobOrUrl instanceof Blob;
      const url = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
      const img = new Image();
      img.onload = () => {
        if (isBlob) URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        if (isBlob) URL.revokeObjectURL(url);
        reject(new Error(t('Impossible de lire cette image.')));
      };
      img.src = url;
    });
  }

  async function exportCroppedImage(img, crop, mime = 'image/jpeg', quality = 0.9) {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#141210';
      ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    }
    ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('Conversion impossible.')))), mime, quality);
    });
    const raw = new Uint8Array(await blob.arrayBuffer());
    const clean = stripImageMetadata(raw);
    const base64 = bytesToBase64(clean);
    return { mime, base64, dataUrl: `data:${mime};base64,${base64}` };
  }

  /** « 1,5× » in French, « 1.5× » in English. */
  const zoomText = (zoom) => `${zoom.toLocaleString(window.KinoI18n.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;

  /** Rasterizes a built-in square SVG preset 1:1 onto 256×256 PNG (never cropped) with metadata stripped. */
  async function renderPresetPng(presetId) {
    const img = await loadDrawable(presetUrl(presetId));
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    canvas.getContext('2d').drawImage(img, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('Conversion impossible.')))), 'image/png', 1);
    });
    const clean = stripImageMetadata(new Uint8Array(await blob.arrayBuffer()));
    const base64 = bytesToBase64(clean);
    return { mime: 'image/png', base64, dataUrl: `data:image/png;base64,${base64}` };
  }

  async function renderCleanAvatar(source, mime = 'image/jpeg', quality = 0.9, cropState = null) {
    const img = source instanceof HTMLImageElement ? source : await loadDrawable(source);
    const imgW = img.naturalWidth || img.width || AVATAR_SIZE;
    const imgH = img.naturalHeight || img.height || AVATAR_SIZE;
    const crop = computeCropRect({ imgW, imgH, ...(cropState || {}) });
    return exportCroppedImage(img, crop, mime, quality);
  }

  function validateImageFile(file) {
    if (!file || !String(file.type || '').startsWith('image/')) {
      throw new Error(t('Choisis un fichier image (JPEG, PNG ou WebP).'));
    }
    if (file.size > MAX_IMPORT_BYTES) {
      throw new Error(t('Cette image est trop lourde (15 Mo maximum).'));
    }
  }

  async function sanitizeImageFile(file, cropState = null) {
    validateImageFile(file);
    return renderCleanAvatar(file, 'image/jpeg', 0.9, cropState);
  }

  /** Opens an interactive pan & zoom circular cropper dialog; resolves to clean stripped image or null if cancelled. */
  async function openCropDialog(file) {
    validateImageFile(file);
    const img = await loadDrawable(file);
    const imgW = img.naturalWidth || img.width || AVATAR_SIZE;
    const imgH = img.naturalHeight || img.height || AVATAR_SIZE;
    const UI = window.KinoUI;
    if (!UI?.dialog) return renderCleanAvatar(img, 'image/jpeg', 0.9);

    return new Promise((resolve) => {
      let resolved = false;
      const done = (val) => { if (!resolved) { resolved = true; resolve(val); } };
      let zoom = 1;
      let offsetX = 0;
      let offsetY = 0;

      const dlg = UI.dialog((titleId) => `<div class="dlg-body avatar-crop-body">
        <h2 class="dlg-title" id="${titleId}">${t('Cadrer ton avatar')}</h2>
        <p class="small muted">${t('Glisse l’image pour la centrer et ajuste le zoom.')}</p>
        <div class="avatar-crop-stage">
          <canvas width="${PREVIEW_SIZE}" height="${PREVIEW_SIZE}" class="avatar-crop-canvas" aria-label="${t('Aperçu du cadrage')}"></canvas>
          <div class="avatar-crop-mask" aria-hidden="true"></div>
        </div>
        <label class="avatar-crop-zoom">
          <span class="small muted">${t('Zoom')}</span>
          <input type="range" min="1" max="3" step="0.02" value="1" data-crop-zoom aria-label="${t('Niveau de zoom')}">
          <span class="small mono" data-crop-zoom-val>${zoomText(1)}</span>
        </label>
        <p class="small muted">${t('Toutes les métadonnées (EXIF, lieu GPS, appareil) seront supprimées à l’enregistrement.')}</p>
        <div class="dlg-actions">
          <button class="btn" type="button" data-crop-cancel>${t('Annuler')}</button>
          <button class="btn btn-primary" type="button" data-crop-save>${t('Enregistrer l’avatar')}</button>
        </div>
      </div>`, 'dlg-crop');

      const canvas = dlg.querySelector('.avatar-crop-canvas');
      const ctx = canvas.getContext('2d');
      const zoomInput = dlg.querySelector('[data-crop-zoom]');
      const zoomVal = dlg.querySelector('[data-crop-zoom-val]');

      const paint = () => {
        const crop = computeCropRect({ imgW, imgH, zoom, offsetX, offsetY });
        // Keep stored offsets clamped cleanly when zooming back out.
        offsetX = (imgW - crop.sw) / 2 - crop.sx;
        offsetY = (imgH - crop.sh) / 2 - crop.sy;
        ctx.fillStyle = '#141210';
        ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
        ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
        zoomVal.textContent = zoomText(zoom);
      };
      paint();

      // Pointer drag (mouse + touch)
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const rect = canvas.getBoundingClientRect();
        const crop = computeCropRect({ imgW, imgH, zoom, offsetX, offsetY });
        const scale = crop.sw / Math.max(1, rect.width);
        offsetX += (e.clientX - lastX) * scale;
        offsetY += (e.clientY - lastY) * scale;
        lastX = e.clientX;
        lastY = e.clientY;
        paint();
      });
      const stopDrag = () => { dragging = false; };
      canvas.addEventListener('pointerup', stopDrag);
      canvas.addEventListener('pointercancel', stopDrag);

      // Wheel zoom on desktop
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoom = Math.max(1, Math.min(3, zoom + (e.deltaY < 0 ? 0.12 : -0.12)));
        zoomInput.value = String(zoom);
        paint();
      }, { passive: false });

      zoomInput.addEventListener('input', () => {
        zoom = Number(zoomInput.value) || 1;
        paint();
      });

      dlg.querySelector('[data-crop-cancel]').addEventListener('click', () => dlg.close());
      dlg.querySelector('[data-crop-save]').addEventListener('click', async () => {
        const crop = computeCropRect({ imgW, imgH, zoom, offsetX, offsetY });
        try {
          const clean = await exportCroppedImage(img, crop, 'image/jpeg', 0.9);
          done(clean);
        } catch (err) {
          done(Promise.reject(err));
        }
        dlg.close();
      });
      dlg.addEventListener('close', () => done(null));
    });
  }

  // ---------- Refresh top bar avatar immediately ----------

  function syncTopbarAvatar() {
    const S = window.KinoStore;
    const p = S?.profile?.();
    const btn = document.querySelector('.topbar .avatar');
    if (!btn || !p) return;
    const url = avatarUrl(p);
    btn.classList.toggle('avatar--image', Boolean(url));
    btn.innerHTML = url
      ? `<img class="avatar-img" src="${window.KinoArt.esc(url)}" alt="" decoding="async">`
      : window.KinoArt.esc(p.name[0]);
  }

  // ---------- Settings section: « Mon profil » ----------

  function mountSettings(container) {
    const S = window.KinoStore;
    const esc = window.KinoArt.esc;
    const p = S?.profile?.();
    if (!p) return;

    const section = document.createElement('section');
    section.className = 'section profile-set';
    section.id = 'settings-profile';
    section.setAttribute('aria-labelledby', 'profile-set-title');
    container.prepend(section);

    const render = (statusMsg = '', isError = false) => {
      const current = avatarUrl(p);
      const rec = getLocal(p.id);
      const selectedPreset = rec?.kind === 'preset' ? rec.presetId : '';
      const serverUser = S.isServer() ? window.KinoServer.current() : null;
      section.innerHTML = `
        <div class="section-head"><h2 id="profile-set-title">${t('Mon profil')}</h2></div>
        <div class="avatar-hero">
          <div class="avatar-preview${p.server ? ' avatar--server' : ''}${current ? ' avatar--image' : ''}" style="background:${p.color}" aria-hidden="true">
            ${current ? `<img class="avatar-img" src="${esc(current)}" alt="" decoding="async">` : esc(p.name[0])}
          </div>
          <div class="avatar-hero-info">
            <p class="avatar-name"><strong>${esc(p.name)}</strong>${serverUser?.isAdmin ? ` <span class="small muted">· ${t('Administrateur')}</span>` : ''}</p>
            <div class="avatar-actions">
              <button class="btn btn-primary" type="button" data-avatar-import>${t('Importer une image')}</button>
              ${current ? `<button class="btn" type="button" data-avatar-reset>${t('Revenir à l’initiale')}</button>` : ''}
              ${S.isServer() ? '' : `<button class="btn" type="button" data-action="profiles">${t('Changer de profil')}</button>`}
            </div>
            <input type="file" accept="image/*" hidden data-avatar-file>
            <p class="small muted avatar-note">${t('Toute image importée est recadrée en carré et vidée de toutes ses métadonnées (EXIF, lieu GPS, appareil) avant d’être enregistrée.')}</p>
            ${statusMsg ? `<p class="small avatar-status${isError ? ' avatar-status--err' : ''}" role="status">${esc(statusMsg)}</p>` : ''}
          </div>
        </div>
        <p class="small muted" style="margin:20px 0 10px">${t('Ou choisis un avatar Kino :')}</p>
        <div class="avatar-gallery" role="radiogroup" aria-label="${t('Avatars Kino disponibles')}">
          ${PRESETS.map((item) => `<button class="avatar-pick" type="button" role="radio" aria-checked="${selectedPreset === item.id}" data-avatar-preset="${esc(item.id)}" aria-label="${esc(item.label)}" title="${esc(item.label)}">
            <img src="${esc(presetUrl(item.id))}" alt="" width="64" height="64" decoding="async">
          </button>`).join('')}
        </div>`;
    };

    render();

    section.addEventListener('click', async (e) => {
      const importBtn = e.target.closest('[data-avatar-import]');
      if (importBtn) {
        section.querySelector('[data-avatar-file]')?.click();
        return;
      }
      const resetBtn = e.target.closest('[data-avatar-reset]');
      if (resetBtn) {
        clearLocal(p.id);
        try {
          if (S.isServer() && window.KinoServer?.deleteUserAvatar) {
            await window.KinoServer.deleteUserAvatar();
          }
          syncTopbarAvatar();
          render(t('Avatar réinitialisé.'));
        } catch (err) {
          syncTopbarAvatar();
          render(err?.message || t('Impossible de supprimer l’avatar sur le serveur.'), true);
        }
        return;
      }
      const presetBtn = e.target.closest('[data-avatar-preset]');
      if (presetBtn) {
        const presetId = presetBtn.dataset.avatarPreset;
        setLocal(p.id, { kind: 'preset', presetId });
        syncTopbarAvatar();
        render(t('Enregistrement de l’avatar…'));
        try {
          if (S.isServer() && window.KinoServer?.uploadUserAvatar) {
            const clean = await renderPresetPng(presetId);
            await window.KinoServer.uploadUserAvatar(clean.base64, clean.mime);
          }
          syncTopbarAvatar();
          render(t('Avatar enregistré.'));
        } catch (err) {
          syncTopbarAvatar();
          render(err?.message || t('Avatar appliqué sur cet appareil (synchronisation serveur indisponible).'), true);
        }
      }
    });

    section.addEventListener('change', async (e) => {
      const input = e.target.closest('[data-avatar-file]');
      const file = input?.files?.[0];
      if (!file) return;
      input.value = '';
      try {
        const clean = await openCropDialog(file);
        if (!clean) return;
        render(t('Nettoyage des métadonnées et enregistrement…'));
        setLocal(p.id, { kind: 'custom', dataUrl: clean.dataUrl });
        syncTopbarAvatar();
        if (S.isServer() && window.KinoServer?.uploadUserAvatar) {
          await window.KinoServer.uploadUserAvatar(clean.base64, clean.mime);
        }
        syncTopbarAvatar();
        render(t('Avatar enregistré (métadonnées supprimées).'));
      } catch (err) {
        render(err?.message || t('Impossible d’importer cette image.'), true);
      }
    });
  }

  window.KinoAvatars = {
    PRESETS, presetUrl, stripImageMetadata, computeCropRect, sanitizeImageFile, openCropDialog,
    getLocal, setLocal, clearLocal, localUrl, avatarUrl, syncTopbarAvatar, mountSettings,
  };
})();
