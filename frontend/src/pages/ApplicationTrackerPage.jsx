import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const STATUS_LABELS = {
  applied: 'Applied',
  screening: 'Screening',
  round1: 'Round 1',
  round2: 'Round 2',
  round3: 'Round 3',
  interview: 'Final Interview',
  waitlist: 'Waitlisted',
  selected: 'Selected',
  rejected: 'Rejected',
}

const STATUS_TONE = {
  applied: 'text-sky-300 border-sky-500/30 bg-sky-500/10',
  screening: 'text-indigo-300 border-indigo-500/30 bg-indigo-500/10',
  round1: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  round2: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  round3: 'text-orange-300 border-orange-500/30 bg-orange-500/10',
  interview: 'text-teal-300 border-teal-500/30 bg-teal-500/10',
  waitlist: 'text-purple-300 border-purple-500/30 bg-purple-500/10',
  selected: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
  rejected: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
}

export default function ApplicationTrackerPage() {
  const { token } = useAuth()
  const [applications, setApplications] = useState([])
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [conflictBanner, setConflictBanner] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [expandedHistory, setExpandedHistory] = useState(() => new Set())
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [reasonDrafts, setReasonDrafts] = useState({})

  const loadData = useCallback(async () => {
    if (!token) return
    setError('')
    try {
      const headers = { Authorization: `Bearer ${token}` }
      const [appsRes, statsRes] = await Promise.all([
        fetch(`${API_URL}/applications`, { headers }),
        fetch(`${API_URL}/applications/stats`, { headers }),
      ])

      if (!appsRes.ok) {
        const d = await appsRes.json().catch(() => ({}))
        throw new Error(d.message || 'Failed to load applications')
      }

      const appsData = await appsRes.json()
      setApplications(Array.isArray(appsData) ? appsData : [])

      if (statsRes.ok) {
        setStats(await statsRes.json())
      }
    } catch (err) {
      setError(err.message || 'Unable to fetch application tracker')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadData])

  const handleLiveEvent = useCallback(
    (eventType) => {
      if (eventType === 'application:updated') {
        loadData()
      }
    },
    [loadData],
  )

  const handleTransition = async (app, nextStatus) => {
    setBusyId(app._id)
    setConflictBanner('')
    setError('')

    try {
      const reason = (reasonDrafts[app._id] || '').trim() || undefined
      const res = await fetch(`${API_URL}/applications/${app._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          expected_version: app.version || 1,
          ...(reason ? { reason } : {}),
        }),
      })

      const data = await res.json().catch(() => ({}))

      if (res.status === 409) {
        setConflictBanner(
          data.message ||
            'Another update modified this application while you were viewing it. Click Refresh to sync the latest version.',
        )
        return
      }

      if (!res.ok) {
        setError(data.message || 'Could not transition application status')
        return
      }

      setReasonDrafts((prev) => ({ ...prev, [app._id]: '' }))
      await loadData()
    } catch {
      setError('Network error while updating application status')
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (appId) => {
    setBusyId(appId)
    setError('')
    try {
      const res = await fetch(`${API_URL}/applications/${appId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.message || 'Failed to withdraw application')
      }
      setConfirmDeleteId(null)
      await loadData()
    } catch (err) {
      setError(err.message || 'Unable to delete application')
    } finally {
      setBusyId(null)
    }
  }

  const toggleHistory = (appId) => {
    setExpandedHistory((prev) => {
      const next = new Set(prev)
      if (next.has(appId)) next.delete(appId)
      else next.add(appId)
      return next
    })
  }

  return (
    <WorkspaceShell
      title="Application Tracker"
      subtitle="State-machine recruitment pipeline with optimistic version locking and audit history"
      onLiveEvent={handleLiveEvent}
      actions={
        <button
          type="button"
          onClick={() => {
            setConflictBanner('')
            loadData()
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sync</span>
        </button>
      }
    >
      <div className="space-y-6">
        {/* Aggregation KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Applications</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {stats?.total_applications ?? applications.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">In Progress</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-teal-300">
              {stats?.in_progress_count ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Selected</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-300">
              {stats?.selected_count ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Rejected</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-rose-300">
              {stats?.rejected_count ?? 0}
            </p>
          </div>
        </section>

        {conflictBanner && (
          <div className="rounded-xl border border-amber-700/60 bg-amber-950/40 px-4 py-3 text-sm text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{conflictBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setConflictBanner('')
                loadData()
              }}
              className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-semibold hover:bg-amber-300"
            >
              Refresh Latest Version
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-800/60 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-44 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            ))}
          </div>
        ) : applications.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center">
            <h3 className="text-base font-semibold text-white">No active applications yet</h3>
            <p className="text-sm text-slate-400 mt-1">
              Apply to eligible openings from the Jobs directory to track rounds and audit transitions.
            </p>
            <Link
              to="/user/jobs"
              className="inline-block mt-4 px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold"
            >
              Browse Job Openings
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {applications.map((app) => {
              const allowed = Array.isArray(app.allowed_transitions) ? app.allowed_transitions : []
              const historyOpen = expandedHistory.has(app._id)
              const history = Array.isArray(app.status_history) ? app.status_history : []
              const toneClass = STATUS_TONE[app.status] || 'text-slate-300 border-slate-700 bg-slate-800'

              return (
                <article
                  key={app._id}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-base font-semibold text-white">
                          {app.job?.company?.name || 'Company'} — {app.job?.role || 'Role'}
                        </h3>
                        <span className={`px-2.5 py-0.5 rounded-md border text-xs font-medium ${toneClass}`}>
                          {STATUS_LABELS[app.status] || app.status}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          v{app.version || 1}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Applied {app.applied_date ? new Date(app.applied_date).toLocaleDateString() : '—'}
                        {app.job?.ctc ? ` · ${app.job.ctc} LPA` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {confirmDeleteId === app._id ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === app._id}
                            onClick={() => handleDelete(app._id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                          >
                            Confirm Withdraw
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(app._id)}
                          className="p-2 rounded-lg border border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-800/60"
                          aria-label="Withdraw application"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* FSM Transition Controls */}
                  {allowed.length > 0 ? (
                    <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                        <input
                          type="text"
                          value={reasonDrafts[app._id] || ''}
                          onChange={(e) =>
                            setReasonDrafts((prev) => ({ ...prev, [app._id]: e.target.value }))
                          }
                          placeholder="Optional audit note (e.g., Cleared coding test with 2/2 AC)"
                          className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          {allowed.map((nextState) => (
                            <button
                              key={nextState}
                              type="button"
                              disabled={busyId === app._id}
                              onClick={() => handleTransition(app, nextState)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 ${
                                nextState === 'rejected'
                                  ? 'border-rose-800/60 bg-rose-950/40 text-rose-200 hover:bg-rose-900/60'
                                  : nextState === 'selected'
                                    ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60'
                                    : 'border-slate-700 bg-slate-800 text-slate-100 hover:border-teal-500/60 hover:text-teal-200'
                              }`}
                            >
                              {busyId === app._id && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>Move to {STATUS_LABELS[nextState] || nextState}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 pt-2 border-t border-slate-800/80">
                      Terminal stage reached. No further state transitions allowed.
                    </p>
                  )}

                  {/* Audit Trail Drawer */}
                  <div className="pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => toggleHistory(app._id)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
                    >
                      <GitCommitHorizontal className="w-4 h-4" />
                      <span>Audit Trail ({history.length})</span>
                      {historyOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    {historyOpen && (
                      <ol className="mt-3 space-y-2 border-l border-slate-800 pl-4">
                        {history.map((entry, idx) => (
                          <li key={idx} className="text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-slate-200">
                              <span className="font-medium">
                                {entry.from ? `${STATUS_LABELS[entry.from] || entry.from} -> ` : ''}
                                {STATUS_LABELS[entry.to] || entry.to}
                              </span>
                              <span className="text-slate-500">({entry.changed_by_role || 'student'})</span>
                              <span className="inline-flex items-center gap-1 text-slate-500 font-mono tabular-nums">
                                <Clock className="w-3 h-3" />
                                {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '—'}
                              </span>
                            </div>
                            {entry.reason && <p className="text-slate-400 mt-0.5">{entry.reason}</p>}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
