import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon, Camera, Video, Play, RefreshCw, AlertCircle, Loader2, X } from 'lucide-react';
import api from '../../services/api';
import { getCachedData, setCachedData } from '../../utils/clientCache';
import { optimizeImageUrl } from '../../utils/imageOptimizer';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import SafeImage from '../../components/common/SafeImage';

const PAGE_SIZE = 24;

const normalizeCachedGallery = (cached) => {
  if (!cached) return { items: [], categories: [], total: 0 };
  if (Array.isArray(cached)) {
    return { items: cached, categories: [], total: cached.length };
  }
  return {
    items: Array.isArray(cached.items) ? cached.items : [],
    categories: Array.isArray(cached.categories) ? cached.categories : [],
    total: typeof cached.total === 'number' ? cached.total : (cached.items?.length || 0),
  };
};

const GalleryCard = memo(function GalleryCard({ item, isTa, onSelect }) {
  const mediaSrc = optimizeImageUrl(item.mediaUrl, {
    width: item.mediaType === 'VIDEO' ? null : 600,
  });

  return (
    <div
      onClick={() => onSelect(item)}
      className="bg-white rounded-xl sm:rounded-2xl border border-gray-100 overflow-hidden shadow-sm hover:shadow-md transition group cursor-pointer"
    >
      <div className="relative h-32 xs:h-40 sm:h-52 bg-gray-100 flex items-center justify-center overflow-hidden">
        {item.mediaType === 'VIDEO' ? (
          <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950 flex flex-col items-center justify-center gap-2 text-white">
            <div className="w-11 h-11 rounded-full bg-orange-600/90 group-hover:scale-110 transition-transform flex items-center justify-center shadow-lg">
              <Play size={18} className="ml-0.5 fill-white" />
            </div>
            <span className="text-[11px] font-semibold text-white/80">
              {isTa ? 'வீடியோ பார்க்க' : 'Play Video'}
            </span>
            <span className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white">
              <Video size={14} />
            </span>
          </div>
        ) : mediaSrc ? (
          <SafeImage
            src={mediaSrc}
            alt={isTa ? item.titleTa || item.titleEn : item.titleEn || 'Gallery'}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            fallback={<ImageIcon size={36} className="text-orange-400" />}
          />
        ) : (
          <ImageIcon size={36} className="text-orange-400" />
        )}
      </div>
      <div className="p-3 sm:p-4">
        <span className="text-[9px] sm:text-[10px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded uppercase">
          {item.category || 'General'}
        </span>
        <h3 className="font-bold text-gray-800 text-xs sm:text-sm mt-1 truncate">
          {isTa ? item.titleTa || item.titleEn || 'Media' : item.titleEn || 'Media'}
        </h3>
      </div>
    </div>
  );
});

