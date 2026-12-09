const mongoose = require('mongoose')

const statusAuditEntrySchema = new mongoose.Schema(
  {
    from: {
      type: String,
      default: null,
    },
    to: {
      type: String,
      required: true,
    },
    changed_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changed_by_role: {
      type: String,
      enum: ['student', 'admin'],
      default: 'student',
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
)

const applicationTrackerSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    job: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Jobs',
      required: true,
    },
    status: {
      type: String,
      enum: ['applied', 'screening', 'rejected', 'round1', 'round2', 'round3', 'interview', 'selected', 'waitlist'],
      default: 'applied',
    },
    version: {
      type: Number,
      default: 1,
    },
    current_round: {
      type: Number,
      default: 0,
    },
    rounds_completed: {
      type: [String],
      default: [],
    },
    rounds_pending: {
      type: [String],
      default: [],
    },
    status_history: {
      type: [statusAuditEntrySchema],
      default: [],
    },
    notes: String,
    interview_date: Date,
    applied_date: {
      type: Date,
      default: Date.now,
    },
    updated_date: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
)

// Enforces database-level idempotency against duplicate concurrent apply requests
applicationTrackerSchema.index({ user: 1, job: 1 }, { unique: true })
applicationTrackerSchema.index({ user: 1, applied_date: -1 })
applicationTrackerSchema.index({ job: 1, status: 1 })
applicationTrackerSchema.index({ user: 1, status: 1 })

module.exports = mongoose.model('ApplicationTracker', applicationTrackerSchema)

