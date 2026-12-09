import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  Briefcase,
  Code2,
  FileText,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Target,
  User,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/user/dashboard', icon: LayoutDashboard },
  { label: 'Jobs', path: '/user/jobs', icon: Briefcase },
  { label: 'Applications', path: '/user/applications', icon: Target },
  { label: 'Resume ATS', path: '/user/resume', icon: FileText },
  { label: 'Coding Profile', path: '/user/coding-profile', icon: Code2 },
  { label: 'Readiness', path: '/user/readiness', icon: Gauge },
  { label: 'Interview Prep', path: '/user/interview-prep', icon: MessageSquare },
  { label: 'Mock Interviews', path: '/user/mock-interview', icon: Users },
  { label: 'Placement Stats', path: '/user/stats', icon: BarChart3 },
  { label: 'Profile', path: '/user/profile', icon: User },
]

export default function WorkspaceShell({ title, subtitle, actions, onLiveEvent, children }) {
  const { user, token, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [liveAlerts, setLiveAlerts] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const seenEventIdsRef = useRef(new Set())
  const onLiveEventRef = useRef(onLiveEvent)

  useEffect(() => {
    onLiveEventRef.current = onLiveEvent
  }, [onLiveEvent])

  useEffect(() => {
    if (!token) return undefined

    let source = null
    let reconnectTimer = null
    let cancelled = false

    const handleIncoming = (eventType, rawEvent) => {
      try {
        const parsed = JSON.parse(rawEvent.data)
        const id = parsed.eventId || rawEvent.lastEventId || `${eventType}:${Date.now()}`
        if (seenEventIdsRef.current.has(id)) return
        seenEventIdsRef.current.add(id)

        setLiveAlerts((prev) => [{ ...parsed, eventType, id }, ...prev].slice(0, 20))
        setUnreadCount((c) => c + 1)
        if (onLiveEventRef.current) {
          onLiveEventRef.current(eventType, parsed)
        }
      } catch {
        // Ignore malformed keepalive frames
      }
    }

    const connect = () => {
      if (cancelled) return
      const streamUrl = `${API_URL}/notifications/stream?token=${encodeURIComponent(token)}`
      source = new EventSource(streamUrl)

      source.addEventListener('job:published', (e) => handleIncoming('job:published', e))
      source.addEventListener('application:updated', (e) => handleIncoming('application:updated', e))
      source.addEventListener('notification:created', (e) => handleIncoming('notification:created', e))

      source.onerror = () => {
        if (source) {
          source.close()
          source = null
        }
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 5000)
        }
      }
    }

    connect()

    return () => {
      cancelled = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (source) source.close()
    }
  }, [token])

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col border-r border-slate-800/90 bg-slate-950 shrink-0">
        <div className="h-16 px-5 flex items-center border-b border-slate-800/90">
          <Link
            to="/user/dashboard"
            className="text-base font-bold tracking-tight text-white whitespace-nowrap"
          >
            CampusPlacement
          </Link>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = location.pathname === item.path
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
          {user?.role === 'admin' && (
            <Link
              to="/admin"
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-amber-300 hover:bg-slate-900 transition-colors mt-4 border border-transparent"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span>Admin Console</span>
            </Link>
          )}
        </nav>
        <div className="p-4 border-t border-slate-800/90">
          <div className="text-xs text-slate-400 truncate mb-2">{user?.email}</div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-slate-950 border-r border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <span className="text-base font-bold text-white">CampusPlacement</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const active = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-teal-500/15 text-teal-300' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                )
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-900 text-xs font-semibold text-slate-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
          <button
            type="button"
            aria-label="Dismiss menu"
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:text-white"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="hidden sm:inline">Workspace</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="text-slate-200 font-medium truncate">{title}</span>
              </div>
              {subtitle && <p className="text-xs text-slate-500 truncate hidden md:block">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {actions}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen((v) => !v)
                  setUnreadCount(0)
                }}
                className="relative p-2 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors"
                aria-label="Live notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-teal-500 text-slate-950 text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {drawerOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-800 bg-slate-900 shadow-2xl p-4 z-40">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <span className="text-sm font-semibold text-white">Live Alerts</span>
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-3 space-y-2 max-h-72 overflow-y-auto">
                    {liveAlerts.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">
                        Connected to live placement stream. New eligible drives and status changes will appear here immediately.
                      </p>
                    ) : (
                      liveAlerts.map((alert) => (
                        <div key={alert.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                          <p className="text-xs font-semibold text-teal-300">{alert.title || 'Update'}</p>
                          <p className="text-xs text-slate-300 mt-1">{alert.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
