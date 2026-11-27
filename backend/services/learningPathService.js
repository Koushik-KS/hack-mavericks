import mongoose from 'mongoose';
import LearningPath from '../models/LearningPath.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';
import {
  buildStructuredLearningContext,
  validateAndLoadSelectedDocuments,
  validateSourceReferences,
} from './documentContextService.js';

const activePathJobs = new Set();

const REQUIRED_STAGES = [
  {
    stageKey: 'foundation',
    title: 'Foundation',
    difficulty: 'Foundation',
    description: 'Core terminology, definitions, and prerequisite concepts.',
  },
  {
    stageKey: 'intermediate',
    title: 'Intermediate',
    difficulty: 'Intermediate',
    description: 'How core mechanisms and concepts connect together.',
  },
  {
    stageKey: 'advanced',
    title: 'Advanced',
    difficulty: 'Advanced',
    description: 'Deep reasoning, edge cases, applications, and synthesis.',
  },
  {
    stageKey: 'revision',
    title: 'Revision',
    difficulty: 'Revision',
    description: 'High-yield review, memory prompts, and active recall checks.',
  },
];

function computePathProgress(stages = [], previousCurrentId = '') {
  const allLessons = stages.flatMap((s) => s.lessons || []);
  const totalLessons = allLessons.length;
  const completedLessons = allLessons.filter((l) => l.status === 'completed').length;
  const inProgressLessons = allLessons.filter((l) => l.status === 'in_progress').length;
  const percentage = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

  let currentLessonId = previousCurrentId;
  const currentLesson = allLessons.find((l) => l.lessonId === previousCurrentId);
  if (!currentLesson || currentLesson.status === 'completed') {
    const nextIncomplete =
      allLessons.find((l) => l.status === 'in_progress') ||
      allLessons.find((l) => l.status === 'not_started') ||
      allLessons[0];
    currentLessonId = nextIncomplete ? nextIncomplete.lessonId : '';
  }

  return {
    totalLessons,
    completedLessons,
    inProgressLessons,
    percentage,
    currentLessonId,
    lastAccessedAt: new Date(),
  };
}

export function validateLearningPathPayload(rawData, docsById, modelUsed, extraWarnings = []) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned invalid learning path structure.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawStages = Array.isArray(rawData.stages) ? rawData.stages : [];
  const usedLessonIds = new Set();

  const stages = REQUIRED_STAGES.map((stageMeta) => {
    const matchedRaw = rawStages.find(
      (s) =>
        s &&
        typeof s.stageKey === 'string' &&
        s.stageKey.trim().toLowerCase() === stageMeta.stageKey
    );

    const rawLessons = Array.isArray(matchedRaw?.lessons) ? matchedRaw.lessons : [];
    const lessons = [];

    for (let i = 0; i < rawLessons.length && lessons.length < 6; i += 1) {
      const item = rawLessons[i];
      if (!item || typeof item !== 'object') continue;

      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
      if (!title || !explanation) continue;

      let lessonId =
        typeof item.lessonId === 'string' && item.lessonId.trim()
          ? item.lessonId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
          : `${stageMeta.stageKey}_${i + 1}`;
      if (usedLessonIds.has(lessonId)) {
        lessonId = `${stageMeta.stageKey}_${i + 1}_${usedLessonIds.size + 1}`;
      }
      usedLessonIds.add(lessonId);

      const normalizeList = (arr, limit = 8) =>
        Array.isArray(arr)
          ? arr
              .map((v) => (typeof v === 'string' ? v.trim() : ''))
              .filter(Boolean)
              .slice(0, limit)
          : [];

      const selfCheckQuestions = Array.isArray(item.selfCheckQuestions)
        ? item.selfCheckQuestions
            .filter((q) => q && typeof q.question === 'string' && q.question.trim())
            .map((q) => ({
              question: q.question.trim().slice(0, 400),
              hint: typeof q.hint === 'string' ? q.hint.trim().slice(0, 400) : '',
            }))
            .slice(0, 4)
        : [];

      const rawMinutes = Number(item.estimatedMinutes);
      const estimatedMinutes =
        Number.isFinite(rawMinutes) && rawMinutes >= 2 && rawMinutes <= 120
          ? Math.round(rawMinutes)
          : 10;

      lessons.push({
        lessonId,
        title: title.slice(0, 160),
        stage: stageMeta.stageKey,
        topic: typeof item.topic === 'string' ? item.topic.trim().slice(0, 100) : stageMeta.title,
        difficulty: stageMeta.difficulty,
        estimatedMinutes,
        objectives: normalizeList(item.objectives, 5),
        explanation: explanation.slice(0, 4000),
        externalContextNote:
          typeof item.externalContextNote === 'string'
            ? item.externalContextNote.trim().slice(0, 600)
            : '',
        importantConcepts: normalizeList(item.importantConcepts, 10),
        examples: normalizeList(item.examples, 4),
        keyTakeaways: normalizeList(item.keyTakeaways, 6),
        selfCheckQuestions,
        sourceReferences: validateSourceReferences(item.sourceReferences, docsById),
        status: 'not_started',
        startedAt: null,
        completedAt: null,
      });
    }

    return {
      stageKey: stageMeta.stageKey,
      title: stageMeta.title,
      description:
        typeof matchedRaw?.description === 'string' && matchedRaw.description.trim()
          ? matchedRaw.description.trim().slice(0, 300)
          : stageMeta.description,
      lessons,
    };
  });

  const totalLessons = stages.reduce((sum, s) => sum + s.lessons.length, 0);
  if (totalLessons === 0) {
    throw new AppError(
      'AI could not generate structured lessons from the selected documents. Please retry.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const aiWarnings = Array.isArray(rawData.warnings)
    ? rawData.warnings.filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim())
    : [];

  return {
    title: typeof rawData.title === 'string' ? rawData.title.trim().slice(0, 200) : '',
    description:
      typeof rawData.description === 'string' ? rawData.description.trim().slice(0, 600) : '',
    stages,
    progress: computePathProgress(stages),
    generationMeta: {
      modelUsed,
      aiGenerated: true,
      warnings: [...new Set([...extraWarnings, ...aiWarnings])],
      generatedAt: new Date(),
    },
  };
}

