import Document from '../models/Document.js';
import ActivityLog from '../models/ActivityLog.js';

export async function getUserDashboardData(user) {
  const [completedCount, totalCount, processingCount, recentLogs] = await Promise.all([
    Document.countDocuments({ userId: user._id, status: 'completed' }),
    Document.countDocuments({ userId: user._id }),
    Document.countDocuments({
      userId: user._id,
      status: { $in: ['uploaded', 'extracting', 'analyzing'] },
    }),
    ActivityLog.find({ userId: user._id }).sort({ createdAt: -1 }).limit(8),
  ]);

  return {
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    },
    stats: {
      documentsAnalyzed: completedCount,
      totalDocuments: totalCount,
      processingDocuments: processingCount,
      learningSessions: 0,
      quizzesCompleted: 0,
      learningProgress: 0,
    },
    recentActivity: recentLogs.map((log) => log.toJSON()),
    featureAvailability: {
      documentAnalysis: true,
      knowledgeMap: false,
      learningPath: false,
      aiChat: false,
      quizPractice: false,
      answerPaperAnalyzer: false,
      keyInsights: false,
      evaluation: false,
      library: true,
      settings: false,
    },
  };
}
