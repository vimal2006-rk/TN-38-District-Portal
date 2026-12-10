/**
 * 1) Injects Cloudinary automatic format (WebP/AVIF), quality, and width transformations.
 * 2) Routes backend /api/media/:id URLs through same-origin /media/:id or /media/thumb/:id
 *    so Vercel's Edge CDN caches WebP images & 480px thumbnails with immutable headers.
 */
const CLOUDINARY_UPLOAD_RE = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload)\/(?!.*?(?:f_auto|q_auto|w_\d+))(.*)$/;
const BACKEND_MEDIA_RE = /^https?:\/\/[^/]+\/(?:api\/)?media\/(?:thumb\/)?([0-9a-f-]{16,64})(?:\?.*)?$/i;

const shouldUseSameOriginProxy = (url) => {
  if (typeof window === 'undefined') return true;
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  return !isLocalHost || url.includes('localhost');
};

export function optimizeImageUrl(url, { width = 800, quality = 'auto' } = {}) {
  if (!url || typeof url !== 'string') return url;

  const cloudMatch = url.match(CLOUDINARY_UPLOAD_RE);
  if (cloudMatch) {
    const [, prefix, rest] = cloudMatch;
    const transforms = width
      ? `f_auto,q_${quality},w_${width},c_limit`
      : `f_auto,q_${quality}`;
    return `${prefix}/${transforms}/${rest}`;
  }

  const mediaMatch = url.match(BACKEND_MEDIA_RE);
  if (mediaMatch && shouldUseSameOriginProxy(url)) {
    const id = mediaMatch[1];
    if (width && width <= 480) {
      return `/media/thumb/${id}`;
    }
    return width && width < 1200 ? `/media/${id}?w=${width}` : `/media/${id}`;
  }

  return url;
}

export function buildResponsiveImageProps(
  url,
  { width = 480, sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw' } = {}
) {
  if (!url || typeof url !== 'string') {
    return { src: url };
  }

  const src = optimizeImageUrl(url, { width });

  if (CLOUDINARY_UPLOAD_RE.test(url)) {
    const w320 = optimizeImageUrl(url, { width: 320 });
    const w600 = optimizeImageUrl(url, { width: 600 });
    const w900 = optimizeImageUrl(url, { width: 900 });
    return {
      src,
      srcSet: `${w320} 320w, ${w600} 600w, ${w900} 900w`,
      sizes,
    };
  }

  const mediaMatch = url.match(BACKEND_MEDIA_RE);
  if (mediaMatch && shouldUseSameOriginProxy(url)) {
    const id = mediaMatch[1];
    const thumb = `/media/thumb/${id}`;
    const full = `/media/${id}`;
    return {
      src,
      srcSet: `${thumb} 480w, ${full} 1200w`,
      sizes,
    };
  }

  return { src };
}
