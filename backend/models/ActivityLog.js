import mongoose from 'mongoose';

const activityLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'document_uploaded',
        'analysis_completed',
        'analysis_failed',
        'knowledge_map_generated',
        'learning_path_generated',
        'lesson_completed',
        'chat_session_created',
        'quiz_generated',
        'quiz_completed',
        'answer_paper_evaluated',
        'answer_paper_failed',
        'insight_generated',
      ],
      required: true,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      default: null,
    },
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    resourceType: {
      type: String,
      enum: [
        'document',
        'knowledge_map',
        'learning_path',
        'chat_session',
        'quiz',
        'answer_paper',
        'insight',
      ],
      default: 'document',
    },
    documentTitle: {
      type: String,
      default: '',
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

activityLogSchema.index({ userId: 1, createdAt: -1 });

const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);

export default ActivityLog;
