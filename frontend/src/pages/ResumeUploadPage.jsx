import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { CheckCircle2, Clock, FileUp, History, Layers, Zap } from 'lucide-react'
import { AuthContext } from '../context/AuthContext'
import WorkspaceShell from '../components/WorkspaceShell'

const API_URL = import.meta.env.VITE_API_URL || '/api'

const STAGE_STEPS = [
  { key: 'queued', label: 'Queued' },
  { key: 'evaluating_ai', label: 'Evaluating Rubric' },
  { key: 'saving', label: 'Saving Version' },
  { key: 'completed', label: 'Complete' },
]

function stageIndex(stage) {
  const idx = STAGE_STEPS.findIndex((s) => s.key === stage)
  return idx === -1 ? 0 : idx
}

const ResumeUploadPage = () => {
  const { token } = useContext(AuthContext)
  const [file, setFile] = useState(null)
  const [jobTitle, setJobTitle] = useState('')
  const [jobDesc, setJobDesc] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [activeJob, setActiveJob] = useState(null)
  const [history, setHistory] = useState([])
  const [selectedVersion, setSelectedVersion] = useState(null)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const fileInputRef = useRef(null)
  const streamRef = useRef(null)
  const pollRef = useRef(null)

  const fetchHistory = useCallback(async () => {
    if (!token) return
    try {
      setLoadingHistory(true)
      const res = await axios.get(`${API_URL}/resume/history`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const versions = res.data?.versions || []
      setHistory(versions)
      if (versions.length > 0) {
        setSelectedVersion((prev) => prev || versions[0])
      }
    } catch {
      // History stays empty if none exists
    } finally {
      setLoadingHistory(false)
    }
  }, [token])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchHistory()
    }, 0)
    return () => {
      clearTimeout(timer)
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
      if (streamRef.current) {
        streamRef.current.close()
        streamRef.current = null
      }
    }
  }, [fetchHistory])

  const subscribeToJob = (jobId) => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.close()
      streamRef.current = null
    }

    let finished = false

    const stopTracking = () => {
      finished = true
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
      if (streamRef.current) {
        streamRef.current.close()
        streamRef.current = null
      }
    }

    const handleSnapshot = (data) => {
      if (!data || finished) return
      setActiveJob(data)
      if (data.status === 'completed') {
        stopTracking()
        setSubmitting(false)
        if (data.analysis) setSelectedVersion(data.analysis)
        fetchHistory()
      } else if (data.status === 'failed') {
        stopTracking()
        setSubmitting(false)
        setError(data.error || data.message || 'Resume evaluation failed')
      }
    }

    const pollOnce = async () => {
      if (finished) return
      try {
        const res = await axios.get(`${API_URL}/resume/jobs/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        handleSnapshot(res.data)
      } catch {
        // Ignore transient poll errors; next tick or SSE will recover
      }
    }

    const url = `${API_URL}/resume/jobs/${encodeURIComponent(jobId)}/stream?token=${encodeURIComponent(token)}`
    const es = new EventSource(url)
    streamRef.current = es

    es.addEventListener('stage', (event) => {
      try {
        handleSnapshot(JSON.parse(event.data))
      } catch {
        // Ignore non-JSON frame
      }
    })

    es.onerror = () => {
      if (streamRef.current === es) {
        es.close()
        streamRef.current = null
      }
      // Immediately poll job status if SSE disconnects or is buffered by a proxy
      void pollOnce()
    }

    // Lightweight safety poller guarantees progress updates even if SSE is buffered
    pollRef.current = setInterval(() => {
      void pollOnce()
    }, 1500)
  }

  const handleUpload = async (e) => {
    e.preventDefault()
    setError('')
    if (!file || jobDesc.trim().length < 15) {
      setError('Select a PDF resume and enter a job description of at least 15 characters.')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.append('job_title', jobTitle.trim() || 'Target Role')
      formData.append('job_description', jobDesc.trim())
      formData.append('resume_pdf', file)

      const res = await axios.post(`${API_URL}/resume/analyze`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
      })

      const snapshot = res.data
      setActiveJob(snapshot)

      if (snapshot.status === 'completed') {
        setSubmitting(false)
        if (snapshot.analysis) setSelectedVersion(snapshot.analysis)
        fetchHistory()
      } else if (snapshot.jobId) {
        subscribeToJob(snapshot.jobId)
      }
    } catch (err) {
      setSubmitting(false)
      setError(err.response?.data?.message || 'Error uploading resume')
    } finally {
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const localMatch = activeJob?.localKeywordMatch || selectedVersion?.local_keyword_match

  return (
    <WorkspaceShell
      title="Resume ATS Lab"
      subtitle="Queued AI evaluation with SHA-256 deduplication cache, instant keyword scan, and version diffs"
    >
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Upload & Pipeline Column */}
        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
            <h1 className="text-lg font-bold text-white">Evaluate Resume</h1>
            <p className="text-xs text-slate-400 mt-1">
              Identical resume and job description pairs hit the SHA-256 cache immediately without using Gemini quota.
            </p>

            {error && (
              <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {error}
              </div>
            )}

            <form onSubmit={handleUpload} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Target Role Title</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="e.g. SDE Intern — Backend"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Resume PDF</label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-200 hover:file:bg-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Job Description</label>
                <textarea
                  value={jobDesc}
                  onChange={(e) => setJobDesc(e.target.value)}
                  rows={6}
                  placeholder="Paste the job requirements, tech stack, and qualifications..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 text-sm text-white placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !file || jobDesc.trim().length < 15}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 py-2.5 px-4 text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                <FileUp className="w-4 h-4" />
                <span>{submitting ? 'Processing in Queue...' : 'Run ATS Evaluation'}</span>
              </button>
            </form>
          </div>

          {/* Live SSE Pipeline Tracker */}
          {activeJob && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                  {activeJob.cacheHit ? (
                    <>
                      <Zap className="w-4 h-4 text-emerald-400" />
                      <span>Instant Cache Hit</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-4 h-4 text-teal-400" />
                      <span>Pipeline Status</span>
                    </>
                  )}
                </span>
                {activeJob.queuePosition > 0 && (
                  <span className="text-xs font-mono tabular-nums text-amber-300">
                    Queue #{activeJob.queuePosition}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-2">{activeJob.message}</p>

              <div className="mt-4 grid grid-cols-4 gap-2">
                {STAGE_STEPS.map((step, idx) => {
                  const currentIdx = stageIndex(activeJob.stage)
                  const done = activeJob.status === 'completed' || idx < currentIdx
                  const current = idx === currentIdx && activeJob.status !== 'completed' && activeJob.status !== 'failed'
                  return (
                    <div key={step.key} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          done ? 'bg-emerald-500' : current ? 'bg-teal-400' : 'bg-slate-800'
                        }`}
                      />
                      <p className={`text-[11px] truncate ${done || current ? 'text-slate-200' : 'text-slate-500'}`}>
                        {step.label}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Instant Zero-Cost Deterministic Keyword Pre-Score */}
          {localMatch && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Instant Keyword Scan</h2>
                <span className="text-sm font-bold font-mono tabular-nums text-teal-300">
                  {localMatch.score}/100
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Deterministic local check · <span className="font-mono tabular-nums">{localMatch.word_count || 0}</span> words
              </p>

              {localMatch.section_checks && (
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(localMatch.section_checks).map(([key, passed]) => (
                    <div key={key} className="flex items-center gap-1.5 text-slate-300">
                      <CheckCircle2 className={`w-3.5 h-3.5 ${passed ? 'text-emerald-400' : 'text-slate-600'}`} />
                      <span className="capitalize">{key.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
              )}

              {localMatch.missing_keywords?.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-800">
                  <p className="text-xs font-medium text-amber-300 mb-1">Missing JD Keywords</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {localMatch.missing_keywords.slice(0, 12).join(' · ')}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Version History & Detailed Analysis Column */}
        <section className="lg:col-span-7 space-y-6">
          {/* Version Selector Strip */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-teal-400" />
                <span>Evaluation History</span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {history.length} version{history.length === 1 ? '' : 's'}
              </span>
            </div>

            {loadingHistory ? (
              <div className="mt-3 h-16 rounded-lg bg-slate-800/40 animate-pulse" />
            ) : history.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Upload your first resume PDF to start tracking ATS score improvements over time.
              </p>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {history.map((item) => {
                  const isSelected = selectedVersion?._id === item._id
                  return (
                    <button
                      key={item._id}
                      type="button"
                      onClick={() => setSelectedVersion(item)}
                      className={`text-left p-3.5 rounded-lg border transition-colors ${
                        isSelected
                          ? 'border-teal-500/60 bg-teal-500/10'
                          : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          v{item.version || 1} · {item.job_title || 'Target Role'}
                        </span>
                        <span className="text-sm font-bold font-mono tabular-nums text-teal-300">
                          {item.score}/100
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {item.cache_hit ? 'Cached hit' : 'Fresh AI run'} ·{' '}
                          {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}
                        </span>
                        {typeof item.scoreDelta === 'number' && (
                          <span
                            className={`font-mono tabular-nums font-semibold ${
                              item.scoreDelta > 0
                                ? 'text-emerald-400'
                                : item.scoreDelta < 0
                                ? 'text-red-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {item.scoreDelta > 0 ? `+${item.scoreDelta}` : item.scoreDelta} pts
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Selected Version Full Rubric */}
          {selectedVersion && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
                <div>
                  <p className="text-xs text-slate-400">
                    Version {selectedVersion.version || 1} · {selectedVersion.file_name || 'resume.pdf'}
                  </p>
                  <h2 className="text-xl font-bold text-white mt-1">
                    {selectedVersion.job_title || 'ATS Evaluation Report'}
                  </h2>
                </div>
                <div className="text-right">
                  <div className="text-3xl font-bold font-mono tabular-nums text-teal-400">
                    {selectedVersion.score}
                    <span className="text-base text-slate-500">/100</span>
                  </div>
                  {typeof selectedVersion.scoreDelta === 'number' && (
                    <p
                      className={`text-xs font-mono tabular-nums ${
                        selectedVersion.scoreDelta >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {selectedVersion.scoreDelta >= 0
                        ? `+${selectedVersion.scoreDelta}`
                        : selectedVersion.scoreDelta}{' '}
                      vs previous version
                    </p>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-1.5">Recruiter Summary</h3>
                <p className="text-sm text-slate-200 leading-relaxed">{selectedVersion.final_feedback}</p>
              </div>

              {(selectedVersion.matched_keywords?.length > 0 || selectedVersion.missing_keywords?.length > 0) && (
                <div className="grid gap-4 sm:grid-cols-2 pt-3 border-t border-slate-800">
                  <div>
                    <h4 className="text-xs font-semibold text-emerald-400 mb-1.5">Matched Keywords</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {selectedVersion.matched_keywords?.join(' · ') || 'None detected'}
                    </p>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-amber-400 mb-1.5">Missing Keywords</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {selectedVersion.missing_keywords?.join(' · ') || 'No major gaps'}
                    </p>
                  </div>
                </div>
              )}

              {selectedVersion.priority_improvements?.length > 0 && (
                <div className="pt-3 border-t border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-400 mb-3 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-teal-400" />
                    <span>Priority Action Items</span>
                  </h3>
                  <div className="divide-y divide-slate-800/80">
                    {selectedVersion.priority_improvements.map((imp, idx) => (
                      <div key={idx} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span
                            className={`font-semibold ${
                              imp.priority === 'High'
                                ? 'text-red-400'
                                : imp.priority === 'Medium'
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                            }`}
                          >
                            {imp.priority} Priority
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="font-medium text-white">{imp.issue}</span>
                        </div>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">{imp.solution}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </WorkspaceShell>
  )
}

export default ResumeUploadPage

