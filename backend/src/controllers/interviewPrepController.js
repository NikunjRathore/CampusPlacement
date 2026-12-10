const CodingProfile = require('../models/CodingProfile')
const InterviewPrep = require('../models/InterviewPrep')
const User = require('../models/User')
const { fetchLeetCodeProfile } = require('../services/profileSyncService')

function buildCodingProfileDsa(codingProfile) {
  const lc = codingProfile?.leetcode || {}
  const topics = Array.isArray(lc.topic_breakdown)
    ? [...lc.topic_breakdown].sort((a, b) => (b.problems_solved || 0) - (a.problems_solved || 0))
    : []

  return {
    leetcode_username: lc.username || null,
    profile_url: lc.profile_url || null,
    total_solved: lc.problems_solved || 0,
    easy: lc.easy || 0,
    medium: lc.medium || 0,
    hard: lc.hard || 0,
    last_synced_at: codingProfile?.sync_metadata?.leetcode?.last_synced_at || null,
    topics,
  }
}

async function getOrCreatePrep(userId) {
  let doc = await InterviewPrep.findOne({ user: userId })
  if (!doc) {
    doc = await InterviewPrep.create({
      user: userId,
      dsa_topics: [],
      mock_interviews: [],
      interview_experiences: [],
      total_problems_solved: 0,
      total_mock_interviews: 0,
    })
    await User.findByIdAndUpdate(userId, { $set: { interview_prep: doc._id } })
  }
  return doc
}

function recomputeSummary(doc) {
  doc.total_problems_solved = (doc.dsa_topics || []).reduce(
    (sum, t) => sum + (Number(t.problems_solved) || 0),
    0,
  )
  const mocks = doc.mock_interviews || []
  doc.total_mock_interviews = mocks.length
  const scored = mocks.filter((m) => typeof m.performance_score === 'number')
  doc.average_interview_score = scored.length
    ? Math.round(scored.reduce((sum, m) => sum + m.performance_score, 0) / scored.length)
    : 0
  doc.last_prep_date = new Date()
}

// GET current user's interview prep + auto-extracted LeetCode DSA topics + community experiences
exports.getPrepOverview = async (req, res, next) => {
  try {
    const [prep, codingProfile, communityDocs] = await Promise.all([
      getOrCreatePrep(req.user._id),
      CodingProfile.findOne({ user: req.user._id }).lean(),
      InterviewPrep.find({
        'interview_experiences.0': { $exists: true },
      })
        .populate('user', 'name department gradYear')
        .select('user interview_experiences')
        .lean(),
    ])

    const community_experiences = communityDocs
      .flatMap((d) =>
        (d.interview_experiences || []).map((exp) => ({
          ...exp,
          author_name: d.user?.name || 'Student',
          author_dept: d.user?.department || '',
          is_owner: String(d.user?._id) === String(req.user._id),
        })),
      )
      .sort((a, b) => new Date(b.interview_date || 0) - new Date(a.interview_date || 0))

    return res.json({
      ...prep.toObject(),
      coding_profile_dsa: buildCodingProfileDsa(codingProfile),
      community_experiences,
    })
  } catch (err) {
    return next(err)
  }
}

// POST refresh DSA topic breakdown directly from user's linked LeetCode coding profile
exports.syncDsaFromCodingProfile = async (req, res, next) => {
  try {
    const codingProfile = await CodingProfile.findOne({ user: req.user._id })
    const lcUsername = (codingProfile?.leetcode?.username || '').trim()

    if (!lcUsername) {
      return res.status(400).json({
        message: 'Link your LeetCode username in Coding Profile first to auto-extract DSA topics.',
      })
    }

    const syncedLc = await fetchLeetCodeProfile(lcUsername)
    const now = new Date()
    const ttlMs = (Number(process.env.PROFILE_SYNC_TTL_HOURS) || 6) * 60 * 60 * 1000

    codingProfile.leetcode = syncedLc
    codingProfile.sync_metadata = {
      ...(codingProfile.sync_metadata?.toObject?.() || codingProfile.sync_metadata || {}),
      leetcode: {
        last_synced_at: now,
        expires_at: new Date(now.getTime() + ttlMs),
        source: 'live',
        status: 'ok',
        error: null,
      },
    }
    codingProfile.last_updated = now
    await codingProfile.save()

    return res.json({
      coding_profile_dsa: buildCodingProfileDsa(codingProfile),
    })
  } catch (err) {
    return res.status(502).json({
      message: err.message || 'Unable to sync DSA topics from LeetCode right now.',
    })
  }
}

