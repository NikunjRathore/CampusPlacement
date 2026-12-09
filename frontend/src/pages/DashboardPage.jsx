import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import { ArrowRight } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import WorkspaceShell from '../components/WorkspaceShell'

const API_URL = import.meta.env.VITE_API_URL || '/api'

function DashboardPage() {
  const navigate = useNavigate()
  const { user, token } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [appStats, setAppStats] = useState({
    total_applications: 0,
    in_progress_count: 0,
    selected_count: 0,
    rejected_count: 0,
  })
  const [readinessScore, setReadinessScore] = useState(user?.placement_readiness_score ?? 0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadDashboard = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    const headers = { Authorization: `Bearer ${token}` }

    const [notifRes, statsRes, readinessRes] = await Promise.allSettled([
      axios.get(`${API_URL}/notifications/feed`, { headers }),
      axios.get(`${API_URL}/applications/stats`, { headers }),
      axios.get(`${API_URL}/readiness/score`, { headers }),
    ])

    if (notifRes.status === 'fulfilled' && Array.isArray(notifRes.value.data)) {
      setNotifications(notifRes.value.data)
    } else {
      setError('Could not load latest placement notifications.')
    }

    if (statsRes.status === 'fulfilled' && statsRes.value.data) {
      setAppStats(statsRes.value.data)
    }

    if (readinessRes.status === 'fulfilled' && typeof readinessRes.value.data?.total_score === 'number') {
      setReadinessScore(readinessRes.value.data.total_score)
    }

    setLoading(false)
  }, [token])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDashboard()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadDashboard])

  const handleLiveEvent = useCallback((eventType, payload) => {
    setNotifications((prev) => {
      const id = payload._id || payload.eventId
      if (prev.some((n) => (n._id || n.eventId) === id)) return prev
      return [
        {
          _id: id,
          title: payload.title || 'Placement Update',
          message: payload.message,
          type: payload.type || 'info',
          createdAt: payload.sentAt || new Date().toISOString(),
        },
        ...prev,
      ]
    })

    if (eventType === 'application:updated') {
      loadDashboard()
    }
  }, [loadDashboard])

  const kpis = [
    { label: 'Readiness Score', value: `${readinessScore}/100`, tone: 'text-teal-400' },
    { label: 'Applications', value: appStats.total_applications ?? 0, tone: 'text-white' },
    { label: 'Active Rounds', value: appStats.in_progress_count ?? 0, tone: 'text-amber-400' },
    { label: 'Offers Selected', value: appStats.selected_count ?? 0, tone: 'text-emerald-400' },
  ]

  const shortcuts = [
    {
      title: 'Browse Eligible Drives',
      desc: 'Filter openings server-side by CGPA, branch, and graduation year.',
      path: '/user/jobs',
    },
    {
      title: 'Resume ATS Lab',
      desc: 'Run queued Gemini evaluation with instant keyword match and version diffs.',
      path: '/user/resume',
    },
    {
      title: 'Application Pipeline',
      desc: 'Track round transitions with FSM validation and full audit history.',
      path: '/user/applications',
    },
    {
      title: 'Coding Profile Sync',
      desc: 'Auto-sync GitHub repositories and LeetCode problem counts with TTL caching.',
      path: '/user/coding-profile',
    },
    {
      title: 'Interview Prep',
      desc: 'Log DSA topic progress and read peer interview experiences.',
      path: '/user/interview-prep',
    },
    {
      title: 'Mock Interviews',
      desc: 'Record peer/self mock sessions, scores, and actionable feedback.',
      path: '/user/mock-interview',
    },
  ]

  return (
    <WorkspaceShell
      title="Dashboard"
      subtitle="Placement readiness, active drives, and live updates"
      onLiveEvent={handleLiveEvent}
      actions={
        <button
          type="button"
          onClick={() => navigate('/user/jobs')}
          className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white transition-colors whitespace-nowrap"
        >
          Browse Drives
        </button>
      }
    >
      <section className="mb-8">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-slate-800/80">
          <div>
            <p className="text-xs font-medium text-teal-400">
              {user?.department || 'Department not set'} · Class of {user?.gradYear || '—'} · CGPA{' '}
              <span className="font-mono tabular-nums">{user?.cgpa ?? '—'}</span>
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Welcome back, {user?.name || 'Student'}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => navigate('/user/profile')}
            className="text-xs font-medium text-slate-300 hover:text-teal-300 transition-colors"
          >
            Update academic profile →
          </button>
        </div>

        {/* KPI Strip */}
        <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <p className="text-xs font-medium text-slate-400">{item.label}</p>
              <p className={`mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums ${item.tone}`}>
                {loading ? '—' : item.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-3">
        {/* Live Notifications Feed */}
        <section className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <h2 className="text-base font-semibold text-white">Placement Feed</h2>
            <span className="text-xs text-slate-400">Live stream connected</span>
          </div>

          {error && (
            <p className="mt-4 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          {loading ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-lg bg-slate-800/50 animate-pulse" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-400">No placement announcements yet.</p>
              <p className="text-xs text-slate-500 mt-1">
                Eligible campus drives and application updates will appear here in real time.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-800/80">
              {notifications.slice(0, 8).map((n) => (
                <li key={n._id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100">{n.title || 'Announcement'}</p>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{n.message}</p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {n.createdAt ? new Date(n.createdAt).toLocaleDateString() : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Quick Actions */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-base font-semibold text-white pb-4 border-b border-slate-800">
            Workspace Tools
          </h2>
          <div className="mt-4 divide-y divide-slate-800/80">
            {shortcuts.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                className="w-full py-3.5 text-left flex items-start justify-between gap-3 group"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-200 group-hover:text-teal-300 transition-colors">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-teal-300 mt-0.5 shrink-0 transition-colors" />
              </button>
            ))}
          </div>
        </section>
      </div>
    </WorkspaceShell>
  )
}

export default DashboardPage