import { Routes, Route, Navigate } from 'react-router-dom';
import { Loader, useThemeSync } from '@cue-bot/ui';
import { useMe } from './lib/useAuth.ts';
import Layout from './components/Layout.tsx';
import LoginPage from './pages/LoginPage.tsx';
import TournamentsPage from './pages/TournamentsPage.tsx';
import TournamentDetailPage from './pages/TournamentDetailPage.tsx';
import MatchDetailPage from './pages/MatchDetailPage.tsx';
import UsersPage from './pages/UsersPage.tsx';
import UserDetailPage from './pages/UserDetailPage.tsx';
import VenuesPage from './pages/VenuesPage.tsx';
import LeaderboardPage from './pages/LeaderboardPage.tsx';
import FederationsPage from './pages/FederationsPage.tsx';
import FederationDetailPage from './pages/FederationDetailPage.tsx';
import { FederationProvider } from './lib/federation.tsx';

export default function App() {
  useThemeSync();
  const { data, isLoading } = useMe();
  const isAuthenticated = !!data?.user;

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <Loader label="Загрузка..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  return (
    <FederationProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Navigate to="/tournaments" replace />} />
          <Route path="/tournaments" element={<TournamentsPage />} />
          <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
          <Route path="/matches/:id" element={<MatchDetailPage />} />
          <Route path="/venues" element={<VenuesPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/users/:id" element={<UserDetailPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/federations" element={<FederationsPage />} />
          <Route path="/federations/:id" element={<FederationDetailPage />} />
          <Route path="*" element={<Navigate to="/tournaments" replace />} />
        </Routes>
      </Layout>
    </FederationProvider>
  );
}
