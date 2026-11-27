import mongoose from 'mongoose';

const sourceReferenceSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    documentTitle: { type: String, required: true, trim: true },
    pageNumbers: [{ type: Number }],
  },
  { _id: false }
);

const evaluatedAnswerSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true, trim: true },
    type: { type: String, enum: ['mcq', 'short_answer'], required: true },
    topic: { type: String, default: 'General', trim: true },
    question: { type: String, required: true, trim: true },
    options: [{ type: String }],
    selectedOptionIndex: { type: Number, default: null },
    answerText: { type: String, default: '', trim: true },
    isCorrect: { type: Boolean, required: true },
    marksAwarded: { type: Number, required: true, min: 0 },
    maxMarks: { type: Number, required: true, min: 1 },
    feedback: { type: String, default: '', trim: true },
    correctAnswerText: { type: String, default: '', trim: true },
    explanation: { type: String, default: '', trim: true },
    sourceReferences: [sourceReferenceSchema],
  },
  { _id: false }
);

const topicPerformanceSchema = new mongoose.Schema(
  {
    topic: { type: String, required: true, trim: true },
    marksAwarded: { type: Number, required: true, min: 0 },
    maxMarks: { type: Number, required: true, min: 0 },
    percentage: { type: Number, required: true, min: 0, max: 100 },
    correctCount: { type: Number, required: true, min: 0 },
    totalQuestions: { type: Number, required: true, min: 0 },
    isWeak: { type: Boolean, default: false },
  },
  { _id: false }
);

const quizAttemptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      required: true,
      index: true,
    },
    quizTitle: { type: String, required: true, trim: true },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    answers: [evaluatedAnswerSchema],
    score: { type: Number, required: true, min: 0 },
    totalMarks: { type: Number, required: true, min: 1 },
    percentage: { type: Number, required: true, min: 0, max: 100 },
    correctCount: { type: Number, required: true, min: 0 },
    totalQuestions: { type: Number, required: true, min: 1 },
    topicPerformance: [topicPerformanceSchema],
    weakTopics: [{ type: String, trim: true }],
    evaluationModelUsed: { type: String, default: '' },
    submittedAt: { type: Date, default: Date.now },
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

quizAttemptSchema.index({ userId: 1, submittedAt: -1 });
quizAttemptSchema.index({ userId: 1, quizId: 1, attemptNumber: -1 });

const QuizAttempt = mongoose.model('QuizAttempt', quizAttemptSchema);

export default QuizAttempt;
