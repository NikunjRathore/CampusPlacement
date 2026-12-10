import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, Calendar, CheckCircle2, Filter, Loader2, MapPin, Search, ShieldAlert, UserCheck } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useAuth } from '../context/AuthContext'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const DEPARTMENTS = ['', 'CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL']
const OFFER_TYPES = ['', 'Full Time', 'Internship', 'Intern + PPO', 'FTE']

function getMissingProfileFields(user) {
  if (!user || user.role === 'admin') return []
  const missing = []
  if (!user.name || !String(user.name).trim()) missing.push('Full Name')
  if (!user.department || !String(user.department).trim()) missing.push('Department')
  if (typeof user.cgpa !== 'number' || Number.isNaN(user.cgpa)) missing.push('CGPA')
  if (typeof user.gradYear !== 'number' || Number.isNaN(user.gradYear)) missing.push('Graduation Year')
  return missing
}

function getJobIneligibilityReasons(user, job) {
  if (!user || user.role === 'admin' || !job) return []
  const reasons = []
  if (typeof job.minCgpa === 'number' && job.minCgpa > 0) {
    if (typeof user.cgpa !== 'number' || user.cgpa < job.minCgpa) {
      reasons.push(`Min CGPA ${job.minCgpa} required`)
    }
  }
  if (Array.isArray(job.dept) && job.dept.length > 0) {
    const allowed = job.dept.map((d) => String(d).trim().toUpperCase())
    const userDept = user.department ? String(user.department).trim().toUpperCase() : ''
    if (!allowed.includes('ALL') && (!userDept || !allowed.includes(userDept))) {
      reasons.push(`Restricted to ${job.dept.join(', ')}`)
    }
  }
  if (typeof job.minGradYear === 'number' && job.minGradYear > 0) {
    if (typeof user.gradYear !== 'number' || user.gradYear < job.minGradYear) {
      reasons.push(`Batch ${job.minGradYear}+ required`)
    }
  }
  return reasons
}

