import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar/Navbar';
import Footer from '../components/Footer/Footer';
import api from '../services/api';

const WARMUP_KEY = 'tnmssa_backend_warm_ts';
const WARMUP_INTERVAL_MS = 10 * 60 * 1000;
const STATIC_LANDING_PATHS = new Set(['/', '/about', '/contact', '/state-administration', '/terms']);

export default function PublicLayout() {
  const { pathname } = useLocation();

  useEffect(() => {
    // Only warm backend from static landing routes that do not already make an immediate API request
    if (!STATIC_LANDING_PATHS.has(pathname)) return;
    try {
      const lastWarm = parseInt(sessionStorage.getItem(WARMUP_KEY) || '0', 10);
      if (lastWarm && Date.now() - lastWarm < WARMUP_INTERVAL_MS) return;
      sessionStorage.setItem(WARMUP_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures
    }

    api.get('/health', { timeout: 65000, retries: 0 }).catch(() => {});
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Navbar />
      <main className="flex-grow">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
