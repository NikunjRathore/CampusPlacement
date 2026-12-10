import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  Code2,
  ExternalLink,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const CATEGORY_LABELS = {
  all: 'All Tiers',
  fundamental: 'Fundamental',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}

export default function InterviewPrepPage() {
  const { token } = useAuth()
  const [activeTab, setActiveTab] = useState('dsa')
  const [loading, setLoading] = useState(true)
  const [syncingDsa, setSyncingDsa] = useState(false)
  const [error, setError] = useState('')
  const [prep, setPrep] = useState(null)

  // Auto-synced DSA topic filter state
  const [topicCategory, setTopicCategory] = useState('all')
  const [topicSearch, setTopicSearch] = useState('')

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

  const handleSyncDsaFromProfile = async () => {
    if (!token) return
    setSyncingDsa(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/interview-prep/sync-dsa`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || 'Failed to sync DSA topics from LeetCode')
      setPrep((prev) => ({
        ...(prev || {}),
        coding_profile_dsa: data.coding_profile_dsa,
      }))
    } catch (err) {
      setError(err.message)
    } finally {
      setSyncingDsa(false)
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

  const codingDsa = prep?.coding_profile_dsa || {
    leetcode_username: null,
    profile_url: null,
    total_solved: 0,
    easy: 0,
    medium: 0,
    hard: 0,
    last_synced_at: null,
    topics: [],
  }

  const syncedTopics = Array.isArray(codingDsa.topics) ? codingDsa.topics : []
  const maxTopicSolved = syncedTopics.length
    ? Math.max(...syncedTopics.map((t) => t.problems_solved || 0), 1)
    : 1

  const filteredTopics = syncedTopics.filter((item) => {
    const matchesCategory = topicCategory === 'all' || item.category === topicCategory
    const q = topicSearch.trim().toLowerCase()
    const matchesQuery = !q || item.topic?.toLowerCase().includes(q)
    return matchesCategory && matchesQuery
  })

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
      subtitle="Auto-extracted LeetCode DSA topic breakdown and community campus interview experiences"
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
              <span>DSA Breakdown ({syncedTopics.length})</span>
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
            LeetCode Solved: <strong className="text-white">{codingDsa.total_solved ?? 0}</strong>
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
            {/* Auto-Synced Coding Profile Header */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Code2 className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Auto-Extracted DSA Topics
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {codingDsa.leetcode_username ? (
                        <>
                          Synced from LeetCode profile{' '}
                          <span className="font-mono text-slate-200">{codingDsa.leetcode_username}</span>
                          {codingDsa.last_synced_at
                            ? ` · Last updated ${new Date(codingDsa.last_synced_at).toLocaleString()}`
                            : ''}
                        </>
                      ) : (
                        'Connect your LeetCode handle in Coding Profile to automatically populate DSA topics and solved counts.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {codingDsa.profile_url && (
                    <a
                      href={codingDsa.profile_url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <span>LeetCode</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {codingDsa.leetcode_username ? (
                    <button
                      type="button"
                      disabled={syncingDsa}
                      onClick={handleSyncDsaFromProfile}
                      className="px-3.5 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {syncingDsa ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{syncingDsa ? 'Syncing...' : 'Refresh Topics'}</span>
                    </button>
                  ) : (
                    <Link
                      to="/user/coding-profile"
                      className="px-3.5 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <span>Link Coding Profile</span>
                    </Link>
                  )}
                </div>
              </div>

              {codingDsa.leetcode_username && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80">
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <p className="text-[11px] text-slate-400">Total Solved</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
                      {codingDsa.total_solved}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <p className="text-[11px] text-emerald-400">Easy</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                      {codingDsa.easy}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <p className="text-[11px] text-amber-400">Medium</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                      {codingDsa.medium}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                    <p className="text-[11px] text-rose-400">Hard</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                      {codingDsa.hard}
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Filter Strip when topics exist */}
            {syncedTopics.length > 0 && (
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={topicSearch}
                    onChange={(e) => setTopicSearch(e.target.value)}
                    placeholder="Filter synced DSA topics (e.g., Dynamic Programming, Array, Tree)..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-sm text-slate-100"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTopicCategory(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        topicCategory === key
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                          : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Topics Grid or Empty State */}
            {!codingDsa.leetcode_username ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center space-y-3">
                <Code2 className="w-8 h-8 text-slate-600 mx-auto" />
                <h3 className="text-sm font-semibold text-white">No Coding Profile Linked Yet</h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Instead of manually typing DSA topics, link your LeetCode username once in Coding Profile and we will automatically pull your solved count for every topic.
                </p>
                <div className="pt-1">
                  <Link
                    to="/user/coding-profile"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold"
                  >
                    <span>Go to Coding Profile</span>
                  </Link>
                </div>
              </div>
            ) : syncedTopics.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center space-y-3">
                <p className="text-sm text-slate-300">
                  LeetCode account <span className="font-mono text-white">{codingDsa.leetcode_username}</span> is linked, but topic breakdown has not been fetched yet.
                </p>
                <button
                  type="button"
                  disabled={syncingDsa}
                  onClick={handleSyncDsaFromProfile}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold disabled:opacity-60"
                >
                  {syncingDsa ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  <span>Fetch Topic Breakdown from LeetCode</span>
                </button>
              </div>
            ) : filteredTopics.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
                No synced DSA topics match your current filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredTopics.map((topic) => {
                  const solved = topic.problems_solved || 0
                  const pct = Math.max(6, Math.round((solved / maxTopicSolved) * 100))
                  return (
                    <div
                      key={`${topic.category}-${topic.topic}`}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white truncate">{topic.topic}</h3>
                          <p className="text-[11px] text-slate-400 capitalize">{topic.category}</p>
                        </div>
                        <span className="text-sm font-bold font-mono tabular-nums text-teal-300 shrink-0">
                          {solved}
                        </span>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-teal-400" style={{ width: `${pct}%` }} />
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
