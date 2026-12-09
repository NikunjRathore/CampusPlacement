const crypto = require('crypto')

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'also', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can',
  'could', 'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'few', 'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'her', 'here', 'hers', 'him', 'his', 'how', 'if', 'in', 'into',
  'is', 'it', 'its', 'just', 'like', 'may', 'more', 'most', 'must', 'my', 'no', 'nor', 'not',
  'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'out', 'over', 'own', 'role',
  'same', 'should', 'so', 'some', 'such', 'team', 'than', 'that', 'the', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up',
  'using', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'will',
  'with', 'work', 'working', 'would', 'year', 'years', 'you', 'your', 'strong', 'experience',
  'looking', 'skills', 'knowledge', 'ability', 'responsibilities', 'requirements', 'candidate',
  'company', 'position', 'preferred', 'required', 'plus', 'good', 'great', 'excellent',
])

const KNOWN_TECH_TOKENS = [
  'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'golang', 'go', 'rust', 'sql',
  'nosql', 'mongodb', 'postgresql', 'postgres', 'mysql', 'redis', 'kafka', 'rabbitmq', 'docker',
  'kubernetes', 'aws', 'gcp', 'azure', 'react', 'next.js', 'nextjs', 'node.js', 'nodejs',
  'express', 'graphql', 'rest', 'microservices', 'ci/cd', 'git', 'linux', 'tailwind', 'html',
  'css', 'dsa', 'algorithms', 'data structures', 'system design', 'oops', 'oop', 'testing',
  'jest', 'vitest', 'playwright', 'cypress', 'prisma', 'mongoose', 'websockets', 'sse',
  'machine learning', 'pytorch', 'tensorflow', 'llm', 'langchain', 'fastapi', 'django', 'spring',
]

function normalizeText(text = '') {
  return String(text).replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
}

function trimForModel(text = '', maxChars = 12000) {
  const normalized = normalizeText(text)
  if (normalized.length <= maxChars) return normalized
  return `${normalized.slice(0, maxChars)}\n...[trimmed for token efficiency]`
}

function computeContentHash(resumeText, jobDescription) {
  const canonical = `${normalizeText(resumeText).toLowerCase()}\n===\n${normalizeText(jobDescription).toLowerCase()}`
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function extractJdKeywords(jobDescription) {
  const lower = normalizeText(jobDescription).toLowerCase()
  const keywords = new Set()

  // First extract known multi-word or special-symbol technical skills
  for (const tech of KNOWN_TECH_TOKENS) {
    const escaped = tech.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i')
    if (regex.test(lower)) {
      keywords.add(tech)
    }
  }

  // Then extract high-frequency domain tokens from JD
  const freq = new Map()
  const tokens = lower.match(/[a-z][a-z0-9+#.-]{2,}/g) || []
  for (const token of tokens) {
    const cleaned = token.replace(/\.+$/, '')
    if (cleaned.length < 3 || STOP_WORDS.has(cleaned)) continue
    freq.set(cleaned, (freq.get(cleaned) || 0) + 1)
  }

  const ranked = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word]) => word)

  for (const word of ranked) {
    if (keywords.size >= 24) break
    keywords.add(word)
  }

  return [...keywords]
}

function runLocalKeywordAnalysis(resumeText, jobDescription) {
  const normResume = normalizeText(resumeText)
  const lowerResume = normResume.toLowerCase()
  const jdKeywords = extractJdKeywords(jobDescription)

  const matched_keywords = []
  const missing_keywords = []

  for (const kw of jdKeywords) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i')
    if (regex.test(lowerResume)) {
      matched_keywords.push(kw)
    } else {
      missing_keywords.push(kw)
    }
  }

  const section_checks = {
    education: /\b(education|university|college|b\.?tech|b\.?e\.?|bachelor|cgpa|gpa)\b/i.test(normResume),
    experience_or_projects: /\b(experience|internship|projects?|built|engineered|developed)\b/i.test(normResume),
    skills: /\b(skills|technologies|languages|frameworks|tools)\b/i.test(normResume),
    quantified_metrics: /(\d+\s*%|\d+\s*(ms|s|x|k|m|\+)|reduced|improved|increased\b.*\d)/i.test(normResume),
  }

  const keywordRatio = jdKeywords.length > 0 ? matched_keywords.length / jdKeywords.length : 0.5
  const sectionCount = Object.values(section_checks).filter(Boolean).length
  const sectionScore = (sectionCount / 4) * 30
  const score = Math.round(Math.min(100, keywordRatio * 70 + sectionScore))
  const word_count = normResume ? normResume.split(/\s+/).length : 0

  return {
    score,
    matched_keywords,
    missing_keywords,
    section_checks,
    word_count,
  }
}

module.exports = {
  normalizeText,
  trimForModel,
  computeContentHash,
  runLocalKeywordAnalysis,
}
