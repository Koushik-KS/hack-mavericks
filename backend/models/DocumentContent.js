import mongoose from 'mongoose';

const pageTextSchema = new mongoose.Schema(
  {
    pageNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    text: {
      type: String,
      default: '',
    },
  },
  { _id: false }
);

const documentContentSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      unique: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    pages: [pageTextSchema],
    totalCharacters: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

const DocumentContent = mongoose.model('DocumentContent', documentContentSchema);

export default DocumentContent;
