export async function getUserDashboardData(user) {
  // Phase 1 returns truthful zero-state metrics and empty activity.
  // Phases 2-6 will populate these values from real user documents, paths, and evaluations.
  return {
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    },
    stats: {
      documentsAnalyzed: 0,
      learningSessions: 0,
      quizzesCompleted: 0,
      learningProgress: 0,
    },
    recentActivity: [],
    featureAvailability: {
      documentAnalysis: false,
      knowledgeMap: false,
      learningPath: false,
      aiChat: false,
      quizPractice: false,
      answerPaperAnalyzer: false,
      keyInsights: false,
      evaluation: false,
      library: false,
      settings: false,
    },
  };
}
