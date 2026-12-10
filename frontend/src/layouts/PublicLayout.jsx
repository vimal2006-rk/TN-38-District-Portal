import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from '../components/Navbar/Navbar';
import Footer from '../components/Footer/Footer';
import api from '../services/api';

const WARMUP_KEY = 'tnmssa_backend_warm_ts';
const WARMUP_INTERVAL_MS = 10 * 60 * 1000;

export default function PublicLayout() {
  useEffect(() => {
    try {
      const lastWarm = parseInt(sessionStorage.getItem(WARMUP_KEY) || '0', 10);
      if (lastWarm && Date.now() - lastWarm < WARMUP_INTERVAL_MS) return;
      sessionStorage.setItem(WARMUP_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures
    }

    // Wake sleeping backend instances early while user views the landing page
    api.get('/health', { timeout: 65000 }).catch(() => {});
  }, []);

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
