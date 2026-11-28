'use client';

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err || new Error('Image decode failed'));
    img.src = src;
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read processed cutout'));
    reader.readAsDataURL(blob);
  });
}

function exportTransparentCanvasDataUrl(canvas, quality = 0.9) {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp && webp.startsWith('data:image/webp')) {
    return webp;
  }
  return canvas.toDataURL('image/png');
}

export async function compressImageForUpload(fileOrDataUrl, maxDim = 1400, quality = 0.9) {
  const srcUrl = typeof fileOrDataUrl === 'string'
    ? fileOrDataUrl
    : await fileToDataUrl(fileOrDataUrl);

  const img = await loadImageElement(srcUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, tw, th);

  // Preserve PNG transparency if source was already RGBA PNG/WebP with any non-opaque border pixel
  const isPngLike = typeof srcUrl === 'string' && (srcUrl.startsWith('data:image/png') || srcUrl.startsWith('data:image/webp'));
  if (isPngLike) {
    return exportTransparentCanvasDataUrl(canvas, quality);
  }
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Keep significant foreground connected islands (>= 4% of the largest subject) so stray
 * background spots or detached floor artifacts do not distort the dummy bounding box.
 */
function pruneSmallForegroundIslands(imageData) {
  const { width, height, data } = imageData;
  const maxWorkDim = 240;
  const ds = Math.min(1, maxWorkDim / Math.max(width, height));
  const sw = Math.max(1, Math.round(width * ds));
  const sh = Math.max(1, Math.round(height * ds));

  const mask = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor(y / ds));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor(x / ds));
      if (data[(sy * width + sx) * 4 + 3] > 28) {
        mask[y * sw + x] = 1;
      }
    }
  }

  const labels = new Int32Array(sw * sh);
  const areas = [0];
  let currentLabel = 0;
  const queue = new Int32Array(sw * sh);

  for (let i = 0; i < sw * sh; i++) {
    if (mask[i] === 1 && labels[i] === 0) {
      currentLabel++;
      let area = 0;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      labels[i] = currentLabel;

      while (head < tail) {
        const idx = queue[head++];
        area++;
        const x = idx % sw;
        const y = (idx - x) / sw;

        if (x > 0 && mask[idx - 1] === 1 && labels[idx - 1] === 0) {
          labels[idx - 1] = currentLabel;
          queue[tail++] = idx - 1;
        }
        if (x + 1 < sw && mask[idx + 1] === 1 && labels[idx + 1] === 0) {
          labels[idx + 1] = currentLabel;
          queue[tail++] = idx + 1;
        }
        if (y > 0 && mask[idx - sw] === 1 && labels[idx - sw] === 0) {
          labels[idx - sw] = currentLabel;
          queue[tail++] = idx - sw;
        }
        if (y + 1 < sh && mask[idx + sw] === 1 && labels[idx + sw] === 0) {
          labels[idx + sw] = currentLabel;
          queue[tail++] = idx + sw;
        }
      }
      areas[currentLabel] = area;
    }
  }

  let maxArea = 0;
  for (let l = 1; l <= currentLabel; l++) {
    if (areas[l] > maxArea) maxArea = areas[l];
  }
  if (maxArea <= 0) return;

  const minKeepArea = Math.max(12, Math.floor(maxArea * 0.04));
  for (let y = 0; y < height; y++) {
    const ly = Math.min(sh - 1, Math.floor(y * ds));
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 16) {
        data[idx + 3] = 0;
        continue;
      }
      const lx = Math.min(sw - 1, Math.floor(x * ds));
      const lbl = labels[ly * sw + lx];
      if (lbl > 0 && areas[lbl] < minKeepArea) {
        data[idx + 3] = 0;
      }
    }
  }
}

function getAlphaBoundingBox(imageData) {
  const { width, height, data } = imageData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3] >= 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function normalizeCutoutCanvas(img, category) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  const work = document.createElement('canvas');
  work.width = iw;
  work.height = ih;
  const wctx = work.getContext('2d');
  wctx.drawImage(img, 0, 0, iw, ih);

  const imgData = wctx.getImageData(0, 0, iw, ih);
  pruneSmallForegroundIslands(imgData);
  wctx.putImageData(imgData, 0, 0);

  const bbox = getAlphaBoundingBox(imgData);
  const isDummy = category === 'dummy' || category === 'runway' || category === 'look';

  if (isDummy) {
    // Match Python extract_dummy_cutout (1024x1600 -> 640x1000, 0.64 editorial aspect ratio)
    const canvasW = 640;
    const canvasH = 1000;
    const out = document.createElement('canvas');
    out.width = canvasW;
    out.height = canvasH;
    const octx = out.getContext('2d');
    if (!bbox) return exportTransparentCanvasDataUrl(out, 0.9);

    const maxW = 612;
    const maxH = 968;
    const scale = Math.min(maxW / bbox.w, maxH / bbox.h);
    const nw = Math.max(1, Math.round(bbox.w * scale));
    const nh = Math.max(1, Math.round(bbox.h * scale));
    const px = Math.round((canvasW - nw) / 2);
    const py = Math.max(8, canvasH - 9 - nh);
    octx.drawImage(work, bbox.x, bbox.y, bbox.w, bbox.h, px, py, nw, nh);
    return exportTransparentCanvasDataUrl(out, 0.9);
  }

  const size = 480;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  if (!bbox) return exportTransparentCanvasDataUrl(out, 0.9);

  const maxDim = 436;
  const scale = Math.min(maxDim / bbox.w, maxDim / bbox.h);
  const nw = Math.max(1, Math.round(bbox.w * scale));
  const nh = Math.max(1, Math.round(bbox.h * scale));
  const px = Math.round((size - nw) / 2);
  const py = Math.round((size - nh) / 2);
  octx.drawImage(work, bbox.x, bbox.y, bbox.w, bbox.h, px, py, nw, nh);
  return exportTransparentCanvasDataUrl(out, 0.9);
}

/**
 * Removes background directly in the browser using ONNX segmentation (@imgly/background-removal)
 * so Vercel deployments without Python rembg still produce transparent dummy-only cutouts.
 */
export async function removeBackgroundAndNormalizeInBrowser(fileOrDataUrl, category = 'dummy', onStatus) {
  if (typeof onStatus === 'function') {
    onStatus('Preparing photo for browser AI cutout...');
  }

  const compressedUrl = await compressImageForUpload(fileOrDataUrl, 1280, 0.92);
  const res = await fetch(compressedUrl);
  const inputBlob = await res.blob();

  const { removeBackground } = await import('@imgly/background-removal');

  const cutoutBlob = await removeBackground(inputBlob, {
    model: 'isnet_quint8',
    device: 'cpu',
    proxyToWorker: true,
    output: { format: 'image/png', quality: 0.92 },
    progress: (key, current, total) => {
      if (typeof onStatus !== 'function' || !total) return;
      const pct = Math.min(99, Math.round((current / total) * 100));
      if (String(key).includes('fetch')) {
        onStatus(`Loading AI background model (${pct}%)...`);
      } else if (String(key).includes('compute')) {
        onStatus(`Removing background (${pct}%)...`);
      }
    },
  });

  if (typeof onStatus === 'function') {
    onStatus('Framing transparent dummy cutout...');
  }

  const cutoutRawUrl = await blobToDataUrl(cutoutBlob);
  const cutoutImg = await loadImageElement(cutoutRawUrl);
  return normalizeCutoutCanvas(cutoutImg, category);
}
