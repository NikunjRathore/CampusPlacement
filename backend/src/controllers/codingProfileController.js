const CodingProfile = require('../models/CodingProfile')
const User = require('../models/User')
const {
  fetchGitHubProfile,
  fetchLeetCodeProfile,
} = require('../services/profileSyncService')

const DEFAULT_TTL_MS = (Number(process.env.PROFILE_SYNC_TTL_HOURS) || 6) * 60 * 60 * 1000

async function linkUserCodingProfile(userId, profileId) {
  await User.findByIdAndUpdate(userId, {
    $set: {
      coding_profile: profileId,
      'profile_completion.coding_profile': true,
      last_active: new Date(),
    },
  })
}

// Calculate overall coding score (0-100) across synced and manual profiles
function calculateOverallScore(profile) {
  let score = 0

  // LeetCode: up to 45 points (problems solved + contest rating)
  const lcSolved = Number(profile.leetcode?.problems_solved) || 0
  const lcRating = Number(profile.leetcode?.rating) || 0
  if (lcSolved > 0 || lcRating > 0) {
    const solvedPts = Math.min(30, (lcSolved / 300) * 30)
    const ratingPts = Math.min(15, lcRating > 1200 ? ((lcRating - 1200) / 800) * 15 : (lcRating / 1500) * 8)
    score += solvedPts + ratingPts
  }

  // GitHub: up to 30 points (repositories + followers)
  const ghRepos = Number(profile.github?.repositories) || 0
  const ghFollowers = Number(profile.github?.followers) || 0
  if (ghRepos > 0 || ghFollowers > 0) {
    score += Math.min(20, (ghRepos / 15) * 20) + Math.min(10, (ghFollowers / 25) * 10)
  }

  // CodeChef: up to 15 points
  const ccRating = Number(profile.codechef?.rating) || 0
  if (ccRating > 0) {
    score += Math.min(15, (ccRating / 1800) * 15)
  }

  // HackerRank: up to 10 points
  const hrRating = Number(profile.hackerrank?.rating) || 0
  if (hrRating > 0) {
    score += Math.min(10, (hrRating / 100) * 10)
  }

  return Math.round(Math.min(100, score))
}

// GET user's coding profile
exports.getCodingProfile = async (req, res, next) => {
  try {
    const profile = await CodingProfile.findOne({ user: req.user._id })
    if (!profile) {
      return res.status(404).json({ message: 'Coding profile not found' })
    }
    return res.json(profile)
  } catch (error) {
    return next(error)
  }
}

// CREATE or UPDATE coding profile (manual save)
exports.updateCodingProfile = async (req, res, next) => {
  try {
    const { leetcode, hackerrank, codechef, github } = req.body

    let profile = await CodingProfile.findOne({ user: req.user._id })

    if (!profile) {
      profile = new CodingProfile({
        user: req.user._id,
        leetcode,
        hackerrank,
        codechef,
        github,
      })
    } else {
      if (leetcode) profile.leetcode = { ...(profile.leetcode?.toObject?.() || profile.leetcode || {}), ...leetcode }
      if (hackerrank) profile.hackerrank = { ...(profile.hackerrank?.toObject?.() || profile.hackerrank || {}), ...hackerrank }
      if (codechef) profile.codechef = { ...(profile.codechef?.toObject?.() || profile.codechef || {}), ...codechef }
      if (github) profile.github = { ...(profile.github?.toObject?.() || profile.github || {}), ...github }
    }

    profile.overall_score = calculateOverallScore(profile)
    profile.last_updated = new Date()

    await profile.save()
    await linkUserCodingProfile(req.user._id, profile._id)

    return res.json(profile)
  } catch (error) {
    return next(error)
  }
}

