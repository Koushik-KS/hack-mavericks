import mongoose from 'mongoose';

const sourceReferenceSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    documentTitle: { type: String, required: true, trim: true },
    pageNumbers: [{ type: Number }],
  },
  { _id: false }
);

const documentSnapshotSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    title: { type: String, required: true, trim: true },
    originalFilename: { type: String, default: '', trim: true },
    pageCount: { type: Number, default: 0 },
    documentUpdatedAt: { type: Date },
  },
  { _id: false }
);

const selfCheckQuestionSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true },
    hint: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const lessonSchema = new mongoose.Schema(
  {
    lessonId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    stage: {
      type: String,
      enum: ['foundation', 'intermediate', 'advanced', 'revision'],
      required: true,
    },
    topic: { type: String, default: '', trim: true },
    difficulty: {
      type: String,
      enum: ['Foundation', 'Intermediate', 'Advanced', 'Revision'],
      default: 'Foundation',
    },
    estimatedMinutes: { type: Number, default: 10, min: 1, max: 180 },
    objectives: [{ type: String, trim: true }],
    explanation: { type: String, required: true, trim: true },
    externalContextNote: { type: String, default: '', trim: true },
    importantConcepts: [{ type: String, trim: true }],
    examples: [{ type: String, trim: true }],
    keyTakeaways: [{ type: String, trim: true }],
    selfCheckQuestions: [selfCheckQuestionSchema],
    sourceReferences: [sourceReferenceSchema],
    status: {
      type: String,
      enum: ['not_started', 'in_progress', 'completed'],
      default: 'not_started',
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const stageSchema = new mongoose.Schema(
  {
    stageKey: {
      type: String,
      enum: ['foundation', 'intermediate', 'advanced', 'revision'],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    lessons: [lessonSchema],
  },
  { _id: false }
);

const learningPathSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    documentIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Document',
        required: true,
      },
    ],
    documentSnapshots: [documentSnapshotSchema],
    contextSignature: {
      type: String,
      required: true,
      trim: true,
    },
    stages: [stageSchema],
    progress: {
      totalLessons: { type: Number, default: 0 },
      completedLessons: { type: Number, default: 0 },
      inProgressLessons: { type: Number, default: 0 },
      percentage: { type: Number, default: 0, min: 0, max: 100 },
      currentLessonId: { type: String, default: '' },
      lastAccessedAt: { type: Date, default: null },
    },
    generationMeta: {
      modelUsed: { type: String, default: '' },
      aiGenerated: { type: Boolean, default: true },
      warnings: [{ type: String }],
      generatedAt: { type: Date, default: Date.now },
    },
  },
  {
    timestamps: true,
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

learningPathSchema.index({ userId: 1, updatedAt: -1 });
learningPathSchema.index({ userId: 1, contextSignature: 1 });

const LearningPath = mongoose.model('LearningPath', learningPathSchema);

export default LearningPath;
