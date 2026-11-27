import Document from '../models/Document.js';
import KnowledgeMap from '../models/KnowledgeMap.js';
import LearningPath from '../models/LearningPath.js';
import ChatSession from '../models/ChatSession.js';
import QuizAttempt from '../models/QuizAttempt.js';
import AnswerPaperSession from '../models/AnswerPaperSession.js';
import ActivityLog from '../models/ActivityLog.js';

export async function getUserDashboardData(user) {
  const [
    completedDocsCount,
    totalDocsCount,
    processingDocsCount,
    learningPaths,
    knowledgeMapsCount,
    chatSessionsCount,
    quizzesCompletedCount,
    answerPapersEvaluatedCount,
    recentLogs,
  ] = await Promise.all([
    Document.countDocuments({ userId: user._id, status: 'completed' }),
    Document.countDocuments({ userId: user._id }),
    Document.countDocuments({
      userId: user._id,
      status: { $in: ['uploaded', 'extracting', 'analyzing'] },
    }),
    LearningPath.find({ userId: user._id }).select('progress').lean(),
    KnowledgeMap.countDocuments({ userId: user._id }),
    ChatSession.countDocuments({ userId: user._id }),
    QuizAttempt.countDocuments({ userId: user._id }),
    AnswerPaperSession.countDocuments({ userId: user._id, status: 'completed' }),
    ActivityLog.find({ userId: user._id }).sort({ createdAt: -1 }).limit(8),
  ]);

  let totalPathLessons = 0;
  let completedLessons = 0;
  let startedOrCompletedLessons = 0;

  for (const path of learningPaths) {
    const p = path.progress || {};
    totalPathLessons += p.totalLessons || 0;
    completedLessons += p.completedLessons || 0;
    startedOrCompletedLessons += (p.completedLessons || 0) + (p.inProgressLessons || 0);
  }

  const learningProgress =
    totalPathLessons > 0 ? Math.round((completedLessons / totalPathLessons) * 100) : 0;

  return {
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    },
    stats: {
      documentsAnalyzed: completedDocsCount,
      totalDocuments: totalDocsCount,
      processingDocuments: processingDocsCount,
      learningSessions: startedOrCompletedLessons,
      quizzesCompleted: quizzesCompletedCount,
      answerPapersEvaluated: answerPapersEvaluatedCount,
      learningProgress,
      knowledgeMapsCount,
      learningPathsCount: learningPaths.length,
      chatSessionsCount,
    },
    recentActivity: recentLogs.map((log) => log.toJSON()),
    featureAvailability: {
      documentAnalysis: true,
      knowledgeMap: true,
      learningPath: true,
      aiChat: true,
      quizPractice: true,
      answerPaperAnalyzer: true,
      keyInsights: false,
      evaluation: false,
      library: true,
      settings: false,
    },
  };
}