export default function JobListingPage() {
  const { user, token } = useAuth()
  const missingProfileFields = getMissingProfileFields(user)
  const isProfileIncomplete = missingProfileFields.length > 0

  const [jobs, setJobs] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [nextCursor, setNextCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  // Server-side filter controls
  const [search, setSearch] = useState('')
  const [dept, setDept] = useState('')
  const [offerType, setOfferType] = useState('')
  const [eligibleOnly, setEligibleOnly] = useState(false)
  const [appliedJobIds, setAppliedJobIds] = useState(() => new Set())
  const [applyingId, setApplyingId] = useState(null)
  const [actionBanner, setActionBanner] = useState(null)

  const buildQueryString = useCallback(
    (cursorValue = null) => {
      const params = new URLSearchParams({
        paginated: 'true',
        limit: '10',
      })
      if (search.trim()) params.set('search', search.trim())
      if (dept) params.set('dept', dept)
      if (offerType) params.set('offerType', offerType)
      if (eligibleOnly) params.set('eligibleOnly', 'true')
      if (cursorValue) params.set('cursor', cursorValue)
      return params.toString()
    },
    [search, dept, offerType, eligibleOnly],
  )

  const fetchJobs = useCallback(
    async ({ cursorValue = null, append = false } = {}) => {
      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }
      setError('')

      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {}
        const res = await fetch(`${API_URL}/jobs?${buildQueryString(cursorValue)}`, { headers })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.message || 'Unable to load job openings')
        }

        const items = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : []
        setJobs((prev) => (append ? [...prev, ...items] : items))
        setNextCursor(data.nextCursor || null)
        setHasMore(Boolean(data.hasMore))
        setTotalCount(typeof data.totalCount === 'number' ? data.totalCount : items.length)
      } catch (err) {
        setError(err.message || 'Failed to load job openings')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [buildQueryString, token],
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchJobs({ cursorValue: null, append: false })
    }, 200)
    return () => clearTimeout(timer)
  }, [fetchJobs])

  useEffect(() => {
    if (!token) return undefined
    let active = true
    const loadExistingApplications = async () => {
      try {
        const res = await fetch(`${API_URL}/applications`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const apps = await res.json()
        if (active && Array.isArray(apps)) {
          setAppliedJobIds(new Set(apps.map((a) => String(a.job?._id || a.job))))
        }
      } catch {
        // Non-blocking
      }
    }
    loadExistingApplications()
    return () => {
      active = false
    }
  }, [token])

  const handleApply = async (job) => {
    if (!token) return
    setApplyingId(job._id)
    setActionBanner(null)

    try {
      const res = await fetch(`${API_URL}/applications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ job_id: job._id }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.status === 201) {
        setAppliedJobIds((prev) => new Set(prev).add(String(job._id)))
        setActionBanner({
          tone: 'success',
          text: `Applied to ${job.company?.name || 'Company'} — ${job.role}. Track progress in Applications.`,
        })
      } else if (res.status === 409) {
        setAppliedJobIds((prev) => new Set(prev).add(String(job._id)))
        setActionBanner({
          tone: 'info',
          text: data.message || 'You have already applied for this role.',
        })
      } else if (res.status === 403) {
        setActionBanner({
          tone: 'error',
          text: data.message || 'Your academic profile does not meet the eligibility criteria for this role.',
        })
      } else {
        setActionBanner({
          tone: 'error',
          text: data.message || 'Failed to submit application.',
        })
      }
    } catch {
      setActionBanner({
        tone: 'error',
        text: 'Network error while submitting application.',
      })
    } finally {
      setApplyingId(null)
    }
  }

  const handleLiveEvent = useCallback(
    (eventType) => {
      if (eventType === 'job:published') {
        fetchJobs({ cursorValue: null, append: false })
      }
    },
    [fetchJobs],
  )

  return (
    <WorkspaceShell
      title="Job Openings"
      subtitle="Server-indexed campus drives with academic eligibility filtering and cursor pagination"
      onLiveEvent={handleLiveEvent}
    >
      <div className="space-y-6">
        {isProfileIncomplete && (
          <div className="rounded-xl border border-amber-700/60 bg-amber-950/40 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-amber-200">
              <UserCheck className="w-4 h-4 mt-0.5 shrink-0 text-amber-300" />
              <div>
                <p className="font-semibold text-amber-100">Complete your profile to apply for drives</p>
                <p className="text-xs text-amber-200/80 mt-0.5">
                  Missing required details: {missingProfileFields.join(', ')}. Applications are verified against your profile before submission.
                </p>
              </div>
            </div>
            <Link
              to="/user/profile"
              className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold whitespace-nowrap text-center transition-colors"
            >
              Complete Profile
            </Link>
          </div>
        )}

        {/* Filter Bar */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search role, location, or description..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
              />
            </div>

            <div className="md:col-span-2">
              <select
                value={dept}
                onChange={(e) => setDept(e.target.value)}
                aria-label="Filter by department"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-teal-500"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d || 'all'} value={d}>
                    {d ? `Dept: ${d}` : 'All Departments'}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                value={offerType}
                onChange={(e) => setOfferType(e.target.value)}
                aria-label="Filter by offer type"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-teal-500"
              >
                {OFFER_TYPES.map((t) => (
                  <option key={t || 'all'} value={t}>
                    {t || 'All Offer Types'}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-3">
              <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={eligibleOnly}
                  onChange={(e) => setEligibleOnly(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-teal-500 focus:ring-teal-500"
                />
                <span>Eligible only</span>
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {jobs.length} / {totalCount}
              </span>
            </div>
          </div>

          {eligibleOnly && user && (
            <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-teal-300 font-medium">
                <Filter className="w-3.5 h-3.5" />
                Matching your profile:
              </span>
              <span>Dept: {user.department || 'Not set'}</span>
              <span className="font-mono tabular-nums">CGPA: {user.cgpa ?? 'Not set'}</span>
              <span className="font-mono tabular-nums">Grad Year: {user.gradYear ?? 'Not set'}</span>
            </div>
          )}
        </section>

        {/* Action Feedback Banner */}
        {actionBanner && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
              actionBanner.tone === 'success'
                ? 'bg-emerald-950/50 border-emerald-700/50 text-emerald-200'
                : actionBanner.tone === 'info'
                  ? 'bg-slate-900 border-slate-700 text-slate-200'
                  : 'bg-rose-950/50 border-rose-700/50 text-rose-200'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {actionBanner.tone === 'error' ? (
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-xs opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-800/60 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Job List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-36 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse"
              />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center">
            <Briefcase className="w-8 h-8 text-slate-600 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-white">No matching drives found</h3>
            <p className="text-sm text-slate-400 mt-1">
              Try widening your department or offer-type filters, or turn off Eligible only.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => {
              const isApplied = appliedJobIds.has(String(job._id))
              const locations = Array.isArray(job.location) ? job.location.join(', ') : job.location || 'Campus'
              const depts = Array.isArray(job.dept) ? job.dept.join(', ') : job.dept || 'ALL'
              const ineligibilityReasons = isProfileIncomplete ? [] : getJobIneligibilityReasons(user, job)
              const isIneligible = !isProfileIncomplete && ineligibilityReasons.length > 0

              return (
                <article
                  key={job._id}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 hover:border-slate-700 transition-colors"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-white">
                          {job.company?.name || 'Campus Recruiter'}
                        </h3>
                        <span className="text-slate-500" aria-hidden="true">/</span>
                        <span className="text-sm font-medium text-teal-300">{job.role}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-500" />
                          {locations}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {job.date ? new Date(job.date).toLocaleDateString() : 'TBD'}
                        </span>
                        <span>Offer: {job.offerType}</span>
                        <span>Depts: {depts}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-semibold font-mono tabular-nums text-white">
                          {job.ctc ? `${job.ctc} LPA` : 'CTC Undisclosed'}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-400">
                          Min CGPA {job.minCgpa ?? 0} · Batch {job.minGradYear ?? 'Any'}
                        </div>
                      </div>

                      {isProfileIncomplete && !isApplied ? (
                        <Link
                          to="/user/profile"
                          className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-2 border border-amber-600/60 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Complete Profile</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled={isApplied || isIneligible || applyingId === job._id}
                          onClick={() => handleApply(job)}
                          title={isIneligible ? ineligibilityReasons.join('; ') : undefined}
                          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-2 ${
                            isApplied
                              ? 'bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 cursor-default'
                              : isIneligible
                                ? 'bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed'
                                : 'bg-teal-500 hover:bg-teal-400 text-slate-950 disabled:opacity-60'
                          }`}
                        >
                          {applyingId === job._id ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Applying</span>
                            </>
                          ) : isApplied ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Applied</span>
                            </>
                          ) : isIneligible ? (
                            <>
                              <ShieldAlert className="w-4 h-4" />
                              <span>Not Eligible</span>
                            </>
                          ) : (
                            <span>Apply Now</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isIneligible && !isApplied && (
                    <p className="mt-2.5 text-xs text-rose-300/90">
                      Not eligible: {ineligibilityReasons.join(' · ')}
                    </p>
                  )}

                  {job.description && (
                    <p className="mt-3 text-sm text-slate-300 leading-relaxed line-clamp-3">
                      {job.description}
                    </p>
                  )}

                  {Array.isArray(job.rounds) && job.rounds.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-800/80 text-xs text-slate-400">
                      <span className="font-medium text-slate-300">Selection rounds: </span>
                      {job.rounds.join(' -> ')}
                    </div>
                  )}
                </article>
              )
            })}

            {hasMore && nextCursor && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => fetchJobs({ cursorValue: nextCursor, append: true })}
                  className="px-5 py-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-sm font-medium text-slate-100 inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Load More Openings</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
