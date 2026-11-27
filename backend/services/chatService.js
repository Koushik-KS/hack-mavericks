import crypto from 'node:crypto';
import mongoose from 'mongoose';
import ChatSession from '../models/ChatSession.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';
import {
  retrieveRelevantChatContext,
  validateAndLoadSelectedDocuments,
} from './documentContextService.js';

const MAX_MESSAGE_LENGTH = 4000;
const activeChatTurns = new Set();

export function validateChatResponsePayload(rawData, docsById) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned an invalid chat response.', 502, 'AI_INVALID_SCHEMA');
  }

  const answer = typeof rawData.answer === 'string' ? rawData.answer.trim() : '';
  if (!answer) {
    throw new AppError('AI returned an empty answer. Please retry.', 502, 'AI_EMPTY_RESPONSE');
  }

  const rawCitations = Array.isArray(rawData.citations) ? rawData.citations : [];
  const citations = [];
  const seenKey = new Set();

  for (const item of rawCitations) {
    if (!item || typeof item !== 'object') continue;
    const rawDocId = String(item.documentId || item.docId || '').trim();
    const doc = docsById.get(rawDocId);
    if (!doc) continue;

    const maxPage = Math.max(1, doc.pageCount || 1);
    const rawPages = Array.isArray(item.pageNumbers)
      ? item.pageNumbers
      : item.pageNumber
        ? [item.pageNumber]
        : [];
    const validPages = [
      ...new Set(
        rawPages
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxPage)
      ),
    ].sort((a, b) => a - b);

    const excerpt = typeof item.excerpt === 'string' ? item.excerpt.trim().slice(0, 400) : '';
    if (validPages.length === 0 && !excerpt) continue;

    const dedup = `${rawDocId}:${validPages.join(',')}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);

    citations.push({
      documentId: doc._id,
      documentTitle: doc.title,
      pageNumbers: validPages,
      excerpt,
    });
  }

  return {
    answer: answer.slice(0, 8000),
    citations: citations.slice(0, 12),
    includesExternalKnowledge: Boolean(rawData.includesExternalKnowledge),
    insufficientSourceContext: Boolean(rawData.insufficientSourceContext),
  };
}

function buildChatPrompt({ documents, retrievedContext, historyMessages, userMessage }) {
  const docList = documents
    .map((d) => `- documentId="${String(d._id)}", title="${d.title}", pages=${d.pageCount || 1}`)
    .join('\n');

  const historyText =
    historyMessages.length > 0
      ? historyMessages
          .slice(-10)
          .map((m) => `${m.role === 'user' ? 'Student' : 'KNOWORA Tutor'}: ${m.content}`)
          .join('\n\n')
      : 'No prior messages in this session.';

  return `You are KNOWORA's Document-Grounded AI Learning Tutor.
Help the student genuinely understand the concepts in their selected documents.

Selected Documents:
${docList}

Tutoring & Grounding Rules:
1. Base your answer strictly on the provided source pages below.
2. Explain clearly at the requested depth (simple terms, step-by-step, examples, comparisons, or comprehension check questions).
3. If the selected documents do NOT contain enough information to answer the question, state that clearly and set "insufficientSourceContext": true.
4. If you include brief general background knowledge beyond the uploaded documents to aid clarity, label it clearly in the text as "[General Knowledge]" and set "includesExternalKnowledge": true.
5. For every claim supported by the documents, attach accurate "citations" with the exact "documentId", valid integer "pageNumbers", and a short supporting "excerpt".
6. NEVER invent documentIds, page numbers, or fake citations. If no evidence exists in the text, return "citations": [].

Retrieved Document Context:
${retrievedContext}

Conversation History:
${historyText}

Current Student Message:
${userMessage}

