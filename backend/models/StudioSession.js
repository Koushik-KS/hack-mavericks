import mongoose from 'mongoose';

const studioMessageSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, trim: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, trim: true },
    groundingNote: { type: String, default: '', trim: true },
    modelUsed: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const studioSessionSchema = new mongoose.Schema(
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
    sourceType: {
      type: String,
      enum: [
        'document',
        'image',
        'text',
        'website',
        'youtube',
        'video_mp4',
        'existing_document',
      ],
      required: true,
    },
    sourceMeta: {
      originalName: { type: String, default: '', trim: true },
      fileExt: { type: String, default: '', trim: true },
      mimeType: { type: String, default: '', trim: true },
      fileSize: { type: Number, default: null },
      sourceUrl: { type: String, default: '', trim: true },
      videoId: { type: String, default: '', trim: true },
      channelName: { type: String, default: '', trim: true },
      pageCount: { type: Number, default: null },
      durationSeconds: { type: Number, default: null },
      existingDocumentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Document',
        default: null,
      },
      extractionMethod: { type: String, default: '' },
      processingScope: { type: String, default: '' },
      transcriptAvailable: { type: Boolean, default: null },
      limitations: [{ type: String, trim: true }],
      warnings: [{ type: String, trim: true }],
    },
    extractedContent: {
      previewText: { type: String, default: '' },
      structuredText: { type: String, default: '' },
      charCount: { type: Number, default: 0 },
      unitCount: { type: Number, default: 0 },
    },
    sourceUnderstanding: {
      topicTitle: { type: String, default: '' },
      subjectArea: { type: String, default: '' },
      summary: { type: String, default: '' },
      conceptTags: [{ type: String, trim: true }],
      modelUsed: { type: String, default: '' },
    },
    activeMode: {
      type: String,
      enum: [
        'simple_explanation',
        'visual_learning',
        'analogies',
        'practical_examples',
        'revision_notes',
        'related_videos',
        'followup_chat',
      ],
      default: 'simple_explanation',
    },
    modeOutputs: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    messages: [studioMessageSchema],
    status: {
      type: String,
      enum: ['ready', 'failed'],
      default: 'ready',
    },
    lastAccessedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    minimize: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        ret.modeOutputs = ret.modeOutputs || {};
        if (ret.extractedContent) {
          ret.extractedContent = {
            previewText: ret.extractedContent.previewText || '',
            charCount: ret.extractedContent.charCount || 0,
            unitCount: ret.extractedContent.unitCount || 0,
          };
        }
        return ret;
      },
    },
  }
);

studioSessionSchema.index({ userId: 1, updatedAt: -1 });

const StudioSession = mongoose.model('StudioSession', studioSessionSchema);

export default StudioSession;