// PUT add or update a DSA topic
exports.upsertDsaTopic = async (req, res, next) => {
  try {
    const { topic, problems_solved, problems_attempted, easy_count, medium_count, hard_count, proficiency } = req.body
    const prep = await getOrCreatePrep(req.user._id)

    const existing = prep.dsa_topics.find((t) => t.topic.toLowerCase() === topic.toLowerCase())
    const computedSolved =
      problems_solved !== undefined
        ? problems_solved
        : (easy_count || 0) + (medium_count || 0) + (hard_count || 0)

    if (existing) {
      existing.problems_solved = computedSolved
      if (problems_attempted !== undefined) existing.problems_attempted = problems_attempted
      if (easy_count !== undefined) existing.easy_count = easy_count
      if (medium_count !== undefined) existing.medium_count = medium_count
      if (hard_count !== undefined) existing.hard_count = hard_count
      if (proficiency) existing.proficiency = proficiency
      existing.last_practiced = new Date()
    } else {
      prep.dsa_topics.push({
        topic,
        problems_solved: computedSolved,
        problems_attempted: problems_attempted ?? computedSolved,
        easy_count: easy_count ?? 0,
        medium_count: medium_count ?? 0,
        hard_count: hard_count ?? 0,
        proficiency: proficiency || (computedSolved >= 50 ? 'advanced' : computedSolved >= 20 ? 'intermediate' : 'beginner'),
        last_practiced: new Date(),
      })
    }

    recomputeSummary(prep)
    await prep.save()
    return res.json(prep)
  } catch (err) {
    return next(err)
  }
}

// DELETE a DSA topic by subdoc id
exports.deleteDsaTopic = async (req, res, next) => {
  try {
    const prep = await getOrCreatePrep(req.user._id)
    prep.dsa_topics = prep.dsa_topics.filter((t) => String(t._id) !== req.params.topicId)
    recomputeSummary(prep)
    await prep.save()
    return res.json(prep)
  } catch (err) {
    return next(err)
  }
}

// POST log / schedule a non-AI peer or self mock interview
exports.addMockInterview = async (req, res, next) => {
  try {
    const {
      company,
      role,
      interview_date,
      duration_minutes,
      rating,
      interviewer_feedback,
      topics_covered,
      performance_score,
    } = req.body

    const prep = await getOrCreatePrep(req.user._id)
    prep.mock_interviews.unshift({
      company,
      role,
      interview_date: interview_date || new Date(),
      duration_minutes: duration_minutes ?? 45,
      rating: rating ?? 4,
      interviewer_feedback: interviewer_feedback || '',
      topics_covered: topics_covered || [],
      performance_score: performance_score ?? 75,
    })

    recomputeSummary(prep)
    await prep.save()
    return res.status(201).json(prep)
  } catch (err) {
    return next(err)
  }
}

// DELETE mock interview entry
exports.deleteMockInterview = async (req, res, next) => {
  try {
    const prep = await getOrCreatePrep(req.user._id)
    prep.mock_interviews = prep.mock_interviews.filter((m) => String(m._id) !== req.params.mockId)
    recomputeSummary(prep)
    await prep.save()
    return res.json(prep)
  } catch (err) {
    return next(err)
  }
}

// POST share an interview experience
exports.addInterviewExperience = async (req, res, next) => {
  try {
    const {
      company,
      role,
      interview_date,
      experience_description,
      difficulty,
      result,
      topics_asked,
      helpful_resources,
    } = req.body

    const prep = await getOrCreatePrep(req.user._id)
    prep.interview_experiences.unshift({
      company,
      role,
      interview_date: interview_date || new Date(),
      experience_description,
      difficulty,
      result,
      topics_asked: topics_asked || [],
      helpful_resources: helpful_resources || [],
    })

    recomputeSummary(prep)
    await prep.save()
    return res.status(201).json(prep)
  } catch (err) {
    return next(err)
  }
}

// DELETE user's own shared interview experience
exports.deleteInterviewExperience = async (req, res, next) => {
  try {
    const prep = await getOrCreatePrep(req.user._id)
    prep.interview_experiences = prep.interview_experiences.filter(
      (e) => String(e._id) !== req.params.expId,
    )
    recomputeSummary(prep)
    await prep.save()
    return res.json(prep)
  } catch (err) {
    return next(err)
  }
}
