import mongoose from 'mongoose';
import Document from '../models/Document.js';
import KnowledgeMap from '../models/KnowledgeMap.js';
import LearningPath from '../models/LearningPath.js';
import ChatSession from '../models/ChatSession.js';
import Quiz from '../models/Quiz.js';
import AnswerPaperSession from '../models/AnswerPaperSession.js';
import Insight from '../models/Insight.js';
import { AppError } from '../utils/AppError.js';
import { deleteOwnedDocument } from './documentService.js';
import { deleteOwnedKnowledgeMap } from './knowledgeMapService.js';
import { deleteOwnedLearningPath } from './learningPathService.js';
import { deleteOwnedChatSession } from './chatService.js';
import { deleteOwnedQuiz } from './quizService.js';
import { deleteOwnedAnswerPaperSession } from './answerPaperService.js';
import { deleteOwnedInsight } from './insightService.js';

export const VALID_LIBRARY_CATEGORIES = new Set([
  'all',
  'documents',
  'knowledge_maps',
  'learning_paths',
  'ai_chats',
  'quizzes',
  'answer_papers',
  'key_insights',
]);

export const VALID_LIBRARY_STATUSES = new Set([
  'all',
  'completed',
  'processing',
  'failed',
  'uploaded',
  'saved',
]);

export const VALID_LIBRARY_SORTS = new Set(['newest', 'oldest', 'title_asc', 'title_desc']);

function buildDocReferenceIndex(maps, paths, chats, quizzes, insights) {
  const refMap = new Map();

  const registerRefs = (docIds, fieldKey) => {
    for (const id of docIds || []) {
      const idStr = String(id);
      const entry = refMap.get(idStr) || {
        knowledgeMaps: 0,
        learningPaths: 0,
        chatSessions: 0,
        quizzes: 0,
        keyInsights: 0,
        total: 0,
      };
      entry[fieldKey] += 1;
      entry.total += 1;
      refMap.set(idStr, entry);
    }
  };

  for (const m of maps) registerRefs(m.documentIds, 'knowledgeMaps');
  for (const p of paths) registerRefs(p.documentIds, 'learningPaths');
  for (const c of chats) registerRefs(c.documentIds, 'chatSessions');
  for (const q of quizzes) registerRefs(q.documentIds, 'quizzes');
  for (const ins of insights) registerRefs(ins.documentIds, 'keyInsights');

  return refMap;
}

function normalizeStatusFilterMatch(itemStatus, filterStatus) {
  if (!filterStatus || filterStatus === 'all') return true;
  if (filterStatus === 'processing') {
    return itemStatus === 'processing' || itemStatus === 'extracting' || itemStatus === 'analyzing';
  }
  return itemStatus === filterStatus;
}

