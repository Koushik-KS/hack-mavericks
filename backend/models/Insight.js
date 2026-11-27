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

const insightItemSchema = new mongoose.Schema(
  {
    itemId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    detail: { type: String, required: true, trim: true },
    supportingEvidence: { type: String, default: '', trim: true },
    grounding: {
      type: String,
      enum: ['source_supported', 'ai_synthesized'],
      default: 'source_supported',
    },
    pagePrecisionNote: { type: String, default: '', trim: true },
    sourceReferences: [sourceReferenceSchema],
  },
  { _id: false }
);

const insightSchema = new mongoose.Schema(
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
    categories: {
      coreTakeaways: [insightItemSchema],
      importantConcepts: [insightItemSchema],
      keyFactsAndFindings: [insightItemSchema],
      conceptConnections: [insightItemSchema],
      practicalApplications: [insightItemSchema],
      pointsToRemember: [insightItemSchema],
      examAndResearchPoints: [insightItemSchema],
    },
    summary: {
      overviewNote: { type: String, default: '', trim: true },
      activeCategoriesCount: { type: Number, default: 0 },
      totalInsightsCount: { type: Number, default: 0 },
      unsupportedCategoriesNote: { type: String, default: '', trim: true },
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

insightSchema.index({ userId: 1, updatedAt: -1 });
insightSchema.index({ userId: 1, contextSignature: 1 });

const Insight = mongoose.model('Insight', insightSchema);

export default Insight;
