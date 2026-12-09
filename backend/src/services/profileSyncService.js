const USERNAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/

let customFetcherForTests = null

function setFetcherOverride(fn) {
  customFetcherForTests = fn
}

function validateUsername(username) {
  if (typeof username !== 'string') return null
  const trimmed = username.trim()
  if (!trimmed || !USERNAME_REGEX.test(trimmed)) return null
  return trimmed
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithRetry(url, options = {}, { retries = 2, baseDelayMs = 200, timeoutMs = 5000 } = {}) {
  const fetcher = customFetcherForTests || fetch
  let lastError = null

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetcher(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      })

      if (response.status === 429 || response.status >= 500) {
        throw new Error(`Upstream returned HTTP ${response.status}`)
      }

      return response
    } catch (err) {
      lastError = err
      if (attempt < retries) {
        await sleep(baseDelayMs * Math.pow(2, attempt))
      }
    }
  }

  throw lastError || new Error('External request failed')
}

async function fetchGitHubProfile(rawUsername) {
  const username = validateUsername(rawUsername)
  if (!username) {
    throw new Error('Invalid GitHub username format')
  }

  // Strictly hardcoded allowlisted GitHub API host
  const url = `https://api.github.com/users/${encodeURIComponent(username)}`
  const res = await fetchWithRetry(url, {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CampusPlacement-ProfileSync/1.0',
    },
  })

  if (!res.ok) {
    throw new Error(`GitHub user '${username}' not found (HTTP ${res.status})`)
  }

  const data = await res.json()
  return {
    username,
    repositories: Number(data.public_repos) || 0,
    followers: Number(data.followers) || 0,
    profile_url: `https://github.com/${encodeURIComponent(username)}`,
  }
}

async function fetchLeetCodeProfile(rawUsername) {
  const username = validateUsername(rawUsername)
  if (!username) {
    throw new Error('Invalid LeetCode username format')
  }

  // Strictly hardcoded allowlisted LeetCode GraphQL endpoint
  const url = 'https://leetcode.com/graphql'
  const query = `
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        username
        submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
      userContestRanking(username: $username) {
        rating
      }
    }
  `

  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'CampusPlacement-ProfileSync/1.0',
    },
    body: JSON.stringify({ query, variables: { username } }),
  })

  if (!res.ok) {
    throw new Error(`LeetCode API returned HTTP ${res.status}`)
  }

  const payload = await res.json()
  const matched = payload?.data?.matchedUser
  if (!matched) {
    throw new Error(`LeetCode user '${username}' not found`)
  }

  const counts = { All: 0, Easy: 0, Medium: 0, Hard: 0 }
  const stats = matched.submitStatsGlobal?.acSubmissionNum || []
  for (const row of stats) {
    if (row?.difficulty && typeof row.count === 'number') {
      counts[row.difficulty] = row.count
    }
  }

  const contestRating = Math.round(Number(payload?.data?.userContestRanking?.rating) || 0)

  return {
    username,
    problems_solved: counts.All || counts.Easy + counts.Medium + counts.Hard,
    easy: counts.Easy || 0,
    medium: counts.Medium || 0,
    hard: counts.Hard || 0,
    rating: contestRating,
    profile_url: `https://leetcode.com/u/${encodeURIComponent(username)}/`,
  }
}

module.exports = {
  validateUsername,
  fetchGitHubProfile,
  fetchLeetCodeProfile,
  setFetcherOverride,
}