export async function getUserLibraryItems(userId, query = {}) {
  const rawCategory = typeof query.category === 'string' ? query.category.trim().toLowerCase() : 'all';
  const rawStatus = typeof query.status === 'string' ? query.status.trim().toLowerCase() : 'all';
  const rawSort = typeof query.sort === 'string' ? query.sort.trim().toLowerCase() : 'newest';
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : '';

  if (!VALID_LIBRARY_CATEGORIES.has(rawCategory)) {
    throw new AppError('Invalid library category filter.', 400, 'INVALID_LIBRARY_CATEGORY');
  }
  if (!VALID_LIBRARY_STATUSES.has(rawStatus)) {
    throw new AppError('Invalid library status filter.', 400, 'INVALID_LIBRARY_STATUS');
  }
  if (!VALID_LIBRARY_SORTS.has(rawSort)) {
    throw new AppError('Invalid library sort order.', 400, 'INVALID_LIBRARY_SORT');
  }

  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 12));

  const [docs, maps, paths, chats, quizzes, papers, insights] = await Promise.all([
    Document.find({ userId })
      .select('title originalFilename mimeType fileSize pageCount status analysis.overview uploadedAt createdAt updatedAt')
      .lean(),
    KnowledgeMap.find({ userId })
      .select('title documentIds documentSnapshots generationMeta.nodeCount generationMeta.edgeCount createdAt updatedAt')
      .lean(),
    LearningPath.find({ userId })
      .select('title description documentIds documentSnapshots progress createdAt updatedAt')
      .lean(),
    ChatSession.find({ userId })
      .select('title documentIds documentSnapshots messageCount lastMessageAt createdAt updatedAt')
      .lean(),
    Quiz.find({ userId })
      .select('title difficulty documentIds documentSnapshots totalMarks generationMeta.questionCount createdAt updatedAt')
      .lean(),
    AnswerPaperSession.find({ userId })
      .select('title status questionPaper.originalFilename answerSheets.originalFilename evaluation.totalMarksAwarded evaluation.totalMaxMarks evaluation.percentage createdAt updatedAt')
      .lean(),
    Insight.find({ userId })
      .select('title documentIds documentSnapshots summary.overviewNote summary.totalInsightsCount summary.activeCategoriesCount createdAt updatedAt')
      .lean(),
  ]);

  const docRefs = buildDocReferenceIndex(maps, paths, chats, quizzes, insights);

  const normalizedAll = [
    ...docs.map((d) => {
      const id = String(d._id);
      const refs = docRefs.get(id) || {
        knowledgeMaps: 0,
        learningPaths: 0,
        chatSessions: 0,
        quizzes: 0,
        keyInsights: 0,
        total: 0,
      };
      return {
        id,
        category: 'documents',
        categoryLabel: 'Document',
        title: d.title,
        subtitle: d.originalFilename || '',
        description: d.analysis?.overview || '',
        fileType: 'PDF',
        fileSize: d.fileSize || null,
        pageCount: d.pageCount > 0 ? d.pageCount : null,
        status: d.status,
        metaText: [
          d.pageCount > 0 ? `${d.pageCount} pages` : null,
          refs.total > 0 ? `Used in ${refs.total} study module(s)` : null,
        ]
          .filter(Boolean)
          .join(' • '),
        referencedBy: refs,
        canDeleteDirectly: true,
        openPath: `/document-analysis?doc=${id}`,
        createdAt: d.uploadedAt || d.createdAt,
        updatedAt: d.updatedAt,
      };
    }),
    ...maps.map((m) => {
      const id = String(m._id);
      return {
        id,
        category: 'knowledge_maps',
        categoryLabel: 'Knowledge Map',
        title: m.title,
        subtitle: `${(m.documentSnapshots || []).map((s) => s.title).join(', ')}`,
        description: '',
        fileType: 'Concept Graph',
        fileSize: null,
        pageCount: null,
        status: 'saved',
        metaText: `${m.generationMeta?.nodeCount || 0} concepts • ${m.generationMeta?.edgeCount || 0} links`,
        sourceDocumentCount: m.documentIds?.length || 0,
        canDeleteDirectly: true,
        openPath: `/knowledge-map?id=${id}`,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
      };
    }),
    ...paths.map((p) => {
      const id = String(p._id);
      return {
        id,
        category: 'learning_paths',
        categoryLabel: 'Learning Path',
        title: p.title,
        subtitle: `${(p.documentSnapshots || []).map((s) => s.title).join(', ')}`,
        description: p.description || '',
        fileType: 'Study Path',
        fileSize: null,
        pageCount: null,
        status: (p.progress?.percentage || 0) === 100 ? 'completed' : 'saved',
        metaText: `${p.progress?.completedLessons || 0}/${p.progress?.totalLessons || 0} lessons (${p.progress?.percentage || 0}%)`,
        sourceDocumentCount: p.documentIds?.length || 0,
        canDeleteDirectly: true,
        openPath: `/learning-path?id=${id}`,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
    ...chats.map((c) => {
      const id = String(c._id);
      return {
        id,
        category: 'ai_chats',
        categoryLabel: 'AI Chat',
        title: c.title,
        subtitle: `${(c.documentSnapshots || []).map((s) => s.title).join(', ')}`,
        description: '',
        fileType: 'Tutor Session',
        fileSize: null,
        pageCount: null,
        status: 'saved',
        metaText: `${c.messageCount || 0} message(s) • ${c.documentIds?.length || 0} doc(s)`,
        sourceDocumentCount: c.documentIds?.length || 0,
        canDeleteDirectly: true,
        openPath: `/ai-chat?session=${id}`,
        createdAt: c.createdAt,
        updatedAt: c.lastMessageAt || c.updatedAt,
      };
    }),
    ...quizzes.map((q) => {
      const id = String(q._id);
      return {
        id,
        category: 'quizzes',
        categoryLabel: 'Quiz',
        title: q.title,
        subtitle: `${(q.documentSnapshots || []).map((s) => s.title).join(', ')}`,
        description: '',
        fileType: `Quiz (${q.difficulty})`,
        fileSize: null,
        pageCount: null,
        status: 'saved',
        metaText: `${q.generationMeta?.questionCount || 0} questions • ${q.totalMarks || 0} marks`,
        sourceDocumentCount: q.documentIds?.length || 0,
        canDeleteDirectly: true,
        openPath: `/quiz-practice?quiz=${id}`,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
      };
    }),
    ...papers.map((p) => {
      const id = String(p._id);
      return {
        id,
        category: 'answer_papers',
        categoryLabel: 'Answer Paper',
        title: p.title,
        subtitle: p.questionPaper?.originalFilename || '',
        description: '',
        fileType: 'PDF / Handwritten',
        fileSize: null,
        pageCount: null,
        status: p.status,
        metaText:
          p.status === 'completed'
            ? `${p.evaluation?.totalMarksAwarded ?? 0}/${p.evaluation?.totalMaxMarks ?? 0} marks (${p.evaluation?.percentage ?? 0}%)`
            : `${p.answerSheets?.length || 0} answer sheet(s)`,
        canDeleteDirectly: p.status !== 'processing',
        openPath: `/answer-paper-analyzer?session=${id}`,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
    ...insights.map((ins) => {
      const id = String(ins._id);
      return {
        id,
        category: 'key_insights',
        categoryLabel: 'Key Insights',
        title: ins.title,
        subtitle: `${(ins.documentSnapshots || []).map((s) => s.title).join(', ')}`,
        description: ins.summary?.overviewNote || '',
        fileType: 'Insights Synthesis',
        fileSize: null,
        pageCount: null,
        status: 'saved',
        metaText: `${ins.summary?.totalInsightsCount || 0} insights • ${ins.summary?.activeCategoriesCount || 0} categories`,
        sourceDocumentCount: ins.documentIds?.length || 0,
        canDeleteDirectly: true,
        openPath: `/key-insights?id=${id}`,
        createdAt: ins.createdAt,
        updatedAt: ins.updatedAt,
      };
    }),
  ];

  // Apply search & status filters first so category counts match the active search/status
  const searchLower = search.toLowerCase();
  const matchingSearchAndStatus = normalizedAll.filter((item) => {
    if (!normalizeStatusFilterMatch(item.status, rawStatus)) {
      return false;
    }
    if (!searchLower) return true;
    return (
      (item.title || '').toLowerCase().includes(searchLower) ||
      (item.subtitle || '').toLowerCase().includes(searchLower) ||
      (item.description || '').toLowerCase().includes(searchLower) ||
      (item.categoryLabel || '').toLowerCase().includes(searchLower)
    );
  });

  const counts = {
    all: matchingSearchAndStatus.length,
    documents: 0,
    knowledge_maps: 0,
    learning_paths: 0,
    ai_chats: 0,
    quizzes: 0,
    answer_papers: 0,
    key_insights: 0,
  };
  for (const item of matchingSearchAndStatus) {
    if (Object.hasOwn(counts, item.category)) {
      counts[item.category] += 1;
    }
  }

  const filteredByCategory =
    rawCategory === 'all'
      ? matchingSearchAndStatus
      : matchingSearchAndStatus.filter((item) => item.category === rawCategory);

  filteredByCategory.sort((a, b) => {
    if (rawSort === 'oldest') {
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    }
    if (rawSort === 'title_asc') {
      return (a.title || '').localeCompare(b.title || '');
    }
    if (rawSort === 'title_desc') {
      return (b.title || '').localeCompare(a.title || '');
    }
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  const total = filteredByCategory.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * limit;
  const items = filteredByCategory.slice(startIdx, startIdx + limit);

  return {
    items,
    counts,
    totalLibrarySize: normalizedAll.length,
    pagination: {
      total,
      page: safePage,
      limit,
      totalPages,
    },
  };
}

export async function deleteLibraryItem(userId, category, itemId, { force = false } = {}) {
  if (!VALID_LIBRARY_CATEGORIES.has(category) || category === 'all') {
    throw new AppError('Invalid library item category.', 400, 'INVALID_LIBRARY_CATEGORY');
  }
  if (!mongoose.isValidObjectId(itemId)) {
    throw new AppError('Invalid library item identifier.', 400, 'INVALID_LIBRARY_ITEM_ID');
  }

  if (category === 'documents') {
    const doc = await Document.findOne({ _id: itemId, userId }).select('_id title').lean();
    if (!doc) {
      throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
    }

    if (!force) {
      const [mapsCount, pathsCount, chatsCount, quizzesCount, insightsCount] = await Promise.all([
        KnowledgeMap.countDocuments({ userId, documentIds: doc._id }),
        LearningPath.countDocuments({ userId, documentIds: doc._id }),
        ChatSession.countDocuments({ userId, documentIds: doc._id }),
        Quiz.countDocuments({ userId, documentIds: doc._id }),
        Insight.countDocuments({ userId, documentIds: doc._id }),
      ]);
      const totalRefs = mapsCount + pathsCount + chatsCount + quizzesCount + insightsCount;
      if (totalRefs > 0) {
        throw new AppError(
          `"${doc.title}" is currently referenced by ${totalRefs} saved study item(s) across other modules. Confirm force deletion to permanently remove the PDF file.`,
          409,
          'DOCUMENT_REFERENCED_IN_MODULES',
          {
            totalRefs,
            knowledgeMaps: mapsCount,
            learningPaths: pathsCount,
            chatSessions: chatsCount,
            quizzes: quizzesCount,
            keyInsights: insightsCount,
          }
        );
      }
    }

    const res = await deleteOwnedDocument(userId, itemId);
    return { ...res, category };
  }

  if (category === 'knowledge_maps') {
    const res = await deleteOwnedKnowledgeMap(userId, itemId);
    return { ...res, category };
  }
  if (category === 'learning_paths') {
    const res = await deleteOwnedLearningPath(userId, itemId);
    return { ...res, category };
  }
  if (category === 'ai_chats') {
    const res = await deleteOwnedChatSession(userId, itemId);
    return { ...res, category };
  }
  if (category === 'quizzes') {
    const res = await deleteOwnedQuiz(userId, itemId);
    return { ...res, category };
  }
  if (category === 'answer_papers') {
    const res = await deleteOwnedAnswerPaperSession(userId, itemId);
    return { ...res, category };
  }
  if (category === 'key_insights') {
    const res = await deleteOwnedInsight(userId, itemId);
    return { ...res, category };
  }

  throw new AppError('Unsupported library category.', 400, 'INVALID_LIBRARY_CATEGORY');
}
