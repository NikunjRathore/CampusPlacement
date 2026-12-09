const mongoose = require('mongoose')

const PriorityImprovementSchema = new mongoose.Schema(
  {
    priority: {
      type: String,
      enum: ['High', 'Medium', 'Low'],
      required: true,
    },
    issue: {
      type: String,
      required: true,
    },
    solution: {
      type: String,
      required: true,
    },
  },
  { _id: false },
)

const LocalKeywordMatchSchema = new mongoose.Schema(
  {
    score: { type: Number, default: 0 },
    matched_keywords: { type: [String], default: [] },
    missing_keywords: { type: [String], default: [] },
    section_checks: {
      education: { type: Boolean, default: false },
      experience_or_projects: { type: Boolean, default: false },
      skills: { type: Boolean, default: false },
      quantified_metrics: { type: Boolean, default: false },
    },
    word_count: { type: Number, default: 0 },
  },
  { _id: false },
)

const resumeSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    job_title: {
      type: String,
      trim: true,
      default: 'Target Role',
    },
    file_name: {
      type: String,
      trim: true,
      default: 'resume.pdf',
    },
    content_hash: {
      type: String,
      index: true,
    },
    job_description: {
      type: String,
      required: true,
    },
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    matched_keywords: {
      type: [String],
      default: [],
    },
    missing_keywords: {
      type: [String],
      default: [],
    },
    local_keyword_match: {
      type: LocalKeywordMatchSchema,
      default: () => ({}),
    },
    priority_improvements: [PriorityImprovementSchema],
    final_feedback: {
      type: String,
      required: true,
    },
    cache_hit: {
      type: Boolean,
      default: false,
    },
    cached_from: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Resume',
    },
  },
  { timestamps: true },
)

resumeSchema.index({ user: 1, content_hash: 1 })
resumeSchema.index({ user: 1, createdAt: -1 })

module.exports = mongoose.model('Resume', resumeSchema)

