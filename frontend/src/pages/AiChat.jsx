import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FiAlertTriangle,
  FiBookOpen,
  FiCheck,
  FiEdit2,
  FiExternalLink,
  FiFileText,
  FiInfo,
  FiLoader,
  FiMenu,
  FiMessageSquare,
  FiPlus,
  FiRefreshCw,
  FiSend,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import {
  createChatSessionRequest,
  deleteChatSessionRequest,
  getChatSessionRequest,
  listChatSessionsRequest,
  sendChatMessageRequest,
  updateChatSessionRequest,
} from '../services/chatService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentContextSelector } from '../components/common/DocumentContextSelector.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const STARTER_PROMPTS = [
  'Explain the main ideas in simple words.',
  'Give me a step-by-step explanation with an example.',
  'What are the key differences between the core concepts?',
  'Ask me 2 questions to check my understanding.',
];

const MAX_MESSAGE_CHARS = 4000;

export function AiChat() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('session') || '';
  const initialDocParam = searchParams.get('doc') || '';
  const messagesEndRef = useRef(null);

  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [isCreatingNew, setIsCreatingNew] = useState(Boolean(initialDocParam && !initialSessionId));

  const [newDocIds, setNewDocIds] = useState(() => (initialDocParam ? [initialDocParam] : []));
  const [editingContext, setEditingContext] = useState(false);
  const [updatedDocIds, setUpdatedDocIds] = useState([]);

  const [renamingId, setRenamingId] = useState('');
  const [renameText, setRenameText] = useState('');

  const [messageInput, setMessageInput] = useState('');
  const [failedMessageRetry, setFailedMessageRetry] = useState('');

  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isUpdatingContext, setIsUpdatingContext] = useState(false);

  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  const openSession = useCallback(
    async (sessionId) => {
      if (!sessionId) return;
      setIsLoadingSession(true);
      setError('');
      setFailedMessageRetry('');
      setEditingContext(false);
      setIsCreatingNew(false);
      setMobileSessionsOpen(false);
      try {
        const res = await getChatSessionRequest(sessionId);
        const sess = res?.data?.session || null;
        setActiveSession(sess);
        setSearchParams({ session: sessionId }, { replace: true });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load chat session.');
        setError(parsed.message);
      } finally {
        setIsLoadingSession(false);
      }
    },
    [setSearchParams]
  );

  const fetchSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const res = await listChatSessionsRequest();
      const list = res?.data?.sessions || [];
      setSessions(list);
      return list;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load chat sessions.');
      setError(parsed.message);
      return [];
    } finally {
      setIsLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const list = await fetchSessions();
      const targetId =
        initialSessionId && list.some((s) => s.id === initialSessionId)
          ? initialSessionId
          : !initialDocParam
            ? list[0]?.id
            : '';
      if (targetId) {
        await openSession(targetId);
      } else {
        setIsCreatingNew(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages?.length, isSending]);

  const handleCreateSession = async () => {
    if (newDocIds.length === 0 || isCreatingSession) return;
    setIsCreatingSession(true);
    setError('');
    try {
      const res = await createChatSessionRequest({ documentIds: newDocIds });
      const created = res?.data?.session;
      if (created) {
        setActiveSession(created);
        setIsCreatingNew(false);
        setNewDocIds([]);
        setSearchParams({ session: created.id }, { replace: true });
        await fetchSessions();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to start chat session.');
      setError(parsed.message);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const handleSendMessage = async (textOverride = null) => {
    const content = (textOverride !== null ? textOverride : messageInput).trim();
    if (!content || !activeSession || isSending) return;
    if (content.length > MAX_MESSAGE_CHARS) {
      setError(`Message cannot exceed ${MAX_MESSAGE_CHARS} characters.`);
      return;
    }

    setIsSending(true);
    setError('');
    setFailedMessageRetry('');

    try {
      const res = await sendChatMessageRequest(activeSession.id, { content });
      const updatedSession = res?.data?.session;
      if (updatedSession) {
        setActiveSession(updatedSession);
        if (textOverride === null) {
          setMessageInput('');
        }
        await fetchSessions();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to generate AI tutor response.');
      setError(parsed.message);
      setFailedMessageRetry(content);
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveRename = async (sessionId) => {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    try {
      const res = await updateChatSessionRequest(sessionId, { title: trimmed });
      const updated = res?.data?.session;
      setRenamingId('');
      if (updated && activeSession?.id === sessionId) {
        setActiveSession(updated);
      }
      await fetchSessions();
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to rename session.');
      setError(parsed.message);
    }
  };

  const handleSaveContextUpdate = async () => {
    if (!activeSession || updatedDocIds.length === 0 || isUpdatingContext) return;
    setIsUpdatingContext(true);
    setError('');
    try {
      const res = await updateChatSessionRequest(activeSession.id, {
        documentIds: updatedDocIds,
      });
      if (res?.data?.session) {
        setActiveSession(res.data.session);
      }
      setEditingContext(false);
      await fetchSessions();
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to update session document context.');
      setError(parsed.message);
    } finally {
      setIsUpdatingContext(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');
    try {
      await deleteChatSessionRequest(deleteTarget.id);
      const remaining = await fetchSessions();
      if (activeSession?.id === deleteTarget.id) {
        setActiveSession(null);
        setSearchParams({}, { replace: true });
        if (remaining[0]?.id) {
          await openSession(remaining[0].id);
        } else {
          setIsCreatingNew(true);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete chat session.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-5 lg:grid-cols-12 items-start">
        {/* Mobile Sessions Overlay */}
        {mobileSessionsOpen && (
          <div
            className="fixed inset-0 z-40 bg-[#171411]/40 lg:hidden"
            onClick={() => setMobileSessionsOpen(false)}
          />
        )}

        {/* Sessions Sidebar */}
        <aside
          className={`${
            mobileSessionsOpen
              ? 'fixed inset-y-0 left-0 z-50 w-72 bg-[#F1E2C7] p-4 shadow-2xl'
              : 'hidden'
          } lg:static lg:col-span-4 lg:block rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#171411]">Chat Sessions</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsCreatingNew(true);
                  setActiveSession(null);
                  setEditingContext(false);
                  setError('');
                  setMobileSessionsOpen(false);
                  setSearchParams({}, { replace: true });
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
              >
                <FiPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(false)}
                className="rounded-lg p-1 text-[#625644] lg:hidden"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>
          </div>

          {isLoadingSessions ? (
            <LoadingSpinner label="Loading sessions..." />
          ) : sessions.length === 0 ? (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
              No chat sessions yet. Select documents on the right to start a grounded study chat.
            </div>
          ) : (
            <div className="max-h-[580px] overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
              {sessions.map((sess) => {
                const isActive = !isCreatingNew && activeSession?.id === sess.id;
                const isRenaming = renamingId === sess.id;

                return (
                  <div
                    key={sess.id}
                    className={`p-3 transition ${
                      isActive ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                    }`}
                  >
                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          maxLength={160}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(sess.id);
                            if (e.key === 'Escape') setRenamingId('');
                          }}
                          className="w-full rounded-lg border border-violet-500/50 bg-[#F8EBD5] px-2 py-1 text-xs text-[#171411] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRename(sess.id)}
                          aria-label="Save title"
                          className="rounded-lg bg-teal-600 p-1.5 text-white"
                        >
                          <FiCheck className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId('')}
                          aria-label="Cancel rename"
                          className="rounded-lg bg-[#E5D3B3] p-1.5 text-[#2D261E]"
                        >
                          <FiX className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openSession(sess.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-[#171411]">{sess.title}</p>
                          <p className="mt-0.5 text-[11px] text-[#625644]">
                            {sess.documentSnapshots?.length || 0} doc(s) • {sess.messageCount || 0}{' '}
                            msgs
                          </p>
                          <p className="mt-0.5 text-[10px] text-[#625644]">
                            {formatDateTime(sess.lastMessageAt)}
                          </p>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(sess.id);
                              setRenameText(sess.title);
                            }}
                            aria-label={`Rename ${sess.title}`}
                            className="rounded-lg p-1 text-[#625644] hover:bg-[#E7D4B5] hover:text-[#171411]"
                          >
                            <FiEdit2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(sess)}
                            aria-label={`Delete ${sess.title}`}
                            className="rounded-lg p-1 text-[#625644] hover:bg-rose-500/10 hover:text-rose-800"
                          >
                            <FiTrash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Chat Panel */}
        <section className="lg:col-span-8 flex flex-col rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] overflow-hidden min-h-[620px]">
          {/* Mobile Bar */}
          <div className="flex items-center justify-between border-b border-[#D4BE9D] px-4 py-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSessionsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-1.5 text-xs text-[#171411]"
            >
              <FiMenu className="h-3.5 w-3.5" />
              <span>Sessions ({sessions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCreatingNew(true);
                setActiveSession(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white"
            >
              <FiPlus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          {error && (
            <div className="p-4 pb-0">
              <AlertBanner
                variant="error"
                message={error}
                action={
                  failedMessageRetry ? (
                    <button
                      type="button"
                      onClick={() => handleSendMessage(failedMessageRetry)}
                      disabled={isSending}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-900 hover:bg-rose-500/25"
                    >
                      <FiRefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                  ) : null
                }
              />
            </div>
          )}

          {isLoadingSession ? (
            <div className="flex-1 flex items-center justify-center">
              <LoadingSpinner label="Loading conversation..." />
            </div>
          ) : isCreatingNew || !activeSession ? (
            /* New Session Setup */
            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
                  <FiMessageSquare className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#171411]">Start a Document-Grounded Chat</h3>
                  <p className="mt-0.5 text-xs text-[#625644]">
                    Choose the exact analyzed PDF(s) you want the AI tutor to reason over and cite.
                  </p>
                </div>
              </div>

              <DocumentContextSelector
                selectedIds={newDocIds}
                onChange={setNewDocIds}
                disabled={isCreatingSession}
                title="Select Documents for This Conversation"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCreateSession}
                  disabled={newDocIds.length === 0 || isCreatingSession}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCreatingSession ? (
                    <>
                      <FiLoader className="h-4 w-4 animate-spin" />
                      <span>Creating Session...</span>
                    </>
                  ) : (
                    <>
                      <FiMessageSquare className="h-4 w-4" />
                      <span>Start Chat Session</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* Active Chat Conversation */
            <>
              {/* Active Context Bar */}
              <div className="border-b border-[#D4BE9D] bg-[#FAEFDD] px-4 py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[#171411]">
                      {activeSession.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#625644]">Context:</span>
                      {(activeSession.documentSnapshots || []).map((snap) => (
                        <Link
                          key={snap.documentId}
                          to={`/document-analysis?doc=${snap.documentId}`}
                          className="inline-flex items-center gap-1 rounded-md border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-800 hover:bg-violet-500/20"
                        >
                          <FiFileText className="h-3 w-3" />
                          <span className="max-w-[160px] truncate">{snap.title}</span>
                        </Link>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingContext((prev) => !prev);
                      setUpdatedDocIds(
                        (activeSession.documentSnapshots || []).map((s) => String(s.documentId))
                      );
                    }}
                    className="rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-2.5 py-1.5 text-[11px] font-medium text-[#171411] hover:border-violet-500/40"
                  >
                    {editingContext ? 'Cancel Context Edit' : 'Change Context'}
                  </button>
                </div>

                {editingContext && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 space-y-3">
                    <div className="flex items-start gap-2 text-xs text-amber-900">
                      <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <span>
                        Changing the document context applies to all future responses in this
                        session. To keep existing context unchanged, click New Chat instead.
                      </span>
                    </div>
                    <DocumentContextSelector
                      selectedIds={updatedDocIds}
                      onChange={setUpdatedDocIds}
                      disabled={isUpdatingContext}
                      title="Update Session Documents"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleSaveContextUpdate}
                        disabled={updatedDocIds.length === 0 || isUpdatingContext}
                        className="rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
                      >
                        {isUpdatingContext ? 'Updating...' : 'Apply Context Change'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Messages Thread */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 max-h-[500px]">
                {(!activeSession.messages || activeSession.messages.length === 0) && (
                  <div className="py-8 text-center space-y-4">
                    <p className="text-sm font-medium text-[#171411]">
                      Ask anything about your selected study material
                    </p>
                    <p className="mx-auto max-w-md text-xs text-[#625644]">
                      KNOWORA grounds answers in your selected PDFs, cites exact pages when
                      supported, and tells you clearly when evidence is missing.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => handleSendMessage(prompt)}
                          disabled={isSending}
                          className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#2D261E] transition hover:border-violet-500/40 hover:text-[#171411]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(activeSession.messages || []).map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.messageId}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          isUser
                            ? 'bg-violet-600/25 border border-violet-500/35 text-[#171411]'
                            : 'bg-[#FAEFDD] border border-[#D4BE9D] text-[#171411]'
                        }`}
                      >
                        {!isUser && (msg.insufficientSourceContext || msg.includesExternalKnowledge) && (
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {msg.insufficientSourceContext && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                                <FiAlertTriangle className="h-3 w-3" />
                                Limited evidence in selected documents
                              </span>
                            )}
                            {msg.includesExternalKnowledge && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-800">
                                <FiInfo className="h-3 w-3" />
                                Includes general knowledge
                              </span>
                            )}
                          </div>
                        )}

                        <p className="whitespace-pre-line text-xs sm:text-sm">{msg.content}</p>

                        {!isUser && msg.citations?.length > 0 && (
                          <div className="mt-3 border-t border-[#D4BE9D] pt-2.5 space-y-1.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#625644]">
                              Source Citations
                            </p>
                            {msg.citations.map((cit, idx) => (
                              <div
                                key={`${cit.documentId}-${idx}`}
                                className="rounded-lg border border-[#D4BE9D] bg-[#F8EBD5] p-2 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 font-medium text-teal-800">
                                    <FiBookOpen className="h-3 w-3" />
                                    {cit.documentTitle}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    {(cit.pageNumbers || []).map((p) => (
                                      <Link
                                        key={p}
                                        to={`/document-analysis?doc=${cit.documentId}`}
                                        className="inline-flex items-center gap-0.5 rounded border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-800 hover:bg-blue-500/20"
                                      >
                                        p.{p}
                                        <FiExternalLink className="h-2.5 w-2.5" />
                                      </Link>
                                    ))}
                                  </div>
                                </div>
                                {cit.excerpt && (
                                  <p className="mt-1 italic text-[#625644]">“{cit.excerpt}”</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-[#D4BE9D] bg-[#FAEFDD] px-4 py-3 text-xs text-[#2D261E]">
                      <FiLoader className="h-4 w-4 animate-spin text-violet-700" />
                      <span>Searching selected documents and composing grounded response...</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer */}
              <div className="border-t border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    disabled={isSending}
                    maxLength={MAX_MESSAGE_CHARS}
                    placeholder="Ask a question about your selected PDFs... (Enter to send, Shift+Enter for newline)"
                    className="flex-1 resize-none rounded-xl border border-[#D4BE9D] bg-[#F8EBD5] px-3.5 py-2.5 text-sm text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => handleSendMessage()}
                    disabled={!messageInput.trim() || isSending}
                    aria-label="Send message"
                    className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSending ? (
                      <FiLoader className="h-4 w-4 animate-spin" />
                    ) : (
                      <FiSend className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#625644]">
                  <span>Enter to send • Shift+Enter for new line</span>
                  <span>
                    {messageInput.length}/{MAX_MESSAGE_CHARS}
                  </span>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete chat session?"
        message={`This will permanently delete "${deleteTarget?.title || 'this chat session'}" and all its messages.`}
        confirmLabel="Delete Session"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
