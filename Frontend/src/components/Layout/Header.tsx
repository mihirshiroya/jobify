import { NavLink, Link, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { Radar, Menu, X, Bell } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

const primary = [
  ['/', 'Jobs'],
  ['/applications', 'Applications'],
  ['/resumes', 'Resumes'],
  ['/library', 'Library'],
  ['/schedule', 'Schedule'],
];
const tools = [
  ['/applications?view=saved', 'Saved jobs'],
  ['/organizer', 'Documents & contacts'],
  ['/analytics', 'Analytics'],
  ['/mail', 'Mail'],
  ['/assistant', 'Career assistant'],
  ['/profile', 'Profile'],
  ['/security', 'Security'],
  ['/account-data', 'Account data'],
];
export default function Header() {
  const { user, isAuthenticated, logout } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const { pathname } = useLocation();
  const links =
    user?.role === 'ADMIN'
      ? [...tools, ['/operations', 'Collection'], ['/admin', 'Administration']]
      : tools;
  return (
    <header
      className="fixed inset-x-0 top-0 z-50 h-16 border-b border-[#d6ddd1] bg-[#f6f6f0] text-[#153f34]"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setExpanded(false);
      }}
    >
      <nav
        aria-label="Main navigation"
        className="relative mx-auto flex h-full max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-[4.4vw]"
      >
        <Link
          to="/"
          onClick={() => setExpanded(false)}
          className="flex items-center gap-2 text-2xl font-bold tracking-tighter"
        >
          <Radar size={27} />
          Jobify
        </Link>
        {isAuthenticated ? (
          <>
            <div className="hidden lg:flex gap-6 h-full text-sm">
              {primary.map(([url, name]) => (
                <NavLink
                  end
                  to={url}
                  key={url}
                  onClick={() => setExpanded(false)}
                  className={
                    'flex items-center border-b-2 ' +
                    (pathname === url
                      ? 'border-emerald-800 font-semibold'
                      : 'border-transparent')
                  }
                >
                  {name}
                </NavLink>
              ))}
            </div>
            <div className="flex gap-4 items-center">
              <Link
                aria-label="Notifications"
                to="/notifications"
                onClick={() => setExpanded(false)}
              >
                <Bell size={20} />
              </Link>
              <button
                className="flex gap-2 items-center text-sm font-medium px-3 py-2 rounded-md border border-stone-300"
                aria-expanded={expanded}
                aria-controls="tools"
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <X size={18} /> : <Menu size={18} />} Menu
              </button>
            </div>
            {expanded && (
              <>
                <button
                  aria-label="Close navigation"
                  className="fixed inset-x-0 bottom-0 top-16 bg-black/10"
                  onClick={() => setExpanded(false)}
                />
                <div
                  id="tools"
                  className="absolute right-3 sm:right-[4.4vw] top-16 max-h-[calc(100dvh-5rem)] overflow-auto bg-white p-3 rounded-xl shadow-xl w-64 text-sm"
                >
                  {[...primary, ...links].map(([url, name], i) => (
                    <Link
                      key={url}
                      className={
                        'block rounded p-2 hover:bg-stone-100 ' +
                        (i < primary.length ? 'lg:hidden' : '')
                      }
                      to={url}
                      onClick={() => setExpanded(false)}
                    >
                      {name}
                    </Link>
                  ))}
                  <button
                    className="text-left border-t w-full mt-2 p-2"
                    onClick={() => {
                      setExpanded(false);
                      logout.mutate(false);
                    }}
                  >
                    Sign out
                  </button>
                </div>
              </>
            )}
          </>
        ) : (
          <div className="flex items-center gap-3 text-sm">
            <Link to="/login">Sign in</Link>
            <Link
              className="rounded bg-[#193e34] px-3 py-2 text-white"
              to="/register"
            >
              Create account
            </Link>
          </div>
        )}
      </nav>
    </header>
  );
}
