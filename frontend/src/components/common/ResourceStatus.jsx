import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

export function SlowServerBanner({ isTa, message }) {
  return (
    <div className="flex items-center justify-center gap-2.5 px-4 py-3 rounded-2xl bg-orange-50 border border-orange-200 text-orange-800 text-xs sm:text-sm font-medium">
      <Loader2 size={16} className="animate-spin flex-shrink-0" />
      <span>
        {message ||
          (isTa
            ? 'சேவையகம் தொடங்குகிறது, தயவுசெய்து சிறிது நேரம் காத்திருக்கவும்...'
            : 'Waking up the server and loading data... Please wait a moment.')}
      </span>
    </div>
  );
}

export function RetryErrorCard({ title, error, onRetry, isTa }) {
  return (
    <div className="text-center py-14 px-6 bg-white rounded-3xl border border-red-100 shadow-sm space-y-4 max-w-lg mx-auto">
      <div className="inline-flex p-3 rounded-full bg-red-50 text-red-600">
        <AlertCircle size={28} />
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-bold text-gray-900">
          {title || (isTa ? 'தகவலை ஏற்ற முடியவில்லை' : 'Unable to Load Content')}
        </h2>
        <p className="text-sm text-gray-500">{error}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs sm:text-sm font-semibold transition shadow-sm"
      >
        <RefreshCw size={15} />
        <span>{isTa ? 'மீண்டும் முயற்சிக்கவும்' : 'Retry Now'}</span>
      </button>
    </div>
  );
}
