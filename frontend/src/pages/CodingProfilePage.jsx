import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Code2, ExternalLink, GitBranch, Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const SOURCE_LABELS = {
  live: 'Live Sync',
  cache: 'Cached (6h TTL)',
  fallback: 'Fallback — Retained Data',
  manual: 'Manual Entry',
}

export default function CodingProfilePage() {
  const { token } = useAuth()

  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [savingManual, setSavingManual] = useState(false)
  const [banner, setBanner] = useState(null)
  const [syncResults, setSyncResults] = useState(null)

  const [githubUsername, setGithubUsername] = useState('')
  const [leetcodeUsername, setLeetcodeUsername] = useState('')
  const [forceRefresh, setForceRefresh] = useState(false)

  const [codechefUser, setCodechefUser] = useState('')
  const [codechefRating, setCodechefRating] = useState('')
  const [hackerrankUser, setHackerrankUser] = useState('')
  const [hackerrankRating, setHackerrankRating] = useState('')

  const hydrateForm = (data) => {
    setGithubUsername(data?.github?.username || '')
    setLeetcodeUsername(data?.leetcode?.username || '')
    setCodechefUser(data?.codechef?.username || '')
    setCodechefRating(data?.codechef?.rating ? String(data.codechef.rating) : '')
    setHackerrankUser(data?.hackerrank?.username || '')
    setHackerrankRating(data?.hackerrank?.rating ? String(data.hackerrank.rating) : '')
  }

  const fetchProfile = useCallback(async () => {
    if (!token) return
    try {
      const res = await fetch(`${API_URL}/coding-profile`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        setProfile(data)
        hydrateForm(data)
      }
    } catch {
      // Initial empty profile is valid
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchProfile()
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchProfile])

  const handleSync = async (e) => {
    e.preventDefault()
    if (!githubUsername.trim() && !leetcodeUsername.trim()) {
      setBanner({ tone: 'error', text: 'Enter at least a GitHub or LeetCode username to sync.' })
      return
    }

    setSyncing(true)
    setBanner(null)
    try {
      const res = await fetch(`${API_URL}/coding-profile/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          githubUsername: githubUsername.trim() || undefined,
          leetcodeUsername: leetcodeUsername.trim() || undefined,
          forceRefresh,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.message || 'Profile sync failed')
      }

      setProfile(data.profile)
      setSyncResults(data.syncResults || null)
      hydrateForm(data.profile)
      setForceRefresh(false)

      const hadFallback = Object.values(data.syncResults || {}).some((r) => r?.source === 'fallback')
      setBanner({
        tone: hadFallback ? 'warning' : 'success',
        text: hadFallback
          ? 'Sync finished with partial fallback. Available metrics were updated and prior records retained.'
          : 'Profiles synced and overall coding score recalculated.',
      })
    } catch (err) {
      setBanner({ tone: 'error', text: err.message || 'Unable to sync external profiles' })
    } finally {
      setSyncing(false)
    }
  }

  const handleManualSave = async (e) => {
    e.preventDefault()
    setSavingManual(true)
    setBanner(null)
    try {
      const res = await fetch(`${API_URL}/coding-profile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          codechef: {
            username: codechefUser.trim(),
            rating: Number(codechefRating) || 0,
          },
          hackerrank: {
            username: hackerrankUser.trim(),
            rating: Number(hackerrankRating) || 0,
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.message || 'Could not save manual profiles')
      }
      setProfile(data)
      setBanner({ tone: 'success', text: 'CodeChef and HackerRank metrics saved.' })
    } catch (err) {
      setBanner({ tone: 'error', text: err.message || 'Save failed' })
    } finally {
      setSavingManual(false)
    }
  }

  const ghMeta = syncResults?.github || profile?.sync_metadata?.github
  const lcMeta = syncResults?.leetcode || profile?.sync_metadata?.leetcode

  return (
    <WorkspaceShell
      title="Coding Profile"
      subtitle="Parallel GitHub & LeetCode sync with 6-hour TTL caching and graceful degradation"
    >
      <div className="space-y-6">
        {banner && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
              banner.tone === 'success'
                ? 'bg-emerald-950/50 border-emerald-700/50 text-emerald-200'
                : banner.tone === 'warning'
                  ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                  : 'bg-rose-950/50 border-rose-700/50 text-rose-200'
            }`}
          >
            {banner.tone === 'error' ? (
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* Sync Form & Overall Score */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSync}
            className="lg:col-span-8 rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-white">One-Click Live Profile Sync</h2>
              <p className="text-xs text-slate-400 mt-1">
                Fetches public GitHub repositories/followers and LeetCode problem counts/rating in parallel with automatic retry and 6-hour database caching.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  GitHub Username
                </label>
                <input
                  type="text"
                  value={githubUsername}
                  onChange={(e) => setGithubUsername(e.target.value)}
                  placeholder="e.g., octocat"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  LeetCode Username
                </label>
                <input
                  type="text"
                  value={leetcodeUsername}
                  onChange={(e) => setLeetcodeUsername(e.target.value)}
                  placeholder="e.g., neetcoder"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceRefresh}
                  onChange={(e) => setForceRefresh(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-teal-500"
                />
                <span>Bypass 6-hour TTL cache (force live fetch)</span>
              </label>

              <button
                type="submit"
                disabled={syncing}
                className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>{syncing ? 'Syncing Profiles...' : 'Sync Live Profiles'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-slate-900/70 p-6 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-400">Overall Coding Score</p>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-4xl font-bold font-mono tabular-nums text-white">
                  {loading ? '—' : profile?.overall_score ?? 0}
                </span>
                <span className="text-sm font-mono text-slate-500">/ 100</span>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-slate-800 text-xs text-slate-400">
              Last updated:{' '}
              <span className="font-mono text-slate-200">
                {profile?.last_updated ? new Date(profile.last_updated).toLocaleString() : 'Not synced yet'}
              </span>
            </div>
          </div>
        </div>

        {/* Synced Platform Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* LeetCode Card */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Code2 className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-semibold text-white">LeetCode</h3>
                  <p className="text-xs text-slate-400">
                    {profile?.leetcode?.username || 'Not linked'}
                  </p>
                </div>
              </div>
              {lcMeta?.source && (
                <span className="text-xs font-mono text-slate-300 border border-slate-700 rounded-md px-2 py-0.5">
                  {SOURCE_LABELS[lcMeta.source] || lcMeta.source}
                </span>
              )}
            </div>

            {lcMeta?.error && (
              <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">
                {lcMeta.error}
              </p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Solved</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
                  {profile?.leetcode?.problems_solved ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-emerald-400">Easy</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                  {profile?.leetcode?.easy ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-amber-400">Medium</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                  {profile?.leetcode?.medium ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-rose-400">Hard</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-100">
                  {profile?.leetcode?.hard ?? 0}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800/80">
              <span>
                Contest Rating:{' '}
                <strong className="font-mono tabular-nums text-slate-100">
                  {profile?.leetcode?.rating ?? 0}
                </strong>
              </span>
              {profile?.leetcode?.profile_url && (
                <a
                  href={profile.leetcode.profile_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-300 hover:underline"
                >
                  <span>View Profile</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </section>

          {/* GitHub Card */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <GitBranch className="w-5 h-5 text-teal-400" />
                <div>
                  <h3 className="text-base font-semibold text-white">GitHub</h3>
                  <p className="text-xs text-slate-400">
                    {profile?.github?.username || 'Not linked'}
                  </p>
                </div>
              </div>
              {ghMeta?.source && (
                <span className="text-xs font-mono text-slate-300 border border-slate-700 rounded-md px-2 py-0.5">
                  {SOURCE_LABELS[ghMeta.source] || ghMeta.source}
                </span>
              )}
            </div>

            {ghMeta?.error && (
              <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">
                {ghMeta.error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Public Repositories</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
                  {profile?.github?.repositories ?? 0}
                </p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <p className="text-[11px] text-slate-400">Followers</p>
                <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
                  {profile?.github?.followers ?? 0}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800/80">
              <span>
                Last synced:{' '}
                <span className="font-mono text-slate-200">
                  {profile?.sync_metadata?.github?.last_synced_at
                    ? new Date(profile.sync_metadata.github.last_synced_at).toLocaleString()
                    : '—'}
                </span>
              </span>
              {profile?.github?.profile_url && (
                <a
                  href={profile.github.profile_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-300 hover:underline"
                >
                  <span>View Profile</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </section>
        </div>

        {/* Optional Manual Platforms */}
        <form
          onSubmit={handleManualSave}
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Additional Competitive Platforms</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Optionally record CodeChef and HackerRank ratings toward your overall score.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingManual}
              className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white disabled:opacity-60"
            >
              {savingManual ? 'Saving...' : 'Save Additional Metrics'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={codechefUser}
              onChange={(e) => setCodechefUser(e.target.value)}
              placeholder="CodeChef handle"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
            />
            <input
              type="number"
              min="0"
              max="4000"
              value={codechefRating}
              onChange={(e) => setCodechefRating(e.target.value)}
              placeholder="CodeChef rating"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
            />
            <input
              type="text"
              value={hackerrankUser}
              onChange={(e) => setHackerrankUser(e.target.value)}
              placeholder="HackerRank handle"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100"
            />
            <input
              type="number"
              min="0"
              max="100"
              value={hackerrankRating}
              onChange={(e) => setHackerrankRating(e.target.value)}
              placeholder="HackerRank score (0-100)"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-mono"
            />
          </div>
        </form>
      </div>
    </WorkspaceShell>
  )
}
