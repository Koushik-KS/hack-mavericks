const SOURCE_TYPE_LABELS = {
  document: 'Analyzed Document',
  existing_document: 'Analyzed PDF',
  image: 'Analyzed Image',
  text: 'Analyzed Notes',
  website: 'Analyzed Website',
  youtube: 'Analyzed YouTube',
  video_mp4: 'Analyzed Video',
};

/**
 * Derives the current session's attachable source metadata without referencing
 * any external session or non-session files.
 */
export function buildSessionSourceDescriptor(session) {
  if (!session || !session.id) return null;

  const charCount = Number(session.extractedContent?.charCount) || 0;
  const previewText =
    typeof session.extractedContent?.previewText === 'string'
      ? session.extractedContent.previewText.trim()
      : '';

  if (charCount <= 0 && !previewText) {
    return null;
  }

  const fileExt = typeof session.sourceMeta?.fileExt === 'string' ? session.sourceMeta.fileExt.toLowerCase() : '';
  const mimeType = typeof session.sourceMeta?.mimeType === 'string' ? session.sourceMeta.mimeType.toLowerCase() : '';
  const isPdf =
    mimeType === 'application/pdf' ||
    fileExt === '.pdf' ||
    session.sourceType === 'existing_document';

  const documentId = session.sourceMeta?.existingDocumentId
    ? String(session.sourceMeta.existingDocumentId)
    : null;

  const sourceLabel = isPdf
    ? 'Analyzed PDF'
    : fileExt
      ? `Analyzed ${fileExt.replace('.', '').toUpperCase()}`
      : SOURCE_TYPE_LABELS[session.sourceType] || 'Analyzed Material';

  const displayName =
    (typeof session.sourceMeta?.originalName === 'string' && session.sourceMeta.originalName.trim()) ||
    (typeof session.title === 'string' && session.title.trim()) ||
    'Current Session Source';

  return {
    key: `${String(session.id)}:${documentId || session.sourceType || 'source'}`,
    sessionId: String(session.id),
    documentId,
    title: displayName,
    sessionTitle: session.title || displayName,
    fileExt,
    mimeType,
    isPdf,
    sourceLabel,
    pageCount: session.sourceMeta?.pageCount || session.extractedContent?.unitCount || null,
    charCount,
  };
}

/**
 * Attaches the current session's source while preventing duplicate attachments.
 */
export function attachSessionSource(currentAttachment, session) {
  const descriptor = buildSessionSourceDescriptor(session);
  if (!descriptor) {
    return { attachment: null, alreadyAttached: false, reason: 'no_source' };
  }
  if (currentAttachment && currentAttachment.key === descriptor.key) {
    return { attachment: currentAttachment, alreadyAttached: true, reason: null };
  }
  return { attachment: descriptor, alreadyAttached: false, reason: null };
}
