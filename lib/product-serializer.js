const IMAGE_FIELDS = ['image', 'frontView', 'sideView', 'rawFrontView', 'rawSideView'];

/**
 * Replaces large inline base64 data URIs with cached binary image URLs
 * so catalog API payloads stay small (~10 KB instead of 5+ MB) and fit in browser storage.
 */
function serializeProduct(doc, full = false) {
  const obj = doc && typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  if (full || !obj || !obj.id) return obj;

  const ver = obj.updatedAt ? new Date(obj.updatedAt).getTime() : 1;
  const encodedId = encodeURIComponent(obj.id);

  for (const field of IMAGE_FIELDS) {
    const val = obj[field];
    if (typeof val === 'string' && val.startsWith('data:image/') && val.length > 2048) {
      obj[field] = `/api/products/${encodedId}/image?field=${field}&v=${ver}`;
    }
  }

  if (Array.isArray(obj.orbitImages)) {
    obj.orbitImages = obj.orbitImages.map((val, idx) => {
      if (typeof val === 'string' && val.startsWith('data:image/') && val.length > 2048) {
        return `/api/products/${encodedId}/image?field=orbitImages&idx=${idx}&v=${ver}`;
      }
      return val;
    });
  }

  return obj;
}

/**
 * Strips self-referential proxy URLs from PUT payloads so editing metadata
 * in the admin panel does not overwrite stored base64 images in MongoDB.
 */
function stripProxyImageFields(updates) {
  if (!updates || typeof updates !== 'object') return updates;
  for (const field of IMAGE_FIELDS) {
    const val = updates[field];
    if (typeof val === 'string' && val.includes('/api/products/') && val.includes('/image?')) {
      delete updates[field];
    }
  }
  if (
    Array.isArray(updates.orbitImages) &&
    updates.orbitImages.some((v) => typeof v === 'string' && v.includes('/api/products/') && v.includes('/image?'))
  ) {
    delete updates.orbitImages;
  }
  return updates;
}

module.exports = { serializeProduct, stripProxyImageFields };
