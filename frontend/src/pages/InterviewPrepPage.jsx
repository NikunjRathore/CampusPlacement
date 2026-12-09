import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Loader2, MessageSquare, Plus, Search, Trash2 } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

export default function InterviewPrepPage() {
  const { token } = useAuth()
  const [activeTab, setActiveTab] = useState('dsa')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [prep, setPrep] = useState(null)

  // DSA form state
  const [topicName, setTopicName] = useState('')
  const [easyCount, setEasyCount] = useState('5')
  const [mediumCount, setMediumCount] = useState('5')
  const [hardCount, setHardCount] = useState('2')
  const [proficiency, setProficiency] = useState('intermediate')
  const [savingDsa, setSavingDsa] = useState(false)

  // Experience form + filter state
  const [expSearch, setExpSearch] = useState('')
  const [expDifficulty, setExpDifficulty] = useState('')
  const [expCompany, setExpCompany] = useState('')
  const [expRole, setExpRole] = useState('')
  const [expDiffForm, setExpDiffForm] = useState('medium')
  const [expResult, setExpResult] = useState('selected')
  const [expTopics, setExpTopics] = useState('')
  const [expDesc, setExpDesc] = useState('')
  const [savingExp, setSavingExp] = useState(false)

  const loadPrep = useCallback(async () => {
    if (!token) return
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to load interview prep data')
      setPrep(data)
    } catch (err) {
      setError(err.message || 'Unable to fetch interview prep')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPrep()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadPrep])

  const handleUpsertDsa = async (e) => {
    e.preventDefault()
    if (!topicName.trim()) return
    setSavingDsa(true)
    setError('')
    try {
      const easy = Number(easyCount) || 0
      const medium = Number(mediumCount) || 0
      const hard = Number(hardCount) || 0
      const res = await fetch(`${API_URL}/interview-prep/dsa`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          topic: topicName.trim(),
          easy_count: easy,
          medium_count: medium,
          hard_count: hard,
          problems_solved: easy + medium + hard,
          proficiency,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to save DSA topic')
      setTopicName('')
      await loadPrep()
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingDsa(false)
    }
  }

  const handleDeleteDsa = async (topicId) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep/dsa/${topicId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error('Failed to remove topic')
      await loadPrep()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleAddExperience = async (e) => {
    e.preventDefault()
    if (!expCompany.trim() || !expRole.trim() || expDesc.trim().length < 10) {
      setError('Company, role, and a description of at least 10 characters are required.')
      return
    }
    setSavingExp(true)
    setError('')
    try {
      const topics_asked = expTopics
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)

      const res = await fetch(`${API_URL}/interview-prep/experiences`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          company: expCompany.trim(),
          role: expRole.trim(),
          difficulty: expDiffForm,
          result: expResult,
          topics_asked,
          experience_description: expDesc.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to publish experience')
      setExpCompany('')
      setExpRole('')
      setExpTopics('')
      setExpDesc('')
      await loadPrep()
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingExp(false)
    }
  }

  const handleDeleteExperience = async (expId) => {
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep/experiences/${expId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error('Failed to delete experience')
      await loadPrep()
    } catch (err) {
      setError(err.message)
    }
  }

  const dsaTopics = prep?.dsa_topics || []
  const communityExperiences = (prep?.community_experiences || []).filter((item) => {
    const matchesDiff = !expDifficulty || item.difficulty === expDifficulty
    const q = expSearch.trim().toLowerCase()
    const matchesSearch =
      !q ||
      item.company?.toLowerCase().includes(q) ||
      item.role?.toLowerCase().includes(q) ||
      item.experience_description?.toLowerCase().includes(q)
    return matchesDiff && matchesSearch
  })

  return (
    <WorkspaceShell
      title="Interview Prep"
      subtitle="Track DSA topic mastery and share real campus interview experiences"
    >
      <div className="space-y-6">
        {/* Summary & Tab Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('dsa')}
              className={`px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors ${
                activeTab === 'dsa'
                  ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>DSA Topics ({dsaTopics.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('experiences')}
              className={`px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors ${
                activeTab === 'experiences'
                  ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Interview Experiences ({(prep?.community_experiences || []).length})</span>
            </button>
          </div>

          <div className="text-xs text-slate-400 font-mono tabular-nums">
            Total Problems Logged: <strong className="text-white">{prep?.total_problems_solved ?? 0}</strong>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-800/60 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="h-48 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse" />
        ) : activeTab === 'dsa' ? (
          <div className="space-y-6">
            <form
              onSubmit={handleUpsertDsa}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-white">Log or Update DSA Topic</h2>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                <input
                  type="text"
                  required
                  value={topicName}
                  onChange={(e) => setTopicName(e.target.value)}
                  placeholder="Topic (e.g., Dynamic Programming)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                />
                <input
                  type="number"
                  min="0"
                  value={easyCount}
                  onChange={(e) => setEasyCount(e.target.value)}
                  placeholder="Easy"
                  aria-label="Easy count"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
                />
                <input
                  type="number"
                  min="0"
                  value={mediumCount}
                  onChange={(e) => setMediumCount(e.target.value)}
                  placeholder="Medium"
                  aria-label="Medium count"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
                />
                <input
                  type="number"
                  min="0"
                  value={hardCount}
                  onChange={(e) => setHardCount(e.target.value)}
                  placeholder="Hard"
                  aria-label="Hard count"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
                />
                <select
                  value={proficiency}
                  onChange={(e) => setProficiency(e.target.value)}
                  aria-label="Proficiency level"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingDsa}
                  className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {savingDsa ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Save Topic Progress</span>
                </button>
              </div>
            </form>

            {dsaTopics.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
                No DSA topics logged yet. Add your first topic above to start persisting your progress.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {dsaTopics.map((topic) => {
                  const pct = Math.min(100, Math.round(((topic.problems_solved || 0) / 50) * 100))
                  return (
                    <div
                      key={topic._id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-semibold text-white">{topic.topic}</h3>
                          <p className="text-xs text-slate-400 capitalize">{topic.proficiency}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteDsa(topic._id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300"
                          aria-label={`Remove ${topic.topic}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-teal-400" style={{ width: `${pct}%` }} />
                      </div>

                      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-300">
                        <span>Total: {topic.problems_solved}</span>
                        <span>
                          E:{topic.easy_count ?? 0} · M:{topic.medium_count ?? 0} · H:{topic.hard_count ?? 0}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Share Experience Form */}
            <form
              onSubmit={handleAddExperience}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-white">Share an Interview Experience</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={expCompany}
                  onChange={(e) => setExpCompany(e.target.value)}
                  placeholder="Company"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={expRole}
                  onChange={(e) => setExpRole(e.target.value)}
                  placeholder="Role (e.g., SDE Intern)"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                />
                <select
                  value={expDiffForm}
                  onChange={(e) => setExpDiffForm(e.target.value)}
                  aria-label="Interview difficulty"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <select
                  value={expResult}
                  onChange={(e) => setExpResult(e.target.value)}
                  aria-label="Interview outcome"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
                >
                  <option value="selected">Selected</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
              <input
                type="text"
                value={expTopics}
                onChange={(e) => setExpTopics(e.target.value)}
                placeholder="Topics asked (comma-separated, e.g., Graphs, OS, DBMS)"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
              />
              <textarea
                rows={3}
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Describe rounds, questions asked, and preparation tips (minimum 10 characters)..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingExp}
                  className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {savingExp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Publish Experience</span>
                </button>
              </div>
            </form>

            {/* Filter Community Experiences */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  placeholder="Search company, role, or notes..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-sm text-slate-100"
                />
              </div>
              <select
                value={expDifficulty}
                onChange={(e) => setExpDifficulty(e.target.value)}
                aria-label="Filter experiences by difficulty"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-sm text-slate-100"
              >
                <option value="">All Difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>

            {communityExperiences.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
                No interview experiences match your filter yet.
              </div>
            ) : (
              <div className="space-y-4">
                {communityExperiences.map((exp) => (
                  <article
                    key={exp._id}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          {exp.company} — {exp.role}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Shared by {exp.author_name}
                          {exp.author_dept ? ` (${exp.author_dept})` : ''} · Difficulty:{' '}
                          <span className="capitalize text-slate-200">{exp.difficulty}</span> · Outcome:{' '}
                          <span className="capitalize text-teal-300">{exp.result}</span>
                        </p>
                      </div>
                      {exp.is_owner && (
                        <button
                          type="button"
                          onClick={() => handleDeleteExperience(exp._id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300"
                          aria-label="Delete your shared experience"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                      {exp.experience_description}
                    </p>
                    {Array.isArray(exp.topics_asked) && exp.topics_asked.length > 0 && (
                      <p className="text-xs text-slate-400 pt-1">
                        <span className="text-slate-300 font-medium">Topics: </span>
                        {exp.topics_asked.join(', ')}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