Return ONE valid JSON object matching this exact schema:
{
  "answer": "Clear, helpful tutor response",
  "citations": [
    {
      "documentId": "<exact documentId>",
      "pageNumbers": [1],
      "excerpt": "Brief supporting evidence from the text"
    }
  ],
  "includesExternalKnowledge": false,
  "insufficientSourceContext": false
}`;
}

export async function createChatSession(userId, { documentIds, title = '' }) {
  const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);
  const cleanTitle =
    typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'New Study Chat';

  const session = await ChatSession.create({
    userId,
    title: cleanTitle,
    documentIds: loadedContext.documents.map((d) => d._id),
    documentSnapshots: loadedContext.documentSnapshots.map((s) => ({
      documentId: s.documentId,
      title: s.title,
      originalFilename: s.originalFilename,
      pageCount: s.pageCount,
    })),
    messages: [],
    lastMessageAt: new Date(),
  });

  await ActivityLog.create({
    userId,
    type: 'chat_session_created',
    documentId: loadedContext.documents[0]._id,
    resourceId: session._id,
    resourceType: 'chat_session',
    documentTitle: session.title,
    message: `Started AI chat "${session.title}" across ${loadedContext.documents.length} document(s).`,
  }).catch(() => {});

  return session.toJSON();
}

export async function listUserChatSessions(userId) {
  const sessions = await ChatSession.find({ userId })
    .sort({ lastMessageAt: -1 })
    .limit(50)
    .lean();

  return sessions.map((s) => ({
    id: String(s._id),
    title: s.title,
    documentIds: (s.documentIds || []).map((id) => String(id)),
    documentSnapshots: s.documentSnapshots || [],
    messageCount: Array.isArray(s.messages) ? s.messages.length : 0,
    lastMessagePreview:
      Array.isArray(s.messages) && s.messages.length > 0
        ? s.messages[s.messages.length - 1].content.slice(0, 120)
        : '',
    lastMessageAt: s.lastMessageAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }));
}

export async function getOwnedChatSession(userId, sessionId) {
  if (!mongoose.isValidObjectId(sessionId)) {
    throw new AppError('Invalid chat session identifier.', 400, 'INVALID_SESSION_ID');
  }
  const session = await ChatSession.findOne({ _id: sessionId, userId });
  if (!session) {
    throw new AppError('Chat session not found.', 404, 'CHAT_SESSION_NOT_FOUND');
  }
  return session;
}

export async function sendChatMessage(
  userId,
  sessionId,
  { content },
  aiClientOverride = null
) {
  const cleanContent = typeof content === 'string' ? content.trim() : '';
  if (!cleanContent) {
    throw new AppError('Message cannot be empty.', 400, 'EMPTY_MESSAGE');
  }
  if (cleanContent.length > MAX_MESSAGE_LENGTH) {
    throw new AppError(
      `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`,
      400,
      'MESSAGE_TOO_LONG'
    );
  }

  const session = await getOwnedChatSession(userId, sessionId);
  const lockKey = String(session._id);

  if (activeChatTurns.has(lockKey)) {
    throw new AppError(
      'Please wait for the current AI response to finish before sending another message.',
      409,
      'CHAT_TURN_IN_PROGRESS'
    );
  }

  activeChatTurns.add(lockKey);
  try {
    const loadedContext = await validateAndLoadSelectedDocuments(userId, session.documentIds);
    const retrievedContext = retrieveRelevantChatContext(
      loadedContext.documents,
      loadedContext.contentsByDocId,
      cleanContent
    );

    const prompt = buildChatPrompt({
      documents: loadedContext.documents,
      retrievedContext,
      historyMessages: session.messages || [],
      userMessage: cleanContent,
    });

    const { data: rawAiData, modelUsed } = await requestGeminiJson({
      prompt,
      temperature: 0.25,
      userId,
      aiClientOverride,
    });

    const validated = validateChatResponsePayload(rawAiData, loadedContext.docsById);
    const now = new Date();

    const userMsg = {
      messageId: crypto.randomUUID(),
      role: 'user',
      content: cleanContent,
      citations: [],
      includesExternalKnowledge: false,
      insufficientSourceContext: false,
      modelUsed: '',
      createdAt: now,
    };

    const assistantMsg = {
      messageId: crypto.randomUUID(),
      role: 'assistant',
      content: validated.answer,
      citations: validated.citations,
      includesExternalKnowledge: validated.includesExternalKnowledge,
      insufficientSourceContext: validated.insufficientSourceContext,
      modelUsed,
      createdAt: new Date(now.getTime() + 1),
    };

    session.messages.push(userMsg, assistantMsg);
    session.lastMessageAt = assistantMsg.createdAt;

    if (session.title === 'New Study Chat' && session.messages.length === 2) {
      session.title = cleanContent.replace(/\s+/g, ' ').slice(0, 72);
    }

    await session.save();

    return {
      session: session.toJSON(),
      userMessage: userMsg,
      assistantMessage: assistantMsg,
    };
  } finally {
    activeChatTurns.delete(lockKey);
  }
}

export async function updateOwnedChatSession(userId, sessionId, { title, documentIds }) {
  const session = await getOwnedChatSession(userId, sessionId);

  if (title !== undefined) {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanTitle) {
      throw new AppError('Session title cannot be empty.', 400, 'INVALID_SESSION_TITLE');
    }
    if (cleanTitle.length > 160) {
      throw new AppError('Session title cannot exceed 160 characters.', 400, 'INVALID_SESSION_TITLE');
    }
    session.title = cleanTitle;
  }

  if (documentIds !== undefined) {
    const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);
    session.documentIds = loadedContext.documents.map((d) => d._id);
    session.documentSnapshots = loadedContext.documentSnapshots.map((s) => ({
      documentId: s.documentId,
      title: s.title,
      originalFilename: s.originalFilename,
      pageCount: s.pageCount,
    }));
  }

  await session.save();
  return session.toJSON();
}

export async function deleteOwnedChatSession(userId, sessionId) {
  const session = await getOwnedChatSession(userId, sessionId);
  await Promise.all([
    ChatSession.deleteOne({ _id: session._id, userId }),
    ActivityLog.deleteMany({ resourceId: session._id, resourceType: 'chat_session', userId }),
  ]);
  return { deletedId: String(session._id) };
}