// AUTO-SYNC GitHub + LeetCode with TTL cache and fault-tolerant Promise.allSettled
exports.syncCodingProfiles = async (req, res, next) => {
  try {
    const { githubUsername, leetcodeUsername, forceRefresh = false } = req.body

    let profile = await CodingProfile.findOne({ user: req.user._id })
    if (!profile) {
      profile = new CodingProfile({ user: req.user._id })
    }

    const ghUser = githubUsername !== undefined ? githubUsername.trim() : (profile.github?.username || '').trim()
    const lcUser = leetcodeUsername !== undefined ? leetcodeUsername.trim() : (profile.leetcode?.username || '').trim()

    if (!ghUser && !lcUser) {
      return res.status(400).json({ message: 'Provide at least one GitHub or LeetCode username to sync.' })
    }

    const now = new Date()
    const expiresAt = new Date(now.getTime() + DEFAULT_TTL_MS)
    const syncResults = {}

    const tasks = []

    // GitHub task or cache hit
    if (ghUser) {
      const ghMeta = profile.sync_metadata?.github
      const ghCacheValid =
        !forceRefresh &&
        profile.github?.username === ghUser &&
        ghMeta?.status === 'ok' &&
        ghMeta?.expires_at &&
        new Date(ghMeta.expires_at) > now

      if (ghCacheValid) {
        profile.sync_metadata.github = {
          ...(ghMeta.toObject?.() || ghMeta),
          source: 'cache',
          status: 'cached',
        }
        syncResults.github = { source: 'cache', status: 'cached' }
      } else {
        tasks.push({
          platform: 'github',
          promise: fetchGitHubProfile(ghUser),
        })
      }
    }

    // LeetCode task or cache hit
    if (lcUser) {
      const lcMeta = profile.sync_metadata?.leetcode
      const lcCacheValid =
        !forceRefresh &&
        profile.leetcode?.username === lcUser &&
        lcMeta?.status === 'ok' &&
        lcMeta?.expires_at &&
        new Date(lcMeta.expires_at) > now

      if (lcCacheValid) {
        profile.sync_metadata.leetcode = {
          ...(lcMeta.toObject?.() || lcMeta),
          source: 'cache',
          status: 'cached',
        }
        syncResults.leetcode = { source: 'cache', status: 'cached' }
      } else {
        tasks.push({
          platform: 'leetcode',
          promise: fetchLeetCodeProfile(lcUser),
        })
      }
    }

    if (tasks.length > 0) {
      const settled = await Promise.allSettled(tasks.map((t) => t.promise))
      settled.forEach((outcome, index) => {
        const { platform } = tasks[index]
        if (outcome.status === 'fulfilled') {
          profile[platform] = outcome.value
          profile.sync_metadata[platform] = {
            last_synced_at: now,
            expires_at: expiresAt,
            source: 'live',
            status: 'ok',
            error: null,
          }
          syncResults[platform] = { source: 'live', status: 'ok' }
        } else {
          // Graceful degradation: preserve existing metrics while recording error
          const errMessage = outcome.reason?.message || `Failed to sync ${platform}`
          if (platform === 'github' && ghUser) {
            profile.github = { ...(profile.github?.toObject?.() || profile.github || {}), username: ghUser }
          }
          if (platform === 'leetcode' && lcUser) {
            profile.leetcode = { ...(profile.leetcode?.toObject?.() || profile.leetcode || {}), username: lcUser }
          }
          profile.sync_metadata[platform] = {
            ...(profile.sync_metadata?.[platform]?.toObject?.() || profile.sync_metadata?.[platform] || {}),
            source: 'fallback',
            status: 'error',
            error: errMessage,
          }
          syncResults[platform] = { source: 'fallback', status: 'error', error: errMessage }
        }
      })
    }

    profile.overall_score = calculateOverallScore(profile)
    profile.last_updated = now

    await profile.save()
    await linkUserCodingProfile(req.user._id, profile._id)

    return res.json({
      profile,
      syncResults,
    })
  } catch (error) {
    return next(error)
  }
}

// DELETE coding profile
exports.deleteCodingProfile = async (req, res, next) => {
  try {
    await CodingProfile.findOneAndDelete({ user: req.user._id })
    await User.findByIdAndUpdate(req.user._id, {
      $unset: { coding_profile: 1 },
      $set: { 'profile_completion.coding_profile': false },
    })
    return res.json({ message: 'Coding profile deleted successfully' })
  } catch (error) {
    return next(error)
  }
}

