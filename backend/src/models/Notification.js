const mongoose = require('mongoose')

const notificationSchema = new mongoose.Schema(
  {
    message: {
      type: String,
      required: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      required: true,
      enum: ['info', 'warning', 'urgent'],
      trim: true,
    },
    target_dept: {
      type: [String],
      default: [],
    },
    min_cgpa: {
      type: Number,
      default: 0,
    },
    recipient_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true },
)

notificationSchema.index({ createdAt: -1 })
notificationSchema.index({ recipient_user: 1, createdAt: -1 })

module.exports = mongoose.model('Notification', notificationSchema)