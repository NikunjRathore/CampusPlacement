const mongoose = require('mongoose')

const platformSyncMetaSchema = new mongoose.Schema(
  {
    last_synced_at: Date,
    expires_at: Date,
    source: {
      type: String,
      enum: ['live', 'cache', 'manual', 'fallback'],
      default: 'manual',
    },
    status: {
      type: String,
      enum: ['ok', 'cached', 'error', 'idle'],
      default: 'idle',
    },
    error: String,
  },
  { _id: false },
)

const codingProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    leetcode: {
      username: String,
      rating: Number,
      problems_solved: Number,
      easy: Number,
      medium: Number,
      hard: Number,
      profile_url: String,
      topic_breakdown: [
        {
          topic: String,
          problems_solved: Number,
          category: {
            type: String,
            enum: ['fundamental', 'intermediate', 'advanced'],
            default: 'fundamental',
          },
        },
      ],
    },
    hackerrank: {
      username: String,
      rating: Number,
      badges: [String],
      profile_url: String,
    },
    codechef: {
      username: String,
      rating: Number,
      problems_solved: Number,
      contests: Number,
      profile_url: String,
    },
    github: {
      username: String,
      repositories: Number,
      followers: Number,
      profile_url: String,
    },
    sync_metadata: {
      github: { type: platformSyncMetaSchema, default: () => ({}) },
      leetcode: { type: platformSyncMetaSchema, default: () => ({}) },
    },
    overall_score: {
      type: Number,
      default: 0,
    },
    last_updated: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
)

module.exports = mongoose.model('CodingProfile', codingProfileSchema)

