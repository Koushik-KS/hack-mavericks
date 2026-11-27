import mongoose from 'mongoose';

const extractedQuestionSchema = new mongoose.Schema(
  {
    questionNumber: { type: String, required: true, trim: true },
    questionText: { type: String, required: true, trim: true },
    maxMarks: { type: Number, required: true, min: 0.5, max: 200 },
    rubricHints: [{ type: String, trim: true }],
  },
  { _id: false }
);

const answerSheetFileSchema = new mongoose.Schema(
  {
    sheetId: { type: String, required: true, trim: true },
    originalFilename: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, trim: true },
    fileSize: { type: Number, required: true, min: 1 },
    storageKey: { type: String, required: true, select: false },
  },
  { _id: false }
);

const questionEvaluationSchema = new mongoose.Schema(
  {
    questionNumber: { type: String, required: true, trim: true },
    questionText: { type: String, required: true, trim: true },
    maxMarks: { type: Number, required: true, min: 0.5 },
    marksAwarded: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['answered', 'partial', 'incorrect', 'missing', 'unreadable'],
      default: 'answered',
    },
    transcribedAnswer: { type: String, default: '', trim: true },
    rubricSummary: { type: String, default: '', trim: true },
    strengths: [{ type: String, trim: true }],
    missingPoints: [{ type: String, trim: true }],
    corrections: [{ type: String, trim: true }],
    feedback: { type: String, default: '', trim: true },
    modelAnswer: { type: String, default: '', trim: true },
    confidence: {
      type: String,
      enum: ['high', 'medium', 'low'],
      default: 'medium',
    },
  },
  { _id: false }
);

const answerPaperSessionSchema = new mongoose.Schema(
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
    status: {
      type: String,
      enum: ['processing', 'completed', 'failed'],
      default: 'processing',
      index: true,
    },
    questionPaper: {
      originalFilename: { type: String, required: true, trim: true },
      mimeType: { type: String, default: 'application/pdf' },
      fileSize: { type: Number, required: true, min: 1 },
      storageKey: { type: String, required: true, select: false },
      pageCount: { type: Number, default: 0 },
      extractionSource: { type: String, enum: ['pdfjs', 'multimodal', 'none'], default: 'none' },
      questions: [extractedQuestionSchema],
    },
    answerSheets: [answerSheetFileSchema],
    evaluation: {
      questionEvaluations: [questionEvaluationSchema],
      totalMarksAwarded: { type: Number, default: 0, min: 0 },
      totalMaxMarks: { type: Number, default: 0, min: 0 },
      percentage: { type: Number, default: 0, min: 0, max: 100 },
      overallSummary: { type: String, default: '' },
      unreadableNotes: [{ type: String }],
      warnings: [{ type: String }],
      aiGenerated: { type: Boolean, default: true },
      modelUsed: { type: String, default: '' },
    },
    error: {
      code: { type: String, default: '' },
      message: { type: String, default: '' },
      stage: { type: String, default: '' },
    },
    evaluatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        if (ret.questionPaper) {
          delete ret.questionPaper.storageKey;
        }
        if (Array.isArray(ret.answerSheets)) {
          ret.answerSheets = ret.answerSheets.map((sheet) => {
            const copy = { ...sheet };
            delete copy.storageKey;
            return copy;
          });
        }
        return ret;
      },
    },
  }
);

answerPaperSessionSchema.index({ userId: 1, createdAt: -1 });

const AnswerPaperSession = mongoose.model('AnswerPaperSession', answerPaperSessionSchema);

export default AnswerPaperSession;
