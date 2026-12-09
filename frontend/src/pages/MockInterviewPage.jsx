import { useCallback, useEffect, useState } from 'react'
import { Calendar, Clock, Loader2, Plus, Star, Trash2, Users } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

export function MockInterviewPage() {
  const { token } = useAuth()
  const [prep, setPrep] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [company, setCompany] = useState('')
  const [role, setRole] = useState('')
  const [interviewDate, setInterviewDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [durationMinutes, setDurationMinutes] = useState('45')
  const [performanceScore, setPerformanceScore] = useState('80')
  const [rating, setRating] = useState('4')
  const [topicsText, setTopicsText] = useState('')
  const [feedback, setFeedback] = useState('')

  const loadData = useCallback(async () => {
    if (!token) return
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to load mock interviews')
      setPrep(data)
    } catch (err) {
      setError(err.message || 'Unable to load mock interview log')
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

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!company.trim() || !role.trim()) return
    setSaving(true)
    setError('')

    try {
      const topics_covered = topicsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)

      const res = await fetch(`${API_URL}/interview-prep/mocks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          company: company.trim(),
          role: role.trim(),
          interview_date: interviewDate || undefined,
          duration_minutes: Number(durationMinutes) || 45,
          performance_score: Number(performanceScore) || 75,
          rating: Number(rating) || 4,
          topics_covered,
          interviewer_feedback: feedback.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to save mock interview session')

      setCompany('')
      setRole('')
      setTopicsText('')
      setFeedback('')
      await loadData()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (mockId) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep/mocks/${mockId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error('Failed to remove mock interview session')
      await loadData()
    } catch (err) {
      setError(err.message)
    }
  }

  const mocks = prep?.mock_interviews || []

  return (
    <WorkspaceShell
      title="Mock Interviews"
      subtitle="Schedule and log peer or mentor mock interviews persisted in MongoDB"
    >
      <div className="space-y-6">
        {/* Summary KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Mock Sessions</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {prep?.total_mock_interviews ?? mocks.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Average Performance Score</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-teal-300">
              {prep?.average_interview_score ?? 0}
              <span className="text-sm font-normal text-slate-500"> / 100</span>
            </p>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-rose-800/60 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Log Session Form */}
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-white">Log a Mock Interview Session</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Target Company (e.g., Atlassian)"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
            />
            <input
              type="text"
              required
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Role (e.g., SDE Intern)"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
            />
            <input
              type="date"
              value={interviewDate}
              onChange={(e) => setInterviewDate(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Duration (mins)</label>
              <input
                type="number"
                min="10"
                max="240"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Score (0-100)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={performanceScore}
                onChange={(e) => setPerformanceScore(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Self/Peer Rating (1-5)</label>
              <input
                type="number"
                min="1"
                max="5"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Topics Covered</label>
              <input
                type="text"
                value={topicsText}
                onChange={(e) => setTopicsText(e.target.value)}
                placeholder="Trees, System Design"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
              />
            </div>
          </div>

          <textarea
            rows={2}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Interviewer feedback, edge cases missed, and follow-up action items..."
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Save Mock Session</span>
            </button>
          </div>
        </form>

        {/* Sessions List */}
        {loading ? (
          <div className="h-40 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse" />
        ) : mocks.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center">
            <Users className="w-8 h-8 text-slate-600 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-white">No mock sessions recorded yet</h3>
            <p className="text-sm text-slate-400 mt-1">
              Log your peer or mentor practice interviews above to track score trends over time.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {mocks.map((mock) => (
              <article
                key={mock._id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      {mock.company} — {mock.role}
                    </h3>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 mt-1">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Calendar className="w-3.5 h-3.5" />
                        {mock.interview_date ? new Date(mock.interview_date).toLocaleDateString() : '—'}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {mock.duration_minutes ?? 45} min
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-300">
                        <Star className="w-3.5 h-3.5" />
                        {mock.rating ?? 0}/5
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-lg font-bold font-mono tabular-nums text-teal-300">
                      {mock.performance_score ?? 0}%
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(mock._id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300"
                      aria-label="Delete mock interview"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {Array.isArray(mock.topics_covered) && mock.topics_covered.length > 0 && (
                  <p className="text-xs text-slate-400">
                    <span className="text-slate-300 font-medium">Topics: </span>
                    {mock.topics_covered.join(', ')}
                  </p>
                )}

                {mock.interviewer_feedback && (
                  <p className="text-sm text-slate-300 leading-relaxed">{mock.interviewer_feedback}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}

export default MockInterviewPage