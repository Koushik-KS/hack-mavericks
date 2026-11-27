import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FiArrowRight,
  FiCheckSquare,
  FiClock,
  FiEdit3,
  FiFileText,
  FiFolder,
  FiMap,
  FiMessageSquare,
  FiSearch,
  FiShare2,
} from 'react-icons/fi';
import { listDocumentsRequest } from '../services/documentService.js';
import { listKnowledgeMapsRequest } from '../services/knowledgeMapService.js';
import { listLearningPathsRequest } from '../services/learningPathService.js';
import { listChatSessionsRequest } from '../services/chatService.js';
import { listQuizzesRequest } from '../services/quizService.js';
import { listAnswerPapersRequest } from '../services/answerPaperService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import {
  StatusBadge,
  formatDateTime,
  formatFileSize,
} from '../components/documents/StatusBadge.jsx';

export function Library() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('documents');
  const [documents, setDocuments] = useState([]);
  const [maps, setMaps] = useState([]);
  const [paths, setPaths] = useState([]);
  const [chats, setChats] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [answerPapers, setAnswerPapers] = useState([]);

  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLibraryData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [docsRes, mapsRes, pathsRes, chatsRes, quizzesRes, papersRes] = await Promise.all([
        listDocumentsRequest({ q: search, sort: 'newest' }),
        listKnowledgeMapsRequest(),
        listLearningPathsRequest(),
        listChatSessionsRequest(),
        listQuizzesRequest(),
        listAnswerPapersRequest(),
      ]);
      setDocuments(docsRes?.data?.documents || []);
      setMaps(mapsRes?.data?.knowledgeMaps || []);
      setPaths(pathsRes?.data?.learningPaths || []);
      setChats(chatsRes?.data?.sessions || []);
      setQuizzes(quizzesRes?.data?.quizzes || []);
      setAnswerPapers(papersRes?.data?.sessions || []);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load library items.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLibraryData();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchLibraryData]);

  const query = search.trim().toLowerCase();
  const filteredMaps = query
    ? maps.filter((m) => (m.title || '').toLowerCase().includes(query))
    : maps;
  const filteredPaths = query
    ? paths.filter((p) => (p.title || '').toLowerCase().includes(query))
    : paths;
  const filteredChats = query
    ? chats.filter((c) => (c.title || '').toLowerCase().includes(query))
    : chats;
  const filteredQuizzes = query
    ? quizzes.filter((q) => (q.title || '').toLowerCase().includes(query))
    : quizzes;
  const filteredPapers = query
    ? answerPapers.filter((p) => (p.title || '').toLowerCase().includes(query))
    : answerPapers;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
            <FiClock className="h-3 w-3" aria-hidden="true" />
            <span>Phase 2–4 Saved Assets • Full Collections in Phase 6</span>
          </div>
          <h2 className="mt-2 text-xl font-semibold text-white">My Library</h2>
          <p className="mt-1 text-sm text-slate-400">
            Access your saved PDFs, Knowledge Maps, Learning Paths, AI Chats, Quizzes, and Answer
            Paper Reports.
          </p>
        </div>

        <Link
          to="/document-analysis"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white transition hover:bg-violet-500"
        >
          <span>Go to Document Analysis</span>
          <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'documents', label: `Documents (${documents.length})` },
            { id: 'maps', label: `Knowledge Maps (${filteredMaps.length})` },
            { id: 'paths', label: `Learning Paths (${filteredPaths.length})` },
            { id: 'chats', label: `AI Chats (${filteredChats.length})` },
            { id: 'quizzes', label: `Quizzes (${filteredQuizzes.length})` },
            { id: 'papers', label: `Answer Papers (${filteredPapers.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                activeTab === tab.id
                  ? 'border-violet-500/50 bg-violet-600/20 text-violet-200'
                  : 'border-slate-800 bg-[#0d1224] text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <FiSearch
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved items..."
            className="w-full rounded-xl border border-slate-800 bg-[#0d1224] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-violet-500/60 focus:outline-none"
          />
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {isLoading ? (
        <LoadingSpinner label="Loading your library..." />
      ) : activeTab === 'documents' ? (
        documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] text-slate-400">
              <FiFolder className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-medium text-white">No saved documents yet</p>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Upload your first study PDF in Document Analysis to see it listed here.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 text-violet-300">
                      <FiFileText className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <StatusBadge status={doc.status} />
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">
                    {doc.title}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{doc.originalFilename}</p>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {formatFileSize(doc.fileSize)} •{' '}
                    {doc.pageCount > 0 ? `${doc.pageCount} pages` : 'Pending pages'} •{' '}
                    {formatDateTime(doc.uploadedAt || doc.createdAt)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(`/document-analysis?doc=${doc.id}`)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/40 hover:text-white"
                >
                  <span>Open in Document Analysis</span>
                  <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'maps' ? (
        filteredMaps.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
            No saved Knowledge Maps found.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredMaps.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
              >
                <div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 text-violet-300">
                    <FiShare2 className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{m.title}</h3>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {m.generationMeta?.nodeCount || 0} concepts • {m.generationMeta?.edgeCount || 0}{' '}
                    links
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/knowledge-map?id=${m.id}`)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40"
                >
                  <span>Open Knowledge Map</span>
                  <FiArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'paths' ? (
        filteredPaths.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
            No saved Learning Paths found.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPaths.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
              >
                <div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-300">
                    <FiMap className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{p.title}</h3>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {p.progress?.completedLessons || 0}/{p.progress?.totalLessons || 0} lessons (
                    {p.progress?.percentage || 0}%)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/learning-path?id=${p.id}`)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40"
                >
                  <span>Open Learning Path</span>
                  <FiArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'chats' ? (
        filteredChats.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
            No saved AI Chat sessions found.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredChats.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
              >
                <div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-500/20 bg-teal-500/10 text-teal-300">
                    <FiMessageSquare className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{c.title}</h3>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {c.documentSnapshots?.length || 0} doc(s) • {c.messageCount || 0} message(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/ai-chat?session=${c.id}`)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40"
                >
                  <span>Resume Chat</span>
                  <FiArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'quizzes' ? (
        filteredQuizzes.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
            No saved quizzes found.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredQuizzes.map((q) => (
              <div
                key={q.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
              >
                <div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-500/20 bg-teal-500/10 text-teal-300">
                    <FiCheckSquare className="h-4 w-4" />
                  </div>
                  <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{q.title}</h3>
                  <p className="mt-1 text-[11px] capitalize text-slate-400">
                    {q.difficulty} • {q.generationMeta?.questionCount || 0} questions •{' '}
                    {q.attemptCount || 0} attempt(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/quiz-practice?quiz=${q.id}`)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40"
                >
                  <span>Open Quiz</span>
                  <FiArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : filteredPapers.length === 0 ? (
        <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
          No saved Answer Paper evaluation reports found.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredPapers.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 text-violet-300">
                    <FiEdit3 className="h-4 w-4" />
                  </div>
                  <StatusBadge status={p.status} />
                </div>
                <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{p.title}</h3>
                <p className="mt-1 text-[11px] text-slate-400">
                  {p.status === 'completed'
                    ? `${p.evaluation?.totalMarksAwarded ?? 0}/${
                        p.evaluation?.totalMaxMarks ?? 0
                      } marks (${p.evaluation?.percentage ?? 0}%)`
                    : `${p.answerSheets?.length || 0} sheet(s) uploaded`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/answer-paper-analyzer?session=${p.id}`)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40"
              >
                <span>Open Evaluation Report</span>
                <FiArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
