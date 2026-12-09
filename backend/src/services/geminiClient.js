const { GoogleGenAI, Type } = require('@google/genai')
const { z } = require('zod')
const { trimForModel } = require('./localAtsAnalyzer')

const ATS_MODEL = 'gemini-4-hydrogen'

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

function getAiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^['"]|['"]$/g, '')
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please select or add a Gemini API key in Settings > Secrets.',
    )
    err.statusCode = 503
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

async function callModelOnce(resumeText, jobDescription, repairNote = '') {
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

  const generatePromise = ai.models.generateContent({
    model: ATS_MODEL,
    contents: prompt,
    config: {
      systemInstruction:
        'You are a strict technical recruiter and ATS evaluator. Return accurate, grounded JSON matching the response schema. Keep ats_score realistic (0-100) and priority values strictly High, Medium, or Low.',
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  })

  let timeoutId
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const err = new Error('Gemini evaluation timed out after 30 seconds. Please retry.')
      err.statusCode = 504
      err.nonRetryable = true
      reject(err)
    }, 30000)
  })

  try {
    const response = await Promise.race([generatePromise, timeoutPromise])
    return (response.text || '').trim()
  } finally {
    clearTimeout(timeoutId)
  }
}

async function evaluateResumeWithGemini(resumeText, jobDescription) {
  let lastError = null

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const repairNote =
      attempt === 2
        ? `Previous output failed JSON schema validation (${lastError?.message || 'malformed JSON'}). Return strictly valid JSON with numeric ats_score (0-100), non-empty priority_improvements with priority in ["High","Medium","Low"], and final_recommendation.`
        : ''

    let rawText
    try {
      rawText = await callModelOnce(resumeText, jobDescription, repairNote)
    } catch (err) {
      const msg = String(err?.message || '')
      if (err?.nonRetryable || msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
        const cleanErr = new Error(
          'Your GEMINI_API_KEY is invalid or still set to a placeholder. Please select or paste a valid Gemini API key in Settings > Secrets.',
        )
        cleanErr.statusCode = 400
        throw cleanErr
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || err?.status === 429) {
        const quotaErr = new Error(
          'Gemini API rate limit reached (429). Please wait a minute and retry, or select a billing-enabled API key in Settings > Secrets.',
        )
        quotaErr.statusCode = 429
        throw quotaErr
      }
      throw err
    }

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
  atsOutputSchema,
  evaluateResumeWithGemini,
  setEvaluatorOverride,
}