function buildLearningPathPrompt(documents, contextText) {
  const docList = documents
    .map((d) => `- documentId="${String(d._id)}", title="${d.title}", pages=${d.pageCount || 1}`)
    .join('\n');

  return `You are KNOWORA's Curriculum Designer.
Create a progressive, document-grounded 4-stage Learning Path strictly based on the selected documents below.

Selected Documents:
${docList}

Required Stages (in exact order):
1. "foundation": Introduce core terminology, definitions, and prerequisites found in the documents.
2. "intermediate": Connect concepts and explain mechanisms, workflows, and relationships.
3. "advanced": Cover deeper reasoning, complex applications, edge cases, and limitations supported by the material.
4. "revision": Provide condensed high-yield review, key concept recall prompts, and self-check questions covering earlier stages.

Rules:
- Generate 1 to 3 concrete lessons per stage (4 to 10 total lessons depending on material depth).
- Ground every lesson explanation, example, and citation in the provided documents.
- Preserve exact "documentId" values and valid integer "pageNumbers" within each document's page range.
- If you add helpful general educational bridging context that is not directly inside the uploaded document, document it explicitly in "externalContextNote"; otherwise leave "externalContextNote" as "".

Source Material:
${contextText}

Return ONE valid JSON object matching this schema:
{
  "title": "Descriptive title for this learning path",
  "description": "2-sentence overview of what the learner will master",
  "stages": [
    {
      "stageKey": "foundation | intermediate | advanced | revision",
      "description": "Stage focus",
      "lessons": [
        {
          "lessonId": "foundation_1",
          "title": "Lesson title",
          "topic": "Specific topic from document",
          "estimatedMinutes": 10,
          "objectives": ["Objective 1", "Objective 2"],
          "explanation": "Clear multi-paragraph educational explanation grounded in the source",
          "externalContextNote": "",
          "importantConcepts": ["Concept A", "Concept B"],
          "examples": ["Concrete example from the source"],
          "keyTakeaways": ["Takeaway 1", "Takeaway 2"],
          "selfCheckQuestions": [
            { "question": "Recall question based on this lesson", "hint": "Brief hint grounded in source" }
          ],
          "sourceReferences": [
            { "documentId": "<exact documentId>", "pageNumbers": [1, 2] }
          ]
        }
      ]
    }
  ],
  "warnings": []
}`;
}

async function generatePathFromDocuments(userId, loadedContext, customTitle, aiClientOverride) {
  const { documents, docsById, contentsByDocId, documentSnapshots, contextSignature } = loadedContext;
  const { contextText, warnings } = buildStructuredLearningContext(documents, contentsByDocId);

  const prompt = buildLearningPathPrompt(documents, contextText);
  const { data: rawAiData, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.25,
    userId,
    aiClientOverride,
  });

  const validated = validateLearningPathPayload(rawAiData, docsById, modelUsed, warnings);
  const defaultTitle =
    documents.length === 1
      ? `${documents[0].title} — Learning Path`
      : `${documents[0].title} + ${documents.length - 1} more — Learning Path`;

  return {
    userId,
    title: (typeof customTitle === 'string' && customTitle.trim()) || validated.title || defaultTitle,
    description: validated.description,
    documentIds: documents.map((d) => d._id),
    documentSnapshots,
    contextSignature,
    stages: validated.stages,
    progress: validated.progress,
    generationMeta: validated.generationMeta,
  };
}

export async function createOrFetchLearningPath(
  userId,
  { documentIds, title = '', forceRegenerate = false },
  aiClientOverride = null
) {
  const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);

  if (!forceRegenerate) {
    const cached = await LearningPath.findOne({
      userId,
      contextSignature: loadedContext.contextSignature,
    }).sort({ updatedAt: -1 });

    if (cached) {
      return {
        learningPath: cached.toJSON(),
        cached: true,
      };
    }
  }

  const payload = await generatePathFromDocuments(userId, loadedContext, title, aiClientOverride);
  const created = await LearningPath.create(payload);

  await ActivityLog.create({
    userId,
    type: 'learning_path_generated',
    documentId: loadedContext.documents[0]._id,
    resourceId: created._id,
    resourceType: 'learning_path',
    documentTitle: created.title,
    message: `Created learning path "${created.title}" (${created.progress.totalLessons} lessons).`,
  }).catch(() => {});

  return {
    learningPath: created.toJSON(),
    cached: false,
  };
}

