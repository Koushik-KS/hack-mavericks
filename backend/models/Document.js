import mongoose from 'mongoose';

const keyConceptSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    definition: { type: String, required: true, trim: true },
    importance: { type: String, default: '', trim: true },
    sourcePages: [{ type: Number }],
  },
  { _id: false }
);

const topicSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    subtopics: [{ type: String, trim: true }],
    sourcePages: [{ type: Number }],
  },
  { _id: false }
);

const outlineItemSchema = new mongoose.Schema(
  {
    heading: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    sourcePages: [{ type: Number }],
    sourceType: {
      type: String,
      enum: ['extracted', 'inferred'],
      default: 'inferred',
    },
  },
  { _id: false }
);

const documentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      default: 'application/pdf',
    },
    fileSize: {
      type: Number,
      required: true,
      min: 1,
    },
    storageType: {
      type: String,
      enum: ['local'],
      default: 'local',
    },
    storageKey: {
      type: String,
      required: true,
      select: false,
    },
    pageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['uploaded', 'extracting', 'analyzing', 'completed', 'failed'],
      default: 'uploaded',
      index: true,
    },
    extractionMeta: {
      method: { type: String, enum: ['pdfjs', 'none'], default: 'none' },
      hasExtractableText: { type: Boolean, default: false },
      isPartial: { type: Boolean, default: false },
      extractedPagesCount: { type: Number, default: 0 },
      extractedCharCount: { type: Number, default: 0 },
      directOutlineCount: { type: Number, default: 0 },
      warnings: [{ type: String }],
    },
    analysis: {
      documentTitle: { type: String, default: '' },
      documentType: { type: String, default: '' },
      overview: { type: String, default: '' },
      summary: { type: String, default: '' },
      purpose: { type: String, default: '' },
      mainIdeas: [{ type: String }],
      supportingPoints: [{ type: String }],
      conclusion: { type: String, default: '' },
      keyConcepts: [keyConceptSchema],
      topics: [topicSchema],
      outline: [outlineItemSchema],
      importantTakeaways: [{ type: String }],
      difficulty: { type: String, default: '' },
      analysisWarnings: [{ type: String }],
      isPartialAnalysis: { type: Boolean, default: false },
      aiGenerated: { type: Boolean, default: true },
      modelUsed: { type: String, default: '' },
    },
    error: {
      code: { type: String, default: '' },
      message: { type: String, default: '' },
      stage: { type: String, default: '' },
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
    analyzedAt: {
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
        delete ret.storageKey;
        return ret;
      },
    },
  }
);

documentSchema.index({ userId: 1, createdAt: -1 });
documentSchema.index({ userId: 1, status: 1, createdAt: -1 });

const Document = mongoose.model('Document', documentSchema);

export default Document;