export default function GalleryPage() {
  const { t, i18n } = useTranslation();
  const isTa = i18n.language === 'ta';
  const initialSnapshot = useMemo(() => normalizeCachedGallery(getCachedData('gallery')), []);

  const [items, setItems] = useState(initialSnapshot.items);
  const [serverCategories, setServerCategories] = useState(initialSnapshot.categories);
  const [total, setTotal] = useState(initialSnapshot.total);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(initialSnapshot.items.length === 0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [error, setError] = useState(null);
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [selectedItem, setSelectedItem] = useState(null);

  const mountedRef = useRef(true);
  const activeCategoryRef = useRef(activeCategory);
  activeCategoryRef.current = activeCategory;
  const itemsCountRef = useRef(items.length);
  itemsCountRef.current = items.length;
  const isTaRef = useRef(isTa);
  isTaRef.current = isTa;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const closeModal = useCallback(() => setSelectedItem(null), []);

  useEffect(() => {
    if (!selectedItem) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem, closeModal]);

  const fetchGallery = useCallback(async ({ targetPage = 1, category = activeCategoryRef.current, append = false, attempt = 0 } = {}) => {
    if (!mountedRef.current) return;

    if (append) {
      setLoadingMore(true);
    } else if (attempt === 0) {
      setError(null);
      if (itemsCountRef.current === 0 || category !== 'ALL') {
        setLoading(true);
      }
    }

    let slowTimer = null;
    if (!append && attempt === 0) {
      setSlowLoad(false);
      slowTimer = setTimeout(() => {
        if (mountedRef.current) setSlowLoad(true);
      }, 3500);
    }

    try {
      const params = { page: targetPage, limit: PAGE_SIZE };
      if (category && category !== 'ALL') params.category = category;

      const res = await api.get('/gallery', {
        params,
        skipDedupe: true,
        timeout: 25000,
      });

      if (!mountedRef.current || activeCategoryRef.current !== category) return;

      const nextData = Array.isArray(res.data?.data) ? res.data.data : [];
      const nextCategories = Array.isArray(res.data?.categories) ? res.data.categories : [];
      const nextTotal = typeof res.data?.pagination?.total === 'number'
        ? res.data.pagination.total
        : nextData.length;

      setItems((prev) => {
        if (!append) return nextData;
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...nextData.filter((d) => !seen.has(d.id))];
      });
      if (nextCategories.length > 0) setServerCategories(nextCategories);
      setTotal(nextTotal);
      setPage(targetPage);
      setError(null);

      if (!append && category === 'ALL') {
        setCachedData('gallery', {
          items: nextData,
          categories: nextCategories,
          total: nextTotal,
        });
      }
    } catch (err) {
      if (!mountedRef.current || activeCategoryRef.current !== category) return;

      const isTransient = !err.response || err.code === 'ECONNABORTED';
      if (isTransient && attempt < 1) {
        await new Promise((r) => setTimeout(r, 600));
        return fetchGallery({ targetPage, category, append, attempt: attempt + 1 });
      }

      setError(
        err.response?.data?.message ||
          (isTaRef.current
            ? 'சேவையகத்துடன் இணைக்க முடியவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
            : 'Unable to load gallery from the server right now. Please try again.')
      );
    } finally {
      if (slowTimer) clearTimeout(slowTimer);
      if (attempt === 0 && mountedRef.current) {
        setLoading(false);
        setLoadingMore(false);
        setSlowLoad(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchGallery({ targetPage: 1, category: activeCategory, append: false });
  }, [activeCategory, fetchGallery]);

  const handleAutoRefresh = useCallback(() => {
    fetchGallery({ targetPage: 1, category: activeCategoryRef.current, append: false });
  }, [fetchGallery]);

  useAutoRefresh('gallery', handleAutoRefresh);

  const handleCategoryChange = useCallback((cat) => {
    if (cat === activeCategoryRef.current) return;
    setActiveCategory(cat);
    setPage(1);
    if (cat === 'ALL') {
      const cached = normalizeCachedGallery(getCachedData('gallery'));
      if (cached.items.length > 0) {
        setItems(cached.items);
        setTotal(cached.total);
        setLoading(false);
        return;
      }
    }
    setItems([]);
  }, []);

  const handleLoadMore = useCallback(() => {
    if (loadingMore) return;
    fetchGallery({ targetPage: page + 1, category: activeCategory, append: true });
  }, [fetchGallery, loadingMore, page, activeCategory]);

  const categories = useMemo(() => {
    if (serverCategories.length > 0) {
      return ['ALL', ...serverCategories];
    }
    const cats = new Set(items.map((i) => i.category || 'General'));
    return ['ALL', ...Array.from(cats)];
  }, [serverCategories, items]);

  const hasMore = items.length < total;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <div className="inline-flex p-3 rounded-2xl bg-orange-100 text-orange-600 mb-1">
          <Camera size={28} />
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900">
          {t('gallery.title', 'Photo & Media Gallery')}
        </h1>
        <p className="text-gray-500 text-sm">
          {isTa
            ? 'அமைப்பின் முக்கிய நிகழ்வுகள் மற்றும் புகைப்படத் தொகுப்புகள்.'
            : 'Visual memories from state conventions, rallies, and district initiatives.'}
        </p>

        {categories.length > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => handleCategoryChange(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                  activeCategory === cat
                    ? 'bg-orange-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {cat === 'ALL' ? (isTa ? 'அனைத்தும்' : 'All') : cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="space-y-6">
          {slowLoad && (
            <div className="flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-orange-50 border border-orange-200 text-orange-800 text-xs sm:text-sm font-medium">
              <Loader2 size={16} className="animate-spin flex-shrink-0" />
              <span>
                {isTa
                  ? 'சேவையகம் தொடங்குகிறது, தயவுசெய்து சிறிது நேரம் காத்திருக்கவும்...'
                  : 'Waking up the server and loading gallery photos... Please wait a moment.'}
              </span>
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-3 laptop:grid-cols-4 gap-3 sm:gap-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="bg-white rounded-2xl border border-gray-100 h-56 animate-pulse" />
            ))}
          </div>
        </div>
      ) : error && items.length === 0 ? (
        <div className="text-center py-14 px-6 bg-white rounded-3xl border border-red-100 shadow-sm space-y-4 max-w-lg mx-auto">
          <div className="inline-flex p-3 rounded-full bg-red-50 text-red-600">
            <AlertCircle size={28} />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-gray-900">
              {isTa ? 'படங்களை ஏற்ற முடியவில்லை' : 'Gallery Could Not Load'}
            </h2>
            <p className="text-sm text-gray-500">{error}</p>
          </div>
          <button
            onClick={() => fetchGallery({ targetPage: 1, category: activeCategory, append: false })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs sm:text-sm font-semibold transition shadow-sm"
          >
            <RefreshCw size={15} />
            <span>{isTa ? 'மீண்டும் முயற்சிக்கவும்' : 'Retry Now'}</span>
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-gray-100 text-gray-500 text-sm">
          {isTa ? 'தற்போது படங்கள் எதுவும் இல்லை.' : 'No published gallery media yet.'}
        </div>
      ) : (
        <div className="space-y-8">
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs sm:text-sm">
              <span>{error}</span>
              <button
                onClick={() => fetchGallery({ targetPage: 1, category: activeCategory, append: false })}
                className="inline-flex items-center gap-1.5 font-bold underline"
              >
                <RefreshCw size={13} />
                <span>{isTa ? 'புதுப்பிக்கவும்' : 'Retry'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 laptop:grid-cols-4 gap-3 sm:gap-6">
            {items.map((item) => (
              <GalleryCard key={item.id} item={item} isTa={isTa} onSelect={setSelectedItem} />
            ))}
          </div>

          {hasMore && (
            <div className="text-center pt-2">
              <button
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-white border border-gray-200 hover:border-orange-500 hover:text-orange-600 text-gray-800 font-semibold text-sm shadow-sm transition disabled:opacity-60"
              >
                {loadingMore && <Loader2 size={16} className="animate-spin" />}
                <span>
                  {loadingMore
                    ? isTa ? 'ஏற்றுகிறது...' : 'Loading more...'
                    : isTa
                    ? `மேலும் காண்க (${items.length} / ${total})`
                    : `Load More (${items.length} of ${total})`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  {isTa ? selectedItem.titleTa || selectedItem.titleEn : selectedItem.titleEn || 'Media'}
                </h3>
                <p className="text-xs text-gray-400">{selectedItem.category}</p>
              </div>
              <button onClick={closeModal} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh]">
              {selectedItem.mediaType === 'VIDEO' ? (
                <video
                  src={optimizeImageUrl(selectedItem.mediaUrl, { width: null })}
                  controls
                  autoPlay
                  className="max-h-[70vh] w-full"
                />
              ) : (
                <img
                  src={optimizeImageUrl(selectedItem.mediaUrl, { width: 1400 })}
                  alt={selectedItem.titleEn || 'Gallery'}
                  decoding="async"
                  className="max-h-[70vh] object-contain"
                />
              )}
            </div>
            {selectedItem.description && (
              <p className="p-4 text-xs sm:text-sm text-gray-600">{selectedItem.description}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