export async function listUserLearningPaths(userId) {
  const paths = await LearningPath.find({ userId })
    .select('-stages.lessons.explanation -stages.lessons.examples -stages.lessons.selfCheckQuestions')
    .sort({ updatedAt: -1 })
    .limit(50);

  return paths.map((p) => p.toJSON());
}

export async function getOwnedLearningPath(userId, pathId) {
  if (!mongoose.isValidObjectId(pathId)) {
    throw new AppError('Invalid learning path identifier.', 400, 'INVALID_PATH_ID');
  }
  const learningPath = await LearningPath.findOne({ _id: pathId, userId });
  if (!learningPath) {
    throw new AppError('Learning path not found.', 404, 'LEARNING_PATH_NOT_FOUND');
  }
  return learningPath;
}

export async function updateLearningPathProgress(userId, pathId, { lessonId, status }) {
  const allowedStatuses = new Set(['not_started', 'in_progress', 'completed']);
  const cleanLessonId = typeof lessonId === 'string' ? lessonId.trim() : '';

  if (!cleanLessonId) {
    throw new AppError('Lesson ID is required.', 400, 'MISSING_LESSON_ID');
  }
  if (!allowedStatuses.has(status)) {
    throw new AppError(
      'Invalid lesson status. Must be not_started, in_progress, or completed.',
      400,
      'INVALID_LESSON_STATUS'
    );
  }

  const learningPath = await getOwnedLearningPath(userId, pathId);

  let targetLesson = null;
  for (const stage of learningPath.stages) {
    const match = stage.lessons.find((l) => l.lessonId === cleanLessonId);
    if (match) {
      targetLesson = match;
      break;
    }
  }

  if (!targetLesson) {
    throw new AppError('Lesson not found in this learning path.', 404, 'LESSON_NOT_FOUND');
  }

  const previousStatus = targetLesson.status;
  const now = new Date();

  if (previousStatus === 'completed' && status === 'completed') {
    // Idempotent duplicate completion protection: keep original completedAt & skip duplicate log
    learningPath.progress = computePathProgress(learningPath.stages, cleanLessonId);
    await learningPath.save();
    return {
      learningPath: learningPath.toJSON(),
      alreadyCompleted: true,
    };
  }

  targetLesson.status = status;
  if (status === 'not_started') {
    targetLesson.startedAt = null;
    targetLesson.completedAt = null;
  } else if (status === 'in_progress') {
    targetLesson.startedAt = targetLesson.startedAt || now;
    targetLesson.completedAt = null;
  } else if (status === 'completed') {
    targetLesson.startedAt = targetLesson.startedAt || now;
    targetLesson.completedAt = now;
  }

  learningPath.progress = computePathProgress(learningPath.stages, cleanLessonId);
  await learningPath.save();

  if (status === 'completed' && previousStatus !== 'completed') {
    await ActivityLog.create({
      userId,
      type: 'lesson_completed',
      documentId: learningPath.documentIds[0] || null,
      resourceId: learningPath._id,
      resourceType: 'learning_path',
      documentTitle: targetLesson.title,
      message: `Completed lesson "${targetLesson.title}" in "${learningPath.title}".`,
    }).catch(() => {});
  }

  return {
    learningPath: learningPath.toJSON(),
    alreadyCompleted: false,
  };
}

export async function regenerateOwnedLearningPath(userId, pathId, aiClientOverride = null) {
  const existing = await getOwnedLearningPath(userId, pathId);
  const key = String(existing._id);

  if (activePathJobs.has(key)) {
    throw new AppError(
      'This learning path is already being regenerated.',
      409,
      'PATH_REGENERATION_IN_PROGRESS'
    );
  }

  activePathJobs.add(key);
  try {
    const loadedContext = await validateAndLoadSelectedDocuments(userId, existing.documentIds);
    const regenerated = await generatePathFromDocuments(
      userId,
      loadedContext,
      existing.title,
      aiClientOverride
    );

    existing.documentSnapshots = regenerated.documentSnapshots;
    existing.contextSignature = regenerated.contextSignature;
    existing.description = regenerated.description;
    existing.stages = regenerated.stages;
    existing.progress = regenerated.progress;
    existing.generationMeta = regenerated.generationMeta;
    await existing.save();

    return existing.toJSON();
  } finally {
    activePathJobs.delete(key);
  }
}

export async function deleteOwnedLearningPath(userId, pathId) {
  const learningPath = await getOwnedLearningPath(userId, pathId);
  await Promise.all([
    LearningPath.deleteOne({ _id: learningPath._id, userId }),
    ActivityLog.deleteMany({
      resourceId: learningPath._id,
      resourceType: 'learning_path',
      userId,
    }),
  ]);
  return { deletedId: String(learningPath._id) };
}
