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
  },
  { _id: false }
);

const quizQuestionSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['mcq', 'short_answer'],
      required: true,
    },
    topic: { type: String, default: 'General', trim: true },
    question: { type: String, required: true, trim: true },
    options: [{ type: String, trim: true }],
    correctOptionIndex: { type: Number, default: null },
    correctAnswerText: { type: String, required: true, trim: true },
    keyPoints: [{ type: String, trim: true }],
    explanation: { type: String, default: '', trim: true },
    maxMarks: { type: Number, required: true, min: 1, max: 20, default: 1 },
    sourceReferences: [sourceReferenceSchema],
  },
  { _id: false }
);

const quizSchema = new mongoose.Schema(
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
    difficulty: {
      type: String,
      enum: ['easy', 'medium', 'hard'],
      required: true,
      default: 'medium',
    },
    documentIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Document',
        required: true,
      },
    ],
    documentSnapshots: [documentSnapshotSchema],
    questions: [quizQuestionSchema],
    totalMarks: {
      type: Number,
      required: true,
      min: 1,
    },
    generationMeta: {
      modelUsed: { type: String, default: '' },
      aiGenerated: { type: Boolean, default: true },
      questionCount: { type: Number, default: 0 },
      mcqCount: { type: Number, default: 0 },
      shortAnswerCount: { type: Number, default: 0 },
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

quizSchema.index({ userId: 1, createdAt: -1 });

quizSchema.methods.toTakingJSON = function toTakingJSON() {
  const obj = this.toJSON();
  obj.questions = (obj.questions || []).map((q) => ({
    questionId: q.questionId,
    type: q.type,
    topic: q.topic,
    question: q.question,
    options: q.type === 'mcq' ? q.options : [],
    maxMarks: q.maxMarks,
    sourceReferences: q.sourceReferences || [],
  }));
  return obj;
};

const Quiz = mongoose.model('Quiz', quizSchema);

export default Quiz;
