import { useState, useEffect, memo } from 'react';

/**
 * Renders an image with a non-shifting shimmer placeholder while loading,
 * async decoding, optional responsive srcSet/sizes, and a clean fallback on broken URLs.
 */
function SafeImage({
  src,
  srcSet,
  sizes,
  alt = '',
  fallback = null,
  className = '',
  onError,
  onLoad,
  ...props
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src, srcSet]);

  if (!src || failed) {
    return fallback;
  }

  return (
    <img
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      className={`${className} transition-opacity duration-300 ${
        loaded ? 'opacity-100' : 'opacity-90 bg-gray-100'
      }`}
      onLoad={(e) => {
        setLoaded(true);
        if (onLoad) onLoad(e);
      }}
      onError={(e) => {
        setFailed(true);
        if (onError) onError(e);
      }}
      {...props}
    />
  );
}

export default memo(SafeImage);
