const prisma = require('../config/database');

let sharp = null;
try {
  sharp = require('sharp');
  sharp.concurrency(1);
  sharp.cache({ memory: 8, files: 0, items: 10 });
} catch {
  sharp = null;
}

// Bounded in-memory binary cache (max ~24MB across items <= 2MB each) for fast warm reads
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const MAX_ITEM_BYTES = 2 * 1024 * 1024;
const ALLOWED_WIDTHS = new Set([320, 480, 640, 800, 1200]);
const mediaCache = new Map();
let currentCacheBytes = 0;

const normalizeRequestedWidth = (rawW) => {
  if (!rawW) return null;
  const parsed = parseInt(rawW, 10);
  if (Number.isNaN(parsed) || parsed <= 0) return null;
  if (ALLOWED_WIDTHS.has(parsed)) return parsed;
  if (parsed <= 360) return 320;
  if (parsed <= 540) return 480;
  if (parsed <= 720) return 640;
  if (parsed <= 1000) return 800;
  return 1200;
};

const getCachedMedia = (key) => {
  const entry = mediaCache.get(key);
  if (!entry) return null;
  mediaCache.delete(key);
  mediaCache.set(key, entry);
  return entry;
};

const cacheMediaItem = (key, item) => {
  if (!key || !item?.data || item.data.length > MAX_ITEM_BYTES) return;
  if (mediaCache.has(key)) {
    const old = mediaCache.get(key);
    currentCacheBytes -= old.data.length;
    mediaCache.delete(key);
  }
  while (currentCacheBytes + item.data.length > MAX_CACHE_BYTES && mediaCache.size > 0) {
    const oldestKey = mediaCache.keys().next().value;
    const oldestVal = mediaCache.get(oldestKey);
    currentCacheBytes -= oldestVal.data.length;
    mediaCache.delete(oldestKey);
  }
  mediaCache.set(key, item);
  currentCacheBytes += item.data.length;
};

const evictCachedMedia = (id) => {
  if (!id) return;
  for (const key of Array.from(mediaCache.keys())) {
    if (key === id || key.startsWith(`${id}:`)) {
      const entry = mediaCache.get(key);
      if (entry) currentCacheBytes -= entry.data.length;
      mediaCache.delete(key);
    }
  }
};

const serveMediaById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !/^[0-9a-f-]{16,64}$/i.test(id)) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    const targetWidth = normalizeRequestedWidth(req.query?.w);
    const cacheKey = targetWidth ? `${id}:w${targetWidth}` : id;
    const etag = targetWidth ? `"${id}-w${targetWidth}"` : `"${id}"`;

    if (req.headers['if-none-match'] === etag) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('ETag', etag);
      return res.status(304).end();
    }

    let media = getCachedMedia(cacheKey);
    if (!media) {
      let baseMedia = targetWidth ? getCachedMedia(id) : null;
      if (!baseMedia) {
        const record = await prisma.uploadedMedia.findUnique({
          where: { id },
          select: { mimeType: true, data: true },
        });
        if (!record) {
          return res.status(404).json({ success: false, message: 'Media not found' });
        }
        baseMedia = {
          mimeType: record.mimeType || 'application/octet-stream',
          data: Buffer.isBuffer(record.data) ? record.data : Buffer.from(record.data),
        };
        cacheMediaItem(id, baseMedia);
      }

      if (targetWidth && sharp && baseMedia.mimeType.startsWith('image/')) {
        try {
          const quality = targetWidth <= 480 ? 75 : 82;
          const resized = await sharp(baseMedia.data, { failOn: 'none' })
            .rotate()
            .resize({ width: targetWidth, height: targetWidth, fit: 'inside', withoutEnlargement: true })
            .webp({ quality, effort: 4 })
            .toBuffer();
          media = { mimeType: 'image/webp', data: resized };
          cacheMediaItem(cacheKey, media);
        } catch (convErr) {
          console.warn(`[Media Resize Warn] ${id}:`, convErr.message);
          media = baseMedia;
        }
      } else {
        media = baseMedia;
      }
    }

    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    const totalLength = media.data.length;
    const rangeHeader = req.headers.range;
    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-');
      let start = startStr ? parseInt(startStr, 10) : 0;
      let end = endStr ? parseInt(endStr, 10) : totalLength - 1;
      if (!startStr && endStr) {
        start = Math.max(0, totalLength - parseInt(endStr, 10));
        end = totalLength - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalLength || end < start) {
        res.setHeader('Content-Range', `bytes */${totalLength}`);
        return res.status(416).end();
      }
      end = Math.min(end, totalLength - 1);
      const chunk = media.data.subarray(start, end + 1);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
      res.setHeader('Content-Length', chunk.length);
      return req.method === 'HEAD' ? res.status(206).end() : res.status(206).send(chunk);
    }

    res.setHeader('Content-Length', totalLength);
    return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(media.data);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  serveMediaById,
  getCachedMedia,
  cacheMediaItem,
  evictCachedMedia,
  normalizeRequestedWidth,
};
