import {
  FiHome,
  FiFileText,
  FiShare2,
  FiMap,
  FiMessageSquare,
  FiCheckSquare,
  FiEdit3,
  FiZap,
  FiBarChart2,
  FiFolder,
  FiSettings,
} from 'react-icons/fi';

/**
 * Locked KNOWORA sidebar navigation in exact required order (Phases 1-6).
 * Do not reorder these items in future phases.
 */
export const SIDEBAR_ITEMS = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
    icon: FiHome,
    phase: 1,
    implemented: true,
    description: 'Overview of your learning workspace, real-time status, and onboarding guide.',
  },
  {
    key: 'documentAnalysis',
    label: 'Document Analysis',
    path: '/document-analysis',
    icon: FiFileText,
    phase: 2,
    implemented: false,
    description:
      'Upload PDFs, lecture notes, and research papers to generate structured AI breakdowns, summaries, and clear explanations.',
    highlights: [
      'Upload PDF, DOCX, and text study materials',
      'Section-by-section AI explanation and simplification',
      'Automated concept extraction for your library',
    ],
  },
  {
    key: 'knowledgeMap',
    label: 'Knowledge Map',
    path: '/knowledge-map',
    icon: FiShare2,
    phase: 3,
    implemented: false,
    description:
      'Explore an interactive concept graph showing how ideas, definitions, and topics across your documents connect together.',
    highlights: [
      'Visual relationship graphs across topics',
      'Prerequisite and dependency discovery',
      'Click any concept node to inspect definitions',
    ],
  },
  {
    key: 'learningPath',
    label: 'Learning Path',
    path: '/learning-path',
    icon: FiMap,
    phase: 3,
    implemented: false,
    description:
      'Follow a progressive, step-by-step study sequence tailored from foundational concepts to advanced mastery.',
    highlights: [
      'Ordered modules generated from your materials',
      'Prerequisite-aware study checkpoints',
      'Session completion tracking',
    ],
  },
  {
    key: 'aiChat',
    label: 'AI Chat',
    path: '/ai-chat',
    icon: FiMessageSquare,
    phase: 4,
    implemented: false,
    description:
      'Ask targeted questions grounded in your uploaded study materials with citation-aware AI tutoring.',
    highlights: [
      'Document-grounded Q&A with source references',
      'Adaptive explanations at beginner or research depth',
      'Clarify formulas, arguments, and edge cases',
    ],
  },
  {
    key: 'quizPractice',
    label: 'Quiz & Practice',
    path: '/quiz-practice',
    icon: FiCheckSquare,
    phase: 4,
    implemented: false,
    description:
      'Test your comprehension with adaptive multiple-choice, conceptual, and short-answer practice sessions.',
    highlights: [
      'Topic-targeted quizzes from your documents',
      'Immediate explanations for every answer',
      'Track accuracy and weak areas over time',
    ],
  },
  {
    key: 'answerPaperAnalyzer',
    label: 'Answer Paper Analyzer',
    path: '/answer-paper-analyzer',
    icon: FiEdit3,
    phase: 5,
    implemented: false,
    description:
      'Submit written responses or exam answers for rubric-aligned feedback, missing-point detection, and improvement tips.',
    highlights: [
      'Structured evaluation against key concepts',
      'Highlight strengths and conceptual gaps',
      'Actionable suggestions to refine answers',
    ],
  },
  {
    key: 'keyInsights',
    label: 'Key Insights',
    path: '/key-insights',
    icon: FiZap,
    phase: 2,
    implemented: false,
    description:
      'Review distilled takeaways, core theorems, definitions, and high-yield revision notes extracted from your sources.',
    highlights: [
      'High-signal takeaways and revision cards',
      'Cross-document synthesis of recurring themes',
      'Quick review before exams or presentations',
    ],
  },
  {
    key: 'evaluation',
    label: 'Evaluation',
    path: '/evaluation',
    icon: FiBarChart2,
    phase: 5,
    implemented: false,
    description:
      'Measure true understanding across subjects with mastery scores, retention trends, and readiness diagnostics.',
    highlights: [
      'Concept mastery breakdown across topics',
      'Quiz and answer-paper performance analytics',
      'Targeted recommendations for revision',
    ],
  },
  {
    key: 'library',
    label: 'My Library',
    path: '/library',
    icon: FiFolder,
    phase: 2,
    implemented: false,
    description:
      'Organize all your uploaded documents, extracted notes, and study collections in one searchable workspace.',
    highlights: [
      'Organize documents by course or research project',
      'Search across saved analyses and summaries',
      'Manage study collections cleanly',
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    path: '/settings',
    icon: FiSettings,
    phase: 6,
    implemented: false,
    description:
      'Configure your account preferences, study goals, notification controls, and workspace defaults.',
    highlights: [
      'Manage profile and learning preferences',
      'Customize study goals and difficulty defaults',
      'Security and session controls',
    ],
  },
];

export const FUTURE_SIDEBAR_ITEMS = SIDEBAR_ITEMS.filter((item) => !item.implemented);
