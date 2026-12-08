import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { HomePage } from './pages/HomePage';
import { ExplorePage } from './pages/ExplorePage';
import { ListingDetailPage } from './pages/ListingDetailPage';
import { BookingsPage } from './pages/BookingsPage';
import { BookingDetailPage } from './pages/BookingDetailPage';
import { LoginPage } from './pages/LoginPage';
import { HostStudioPage } from './pages/HostStudioPage';
import { HostListingEditorPage } from './pages/HostListingEditorPage';
import { AccountPage } from './pages/AccountPage';
import { AdminConsolePage } from './pages/AdminConsolePage';
import { authApi } from './services/api';
import { useAuthStore } from './stores/authStore';

export function App() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const setUser = useAuthStore((s) => s.setUser);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    Promise.all([authApi.getMe(), authApi.getVerification()])
      .then(([me, verif]) => {
        if (!active) return;
        setUser(me);
        setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
      })
      .catch(() => {
        // 401 refresh & clearAuth handled automatically by apiClient interceptor
      });

    return () => {
      active = false;
    };
  }, [accessToken, setUser, setCapabilities]);

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/listings/:id" element={<ListingDetailPage />} />
        <Route path="/bookings" element={<BookingsPage />} />
        <Route path="/bookings/:id" element={<BookingDetailPage />} />
        <Route path="/host" element={<HostStudioPage />} />
        <Route path="/host/listings/new" element={<HostListingEditorPage />} />
        <Route path="/host/listings/:id/edit" element={<HostListingEditorPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/admin" element={<AdminConsolePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default App;
