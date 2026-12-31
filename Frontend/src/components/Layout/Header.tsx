import { Link } from 'react-router-dom';
import { Radar } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
export default function Header() {
  const { user, isAuthenticated, logout } = useAuth();
  return (
    <header className="fixed inset-x-0 top-0 z-50 h-16 border-b border-[#d6ddd1] bg-[#f6f6f0] text-[#153f34]">
      <nav
        aria-label="Main navigation"
        className="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-[4.4vw]"
      >
        <Link to="/" className="flex items-center gap-2 text-2xl font-bold tracking-tighter">
          <Radar size={27} />
          Jobify
        </Link>
        <div className="flex items-center gap-3 text-sm sm:gap-6 overflow-x-auto whitespace-nowrap">
          {isAuthenticated ? (
            <>
              <Link to="/resumes">Resumes</Link>
              <Link to="/applications">Applications</Link>
              <Link to="/schedule">Schedule</Link>
              <Link to="/organizer">Organizer</Link>
              <Link to="/mail">Mail</Link>
              <Link to="/assistant">Assistant</Link>
              <Link to="/analytics">Analytics</Link>
              <Link to="/library">Library</Link>
              <Link to="/profile">Profile</Link>
              <Link to="/account-data">Account data</Link>
              {user?.role === 'ADMIN' && (
                <>
                  <Link to="/operations">Collection</Link>
                  <Link to="/admin">Admin</Link>
                </>
              )}
              <button onClick={() => logout.mutate(false)}>Sign out</button>
            </>
          ) : (
            <>
              <Link to="/login">Sign in</Link>
              <Link className="rounded bg-[#193e34] px-3 py-2 text-white" to="/register">
                Create account
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
