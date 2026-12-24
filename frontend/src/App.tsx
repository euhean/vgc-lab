import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth';
import { useAuth } from './auth-context';
import ServerStatus from './components/ServerStatus';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import RecoverPage from './pages/RecoverPage';

// The team pages need the Pokédex and damage calc data (several MB), so they load on demand.
const TeamPage = lazy(() => import('./pages/TeamPage'));
const SharedTeamPage = lazy(() => import('./pages/SharedTeamPage'));
const BattlePage = lazy(() => import('./pages/BattlePage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));


function Header() {
  const { user, logout } = useAuth();
  const onLoginPage = useLocation().pathname === '/login';
  return (
    <header className="header">
      <Link to="/" className="brand">VGC Lab</Link>
      {user ? (
        <div className="row">
          <Link to="/account" className="muted" title="Account and security">{user.username}</Link>
          <button className="ghost" onClick={logout}>Log out</button>
        </div>
      ) : (
        !onLoginPage && <Link to="/login" className="ghost button">Log in</Link>
      )}
    </header>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Header />
        <main className="main">
          <ServerStatus />
          <Suspense fallback={<p className="muted center">Loading…</p>}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/recover" element={<RecoverPage />} />
              <Route path="/account" element={<RequireAuth><AccountPage /></RequireAuth>} />
              <Route path="/" element={<RequireAuth><HomePage /></RequireAuth>} />
              <Route path="/teams/:id" element={<RequireAuth><TeamPage /></RequireAuth>} />
              <Route path="/teams/:id/battle/:opponentId" element={<RequireAuth><BattlePage /></RequireAuth>} />
              <Route path="/t/:shareId" element={<SharedTeamPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        <footer className="footer muted">
          Fan project for learning purposes. Pokémon and all related names and images are © Nintendo, Game Freak and The Pokémon Company.
          Data and sprites from Pokémon Showdown.
        </footer>
      </AuthProvider>
    </BrowserRouter>
  );
}
