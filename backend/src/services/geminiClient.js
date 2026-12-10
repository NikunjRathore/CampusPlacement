const { GoogleGenAI, ThinkingLevel, Type } = require('@google/genai')
const { z } = require('zod')
const { trimForModel } = require('./localAtsAnalyzer')

const ATS_MODEL = (process.env.GEMINI_MODEL || '').trim() || 'gemini-4-hydrogen'
const FALLBACK_ATS_MODEL = 'gemini-3.5-flash-lite'

const atsOutputSchema = z.object({
  ats_score: z.number().min(0).max(100),
  matched_keywords: z.array(z.string()).default([]),
  missing_keywords: z.array(z.string()).default([]),
  priority_improvements: z
    .array(
      z.object({
        priority: z.enum(['High', 'Medium', 'Low']),
        issue: z.string().min(1),
        solution: z.string().min(1),
      }),
    )
    .min(1),
  final_recommendation: z.string().min(1),
})

let customEvaluatorForTests = null

function setEvaluatorOverride(fn) {
  customEvaluatorForTests = fn
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getAiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^['"]|['"]$/g, '')
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add a valid GEMINI_API_KEY in your environment settings (Settings > Secrets or Render Environment).',
    )
    err.statusCode = 400
    err.nonRetryable = true
    throw err
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ats_score: {
      type: Type.NUMBER,
      description: 'Realistic ATS match score between 0 and 100.',
    },
    matched_keywords: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Important job keywords present in the resume.',
    },
    missing_keywords: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Critical job keywords absent from the resume.',
    },
    priority_improvements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          priority: {
            type: Type.STRING,
            description: 'Must be exactly High, Medium, or Low.',
          },
          issue: {
            type: Type.STRING,
            description: 'Specific gap found in the resume.',
          },
          solution: {
            type: Type.STRING,
            description: 'Concrete actionable fix for the student.',
          },
        },
        required: ['priority', 'issue', 'solution'],
      },
    },
    final_recommendation: {
      type: Type.STRING,
      description: 'Concise 2-3 sentence executive summary of readiness for this role.',
    },
  },
  required: [
    'ats_score',
    'matched_keywords',
    'missing_keywords',
    'priority_improvements',
    'final_recommendation',
  ],
}

function isTransientUpstreamError(err) {
  const status = Number(err?.status || err?.statusCode || 0)
  const msg = String(err?.message || '')
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /503|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|temporarily unavailable|rate limit|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
      msg,
    )
  )
}

function isAuthOrKeyError(err) {
  const status = Number(err?.status || err?.statusCode || 0)
  const msg = String(err?.message || '')
  return (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|invalid api key/i.test(msg)
  )
}

function buildModelConfig(modelName) {
  const config = {
    systemInstruction:
      'You are a strict technical recruiter and ATS evaluator. Return accurate, grounded JSON matching the response schema. Keep ats_score realistic (0-100) and priority values strictly High, Medium, or Low.',
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
  }

  if (modelName === 'gemini-4-hydrogen') {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW }
  } else if (modelName === 'gemini-3.5-flash-lite') {
    config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL }
  }

  return config
}

async function invokeGeminiModel(ai, modelName, prompt, timeoutMs = 25000) {
  const generatePromise = ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: buildModelConfig(modelName),
  })

  let timeoutId
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const err = new Error(`Gemini model ${modelName} timed out after ${Math.round(timeoutMs / 1000)}s`)
      err.statusCode = 504
      reject(err)
    }, timeoutMs)
  })

  try {
    const response = await Promise.race([generatePromise, timeoutPromise])
    return (response.text || '').trim()
  } finally {
    clearTimeout(timeoutId)
  }
}

async function callModelWithFailover(resumeText, jobDescription, repairNote = '', onStatus = null) {
  const trimmedResume = trimForModel(resumeText, 10000)
  const trimmedJd = trimForModel(jobDescription, 4000)

  if (customEvaluatorForTests) {
    return customEvaluatorForTests({ resumeText: trimmedResume, jobDescription: trimmedJd, repairNote })
  }

  const ai = getAiClient()
  const prompt = [
    'Evaluate this candidate resume against the target job description as a strict technical recruiter and modern ATS.',
    repairNote ? `IMPORTANT CORRECTION: ${repairNote}` : '',
    `RESUME:\n${trimmedResume}`,
    `JOB DESCRIPTION:\n${trimmedJd}`,
  ]
    .filter(Boolean)
    .join('\n\n')

  // Primary model -> failover to fast lite model -> final backoff retry
  const attemptPlan = [
    { model: ATS_MODEL, delayBeforeMs: 0 },
    { model: FALLBACK_ATS_MODEL, delayBeforeMs: 1200 },
    { model: FALLBACK_ATS_MODEL, delayBeforeMs: 2500 },
  ]

  let lastErr = null

  for (let i = 0; i < attemptPlan.length; i += 1) {
    const { model, delayBeforeMs } = attemptPlan[i]

    if (delayBeforeMs > 0) {
      if (typeof onStatus === 'function') {
        onStatus(`Gemini busy — retrying with ${model} (attempt ${i + 1}/${attemptPlan.length})...`)
      }
      await sleep(delayBeforeMs)
    }

    try {
      return await invokeGeminiModel(ai, model, prompt)
    } catch (err) {
      lastErr = err

      if (err?.nonRetryable || isAuthOrKeyError(err)) {
        const cleanErr = new Error(
          'Your GEMINI_API_KEY is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets (or your hosting environment variables).',
        )
        cleanErr.statusCode = 400
        cleanErr.nonRetryable = true
        throw cleanErr
      }

      if (!isTransientUpstreamError(err)) {
        throw err
      }
    }
  }

  const status = Number(lastErr?.status || lastErr?.statusCode || 0)
  const rawMsg = String(lastErr?.message || '')
  if (status === 429 || /RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
    const quotaErr = new Error(
      'Gemini API rate limit reached across both primary and lite models (429). Please wait 30–60 seconds and try again, or use a billing-enabled key.',
    )
    quotaErr.statusCode = 429
    throw quotaErr
  }

  const unavailableErr = new Error(
    'Gemini is experiencing temporary high demand across models (503). Please retry in a few seconds — your instant keyword scan is ready below.',
  )
  unavailableErr.statusCode = 503
  throw unavailableErr
}

async function evaluateResumeWithGemini(resumeText, jobDescription, options = {}) {
  const { onStatus = null } = options
  let lastError = null

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const repairNote =
      attempt === 2
        ? `Previous output failed JSON schema validation (${lastError?.message || 'malformed JSON'}). Return strictly valid JSON with numeric ats_score (0-100), non-empty priority_improvements with priority in ["High","Medium","Low"], and final_recommendation.`
        : ''

    const rawText = await callModelWithFailover(resumeText, jobDescription, repairNote, onStatus)

    try {
      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim()
      const parsed = JSON.parse(cleaned)
      const validated = atsOutputSchema.parse(parsed)
      return {
        ...validated,
        ats_score: Math.round(validated.ats_score),
        attempts: attempt,
      }
    } catch (err) {
      lastError = err
    }
  }

  const finalError = new Error(`AI evaluation returned invalid structured data after retry: ${lastError?.message}`)
  finalError.statusCode = 502
  throw finalError
}

module.exports = {
  ATS_MODEL,
  FALLBACK_ATS_MODEL,
  atsOutputSchema,
  evaluateResumeWithGemini,
  setEvaluatorOverride,
}
