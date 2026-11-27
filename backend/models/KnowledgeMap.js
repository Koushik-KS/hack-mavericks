import mongoose from 'mongoose';

const sourceReferenceSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    documentTitle: { type: String, required: true, trim: true },
    pageNumbers: [{ type: Number }],
  },
  { _id: false }
);

const evidenceSnippetSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
    documentTitle: { type: String, required: true, trim: true },
    pageNumber: { type: Number, required: true, min: 1 },
    quote: { type: String, required: true, trim: true },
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

const conceptNodeSchema = new mongoose.Schema(
  {
    nodeId: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    shortDescription: { type: String, default: '', trim: true },
    explanation: { type: String, default: '', trim: true },
    category: { type: String, default: 'Concept', trim: true },
    importance: { type: String, default: '', trim: true },
    difficulty: {
      type: String,
      enum: ['Foundation', 'Intermediate', 'Advanced', 'Unspecified'],
      default: 'Unspecified',
    },
    sourceDocumentIds: [{ type: String }],
    sourceReferences: [sourceReferenceSchema],
    evidenceSnippets: [evidenceSnippetSchema],
  },
  { _id: false }
);

const conceptEdgeSchema = new mongoose.Schema(
  {
    edgeId: { type: String, required: true, trim: true },
    source: { type: String, required: true, trim: true },
    target: { type: String, required: true, trim: true },
    relationshipType: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    explanation: { type: String, default: '', trim: true },
    grounding: {
      type: String,
      enum: ['source_supported', 'ai_inferred'],
      default: 'source_supported',
    },
    sourceReferences: [sourceReferenceSchema],
  },
  { _id: false }
);

const knowledgeMapSchema = new mongoose.Schema(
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
    nodes: [conceptNodeSchema],
    edges: [conceptEdgeSchema],
    generationMeta: {
      modelUsed: { type: String, default: '' },
      aiGenerated: { type: Boolean, default: true },
      nodeCount: { type: Number, default: 0 },
      edgeCount: { type: Number, default: 0 },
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

knowledgeMapSchema.index({ userId: 1, updatedAt: -1 });
knowledgeMapSchema.index({ userId: 1, contextSignature: 1 });

const KnowledgeMap = mongoose.model('KnowledgeMap', knowledgeMapSchema);

export default KnowledgeMap;
