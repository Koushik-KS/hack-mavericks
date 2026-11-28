import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FiAlertTriangle,
  FiBookmark,
  FiCheck,
  FiCheckCircle,
  FiCompass,
  FiCpu,
  FiExternalLink,
  FiFileText,
  FiGitBranch,
  FiLoader,
  FiMessageSquare,
  FiMic,
  FiMicOff,
  FiPaperclip,
  FiPause,
  FiPlay,
  FiPlus,
  FiRefreshCw,
  FiRotateCcw,
  FiSend,
  FiSquare,
  FiTool,
  FiVideo,
  FiVolume2,
  FiX,
  FiYoutube,
} from 'react-icons/fi';
import { StudioVisualDiagram } from './StudioVisualDiagram.jsx';
import {
  attachSessionSource,
  buildSessionSourceDescriptor,
} from './studioFollowupAttachment.js';
import {
  buildModeSpeechText,
  getSpeechRecognitionConstructor,
  isSpeechSynthesisSupported,
  splitSpeechChunks,
  startVoiceRecognitionSession,
  stopVoiceRecognitionSession,
} from './studioVoiceUtils.js';
import { AlertBanner } from '../common/AlertBanner.jsx';
import { LoadingSpinner } from '../common/LoadingSpinner.jsx';
import { formatDateTime } from '../documents/StatusBadge.jsx';

export function StudioModeRenderer({
  session,
  activeMode,
  isGeneratingMode,
  modeError,
  onGenerateOrRetryMode,
  onSendFollowup,
  onResetFollowup,
  isSendingChat,
  chatError,
  autoSpeakSignal = null,
  onAutoSpeakConsumed = null,
}) {
  const [questionInput, setQuestionInput] = useState('');

  // Text-to-Speech (TTS) state
  const [speechStatus, setSpeechStatus] = useState('idle'); // 'idle' | 'speaking' | 'paused'
  const [speakingTargetId, setSpeakingTargetId] = useState(''); // activeMode or messageId
  const [ttsError, setTtsError] = useState('');
  const speechTokenRef = useRef(0);

  // Speech-to-Text (STT) state for AI Follow-up chat
  const [isListening, setIsListening] = useState(false);
  const [sttError, setSttError] = useState('');
  const recognitionRef = useRef(null);
  const isListeningRef = useRef(false);

  // Follow-up source attachment state (strictly scoped to the current session)
  const currentSourceOption = useMemo(() => buildSessionSourceDescriptor(session), [session]);
  const [attachedSource, setAttachedSource] = useState(() =>
    buildSessionSourceDescriptor(session)
  );
  const [isAttachmentMenuOpen, setIsAttachmentMenuOpen] = useState(false);
  const attachmentPickerRef = useRef(null);

  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);
  const sttSupported = useMemo(() => Boolean(getSpeechRecognitionConstructor()), []);

  const stopSpeech = useCallback(() => {
    speechTokenRef.current += 1;
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }
    setSpeechStatus('idle');
    setSpeakingTargetId('');
  }, []);

  const stopListening = useCallback(() => {
    isListeningRef.current = false;
    setIsListening(false);
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    stopVoiceRecognitionSession(rec);
  }, []);

  // Clean up speech synthesis and microphone capture on session/mode switch or unmount
  useEffect(() => {
    stopSpeech();
    stopListening();
    setTtsError('');
    setSttError('');
  }, [session?.id, activeMode, stopSpeech, stopListening]);

  // Reset attachment strictly to the newly active session's analyzed material
  useEffect(() => {
    setAttachedSource(currentSourceOption);
    setIsAttachmentMenuOpen(false);
  }, [session?.id, currentSourceOption]);

  // Close attachment menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!isAttachmentMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (attachmentPickerRef.current && !attachmentPickerRef.current.contains(event.target)) {
        setIsAttachmentMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsAttachmentMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAttachmentMenuOpen]);

  useEffect(() => {
    return () => {
      stopSpeech();
      stopListening();
    };
  }, [stopSpeech, stopListening]);

  const startSpeakingText = useCallback(
    (text, targetId) => {
      setTtsError('');
      if (!isSpeechSynthesisSupported()) {
        setTtsError('Voice playback is not supported in this browser.');
        return;
      }

      const chunks = splitSpeechChunks(text);
      if (chunks.length === 0) {
        setTtsError('There is no readable text in this response to play aloud.');
        return;
      }

      const token = ++speechTokenRef.current;
      window.speechSynthesis.cancel();

      setSpeakingTargetId(targetId);
      setSpeechStatus('speaking');

      const speakChunkAt = (index) => {
        if (speechTokenRef.current !== token) return;
        if (index >= chunks.length) {
          setSpeechStatus('idle');
          setSpeakingTargetId('');
          return;
        }

        const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
        utterance.rate = 1;
        utterance.pitch = 1;

        utterance.onend = () => {
          if (speechTokenRef.current !== token) return;
          speakChunkAt(index + 1);
        };

        utterance.onerror = (event) => {
          if (speechTokenRef.current !== token) return;
          const errType = event?.error || '';
          if (errType === 'canceled' || errType === 'interrupted') {
            return;
          }
          setSpeechStatus('idle');
          setSpeakingTargetId('');
          setTtsError('Unable to play audio in this browser session.');
        };

        window.speechSynthesis.speak(utterance);
      };

      speakChunkAt(0);
    },
    []
  );

  const handleTogglePauseResume = useCallback(() => {
    if (!isSpeechSynthesisSupported()) return;
    if (speechStatus === 'speaking') {
      window.speechSynthesis.pause();
      setSpeechStatus('paused');
    } else if (speechStatus === 'paused') {
      window.speechSynthesis.resume();
      setSpeechStatus('speaking');
    }
  }, [speechStatus]);

  const handleToggleVoiceInput = useCallback(() => {
    setSttError('');
    if (isListeningRef.current) {
      stopListening();
      return;
    }

    try {
      const recognition = startVoiceRecognitionSession({
        existingText: questionInput,
        maxLength: 4000,
        onTranscript: (nextValue) => setQuestionInput(nextValue),
        onError: (msg) => {
          setSttError(msg);
          stopListening();
        },
        onEnd: (endedRec) => {
          if (recognitionRef.current === endedRec) {
            recognitionRef.current = null;
          }
          isListeningRef.current = false;
          setIsListening(false);
        },
      });
      recognitionRef.current = recognition;
      isListeningRef.current = true;
      setIsListening(true);
    } catch (err) {
      stopListening();
      setSttError(err?.message || 'Could not start voice transcription in this browser.');
    }
  }, [questionInput, stopListening]);

  const output = session?.modeOutputs?.[activeMode];
  const activeModeSpeechText = useMemo(
    () => buildModeSpeechText(activeMode, output),
    [activeMode, output]
  );

  // Automatically read generated learning output aloud when triggered by a Voice input session
  useEffect(() => {
    if (!autoSpeakSignal || session?.id !== autoSpeakSignal.sessionId) return;
    if (modeError) {
      onAutoSpeakConsumed?.();
      return;
    }
    if (
      activeMode === autoSpeakSignal.mode &&
      !isGeneratingMode &&
      activeModeSpeechText
    ) {
      onAutoSpeakConsumed?.();
      startSpeakingText(activeModeSpeechText, activeMode);
    }
  }, [
    autoSpeakSignal,
    session?.id,
    activeMode,
    isGeneratingMode,
    modeError,
    activeModeSpeechText,
    onAutoSpeakConsumed,
    startSpeakingText,
  ]);

  if (!session) return null;

  const handleChatSubmit = async (e) => {
    e.preventDefault();
    if (isListeningRef.current) {
      stopListening();
    }
    const trimmed = questionInput.trim();
    if (!trimmed || isSendingChat) return;
    setIsAttachmentMenuOpen(false);
    const sent = await onSendFollowup(trimmed, {
      includeSourceContext: Boolean(attachedSource),
      attachedSessionId: attachedSource?.sessionId || null,
      attachedDocumentId: attachedSource?.documentId || null,
    });
    if (sent) {
      setQuestionInput('');
    }
  };

  const handleAttachCurrentSource = () => {
    const result = attachSessionSource(attachedSource, session);
    if (result.attachment) {
      setAttachedSource(result.attachment);
    }
    setIsAttachmentMenuOpen(false);
  };

  const handleRemoveAttachedSource = () => {
    setAttachedSource(null);
    setIsAttachmentMenuOpen(false);
  };

  if (activeMode === 'followup_chat') {
    const messages = session.messages || [];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
          <div className="flex items-center gap-2">
            <FiMessageSquare className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-[#171411]">
              Source-Grounded Follow-up Tutor
            </h4>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                onResetFollowup();
              }}
              disabled={isSendingChat}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-2.5 py-1 text-[11px] font-medium text-[#171411] hover:border-violet-500/40 disabled:opacity-50"
            >
              <FiRotateCcw className="h-3 w-3" />
              <span>Reset Conversation</span>
            </button>
          )}
        </div>

        <p className="text-xs text-[#625644]">
          Ask follow-up questions strictly grounded in{' '}
          <strong className="text-[#171411]">{session.title}</strong>. Context stays isolated to
          this session.
        </p>

        {chatError && <AlertBanner variant="error" message={chatError} />}

        <div className="max-h-96 overflow-y-auto space-y-3 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4">
          {messages.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#625644]">
              Ask your first question about this learning material below.
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.messageId}
                className={`rounded-xl border p-3.5 text-xs ${
                  msg.role === 'user'
                    ? 'ml-6 border-violet-500/35 bg-violet-600/15 text-[#171411]'
                    : 'mr-6 border-[#D4BE9D] bg-[#F8EBD5] text-[#171411]'
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-[#625644]">
                  <span className="font-semibold uppercase tracking-wider">
                    {msg.role === 'user' ? 'You' : 'KNOWORA Tutor'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span>
                      {msg.modelUsed ? `${msg.modelUsed} • ` : ''}
                      {formatDateTime(msg.createdAt)}
                    </span>
                    {msg.role === 'assistant' && ttsSupported && (
                      <div className="inline-flex items-center gap-1">
                        {speakingTargetId === msg.messageId && speechStatus !== 'idle' ? (
                          <>
                            <button
                              type="button"
                              onClick={handleTogglePauseResume}
                              aria-label={speechStatus === 'paused' ? 'Resume reading response' : 'Pause reading response'}
                              className="inline-flex items-center gap-1 rounded border border-teal-500/40 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-500/25"
                            >
                              {speechStatus === 'paused' ? (
                                <FiPlay className="h-2.5 w-2.5" />
                              ) : (
                                <FiPause className="h-2.5 w-2.5" />
                              )}
                              <span>{speechStatus === 'paused' ? 'Resume' : 'Pause'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={stopSpeech}
                              aria-label="Stop reading response"
                              className="inline-flex items-center rounded border border-[#C8AF8A] bg-[#FAEFDD] p-1 text-[#2D261E] hover:border-rose-500/40 hover:text-rose-900"
                            >
                              <FiSquare className="h-2.5 w-2.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startSpeakingText(msg.content, msg.messageId)}
                            aria-label="Listen to tutor response"
                            title="Listen"
                            className="inline-flex items-center gap-1 rounded border border-[#C8AF8A] bg-[#FAEFDD] px-1.5 py-0.5 text-[10px] font-medium text-[#2D261E] hover:border-violet-500/50 hover:text-[#171411]"
                          >
                            <FiVolume2 className="h-2.5 w-2.5 text-teal-700" />
                            <span>Listen</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-line leading-relaxed">{msg.content}</p>
                {msg.groundingNote && (
                  <p className="mt-2 border-t border-[#D4BE9D] pt-1.5 text-[11px] text-teal-800">
                    {msg.groundingNote}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {(ttsError || sttError) && <AlertBanner variant="error" message={sttError || ttsError} />}

        {attachedSource && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex max-w-full items-center gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3 py-1.5 text-xs text-[#171411]">
              <FiPaperclip className="h-3.5 w-3.5 shrink-0 text-violet-700" aria-hidden="true" />
              <span className="shrink-0 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">
                {attachedSource.sourceLabel}
              </span>
              <span className="truncate font-medium" title={attachedSource.title}>
                {attachedSource.title}
              </span>
              {attachedSource.pageCount && (
                <span className="shrink-0 text-[11px] text-[#625644]">
                  ({attachedSource.pageCount} {attachedSource.pageCount === 1 ? 'page' : 'pages'})
                </span>
              )}
              <button
                type="button"
                onClick={handleRemoveAttachedSource}
                disabled={isSendingChat}
                aria-label={`Remove ${attachedSource.title} attachment`}
                title="Remove attachment"
                className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[#625644] transition hover:bg-rose-500/15 hover:text-rose-800 disabled:opacity-40"
              >
                <FiX className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleChatSubmit} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex flex-1 items-center gap-2">
            <div ref={attachmentPickerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsAttachmentMenuOpen((prev) => !prev)}
                disabled={isSendingChat}
                aria-label="Attach analyzed session source"
                aria-expanded={isAttachmentMenuOpen}
                aria-haspopup="menu"
                title="Attach analyzed source from this session"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  isAttachmentMenuOpen || attachedSource
                    ? 'border-violet-500/50 bg-[#FAEFDD] text-violet-800 hover:border-violet-500'
                    : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E] hover:border-violet-500/50 hover:text-[#171411]'
                }`}
              >
                <FiPlus className="h-4 w-4" aria-hidden="true" />
              </button>

              {isAttachmentMenuOpen && (
                <div
                  role="menu"
                  aria-label="Session source attachment picker"
                  className="absolute bottom-12 left-0 z-30 w-72 rounded-xl border border-[#D4BE9D] bg-[#F8EBD5] p-2.5 shadow-lg"
                >
                  <div className="mb-2 flex items-center justify-between border-b border-[#D4BE9D] pb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                      Current Session Source
                    </span>
                    <span className="text-[10px] text-[#625644]">
                      {currentSourceOption ? 'Ready' : 'None'}
                    </span>
                  </div>

                  {!currentSourceOption ? (
                    <p className="rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] p-2.5 text-xs text-[#625644]">
                      No analyzed PDF or study material is available in this session.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleAttachCurrentSource}
                        className="flex w-full items-start justify-between gap-2 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] p-2.5 text-left transition hover:border-violet-500/50 hover:bg-[#F3E4C8]"
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <FiFileText
                            className="mt-0.5 h-4 w-4 shrink-0 text-violet-700"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#171411]">
                              {currentSourceOption.title}
                            </p>
                            <p className="mt-0.5 text-[10px] text-[#625644]">
                              {currentSourceOption.sourceLabel}
                              {currentSourceOption.pageCount
                                ? ` • ${currentSourceOption.pageCount} ${
                                    currentSourceOption.pageCount === 1 ? 'page' : 'pages'
                                  }`
                                : ''}
                              {currentSourceOption.charCount > 0
                                ? ` • ${currentSourceOption.charCount.toLocaleString()} chars`
                                : ''}
                            </p>
                          </div>
                        </div>

                        {attachedSource?.key === currentSourceOption.key ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-600/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-medium text-teal-800">
                            <FiCheck className="h-2.5 w-2.5" aria-hidden="true" />
                            Attached
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full border border-violet-500/30 bg-violet-500/12 px-2 py-0.5 text-[10px] font-medium text-violet-800">
                            Attach
                          </span>
                        )}
                      </button>

                      {attachedSource?.key === currentSourceOption.key && (
                        <button
                          type="button"
                          onClick={handleRemoveAttachedSource}
                          className="flex w-full items-center justify-center gap-1 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1.5 text-[11px] font-medium text-rose-800 transition hover:border-rose-500/40 hover:bg-rose-500/10"
                        >
                          <FiX className="h-3 w-3" aria-hidden="true" />
                          <span>Remove attachment before sending</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="relative flex flex-1 items-center">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                disabled={isSendingChat}
                maxLength={4000}
                placeholder={
                  isListening
                    ? 'Listening... speak your follow-up question'
                    : attachedSource
                      ? `Ask a follow-up question about "${attachedSource.title}"...`
                      : 'Ask a follow-up question (click + to attach session source)...'
                }
                className={`w-full rounded-xl border bg-[#FAEFDD] py-2.5 pl-3.5 pr-11 text-xs text-[#171411] placeholder-[#8C7A62] focus:outline-none disabled:opacity-60 ${
                  isListening
                    ? 'border-teal-500/70 ring-1 ring-teal-500/30'
                    : 'border-[#D4BE9D] focus:border-violet-500/60'
                }`}
              />
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                disabled={isSendingChat || !sttSupported}
                aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                title={
                  !sttSupported
                    ? 'Speech-to-Text unavailable in this browser'
                    : isListening
                      ? 'Stop voice input'
                      : 'Dictate question with microphone'
                }
                className={`absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  isListening
                    ? 'border-teal-400/60 bg-teal-500/20 text-teal-800 animate-pulse'
                    : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E] hover:border-violet-500/50 hover:text-[#171411]'
                }`}
              >
                {isListening ? (
                  <FiMicOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <FiMic className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={!questionInput.trim() || isSendingChat}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-medium text-white transition hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSendingChat ? (
              <FiLoader className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FiSend className="h-3.5 w-3.5" />
            )}
            <span>{isSendingChat ? 'Thinking...' : 'Ask Tutor'}</span>
          </button>
        </form>
      </div>
    );
  }

  if (isGeneratingMode) {
    return <LoadingSpinner label="Generating learning mode from your active source..." />;
  }

  if (modeError) {
    return (
      <AlertBanner
        variant="error"
        message={modeError}
        action={
          <button
            type="button"
            onClick={() => onGenerateOrRetryMode(activeMode, true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-900 hover:bg-rose-500/25"
          >
            <FiRefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        }
      />
    );
  }

  if (!output) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-10 text-center space-y-3">
        <p className="text-sm font-medium text-[#171411]">Mode not generated yet</p>
        <p className="max-w-md text-xs text-[#625644]">
          Generate this learning view using your extracted source material without re-uploading.
        </p>
        <button
          type="button"
          onClick={() => onGenerateOrRetryMode(activeMode, false)}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500"
        >
          <FiCpu className="h-3.5 w-3.5" />
          <span>Generate View</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#625644]">
          <FiCpu className="h-3.5 w-3.5 text-violet-700" />
          <span>
            Generated by {output.modelUsed || 'Gemini'} • {formatDateTime(output.generatedAt)}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {ttsSupported && activeModeSpeechText && (
            <div className="inline-flex items-center gap-1.5">
              {speakingTargetId === activeMode && speechStatus !== 'idle' ? (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePauseResume}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/50 bg-teal-500/15 px-2.5 py-1 text-[11px] font-medium text-teal-800 transition hover:bg-teal-500/25"
                  >
                    {speechStatus === 'paused' ? (
                      <FiPlay className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <FiPause className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{speechStatus === 'paused' ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopSpeech}
                    aria-label="Stop audio playback"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-2 py-1 text-[11px] font-medium text-[#171411] transition hover:border-rose-500/50 hover:text-rose-900"
                  >
                    <FiSquare className="h-3 w-3" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => startSpeakingText(activeModeSpeechText, activeMode)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-2.5 py-1 text-[11px] font-medium text-[#171411] transition hover:border-teal-500/50 hover:text-teal-900"
                >
                  <FiVolume2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Listen</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              stopSpeech();
              onGenerateOrRetryMode(activeMode, true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-2.5 py-1 text-[11px] font-medium text-[#171411] hover:border-violet-500/40"
          >
            <FiRefreshCw className="h-3 w-3" />
            <span>Regenerate Mode</span>
          </button>
        </div>
      </div>

      {ttsError && <AlertBanner variant="error" message={ttsError} />}

      {activeMode === 'simple_explanation' && (
        <div className="space-y-4">
          {output.overview && (
            <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4 text-xs leading-relaxed text-[#171411]">
              {output.overview}
            </div>
          )}
          <div className="space-y-3">
            {(output.sections || []).map((sec, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2.5"
              >
                <h4 className="text-sm font-semibold text-[#171411]">{sec.heading}</h4>
                <p className="whitespace-pre-line text-xs leading-relaxed text-[#2D261E]">
                  {sec.content}
                </p>
                {sec.technicalTerms?.length > 0 && (
                  <div className="grid gap-2 border-t border-[#D4BE9D] pt-2.5 sm:grid-cols-2">
                    {sec.technicalTerms.map((termObj, tIdx) => (
                      <div
                        key={tIdx}
                        className="rounded-lg border border-[#D4BE9D] bg-[#F8EBD5] px-3 py-2 text-[11px]"
                      >
                        <strong className="text-teal-800">{termObj.term}:</strong>{' '}
                        <span className="text-[#2D261E]">{termObj.simpleMeaning}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          {output.keyTakeaway && (
            <div className="flex items-start gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 p-3.5 text-xs text-teal-900">
              <FiCheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <span>
                <strong>Key Takeaway:</strong> {output.keyTakeaway}
              </span>
            </div>
          )}
        </div>
      )}

      {activeMode === 'visual_learning' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#171411]">{output.diagramTitle}</h4>
              {output.caption && <p className="mt-0.5 text-xs text-[#625644]">{output.caption}</p>}
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[10px] uppercase text-violet-800">
              <FiGitBranch className="h-3 w-3" />
              {output.diagramType || 'diagram'}
            </span>
          </div>
          <StudioVisualDiagram visual={output} />
        </div>
      )}

      {activeMode === 'analogies' && (
        <div className="grid gap-4 md:grid-cols-2">
          {(output.analogies || []).map((item, idx) => (
            <article
              key={idx}
              className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2.5 text-xs"
            >
              <span className="inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-800">
                <FiCompass className="h-3 w-3" />
                Concept: {item.concept}
              </span>
              <h4 className="text-sm font-semibold text-[#171411]">{item.analogyTitle}</h4>
              <p className="leading-relaxed text-[#171411]">{item.comparison}</p>
              {item.mappingBreakdown && (
                <div className="rounded-lg border border-[#D4BE9D] bg-[#F8EBD5] p-2.5 text-[11px] text-[#2D261E]">
                  <strong className="text-teal-800">Concept Mapping:</strong>{' '}
                  {item.mappingBreakdown}
                </div>
              )}
              {item.limitations && (
                <p className="text-[11px] text-amber-800/90">
                  <strong>Limitation:</strong> {item.limitations}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {activeMode === 'practical_examples' && (
        <div className="space-y-4">
          {(output.examples || []).map((ex, idx) => (
            <article
              key={idx}
              className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#171411]">{ex.title}</h4>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] text-emerald-800">
                  <FiTool className="h-3 w-3" />
                  {ex.category}
                </span>
              </div>
              <p className="leading-relaxed text-[#2D261E]">{ex.scenario}</p>
              {ex.stepByStepWalkthrough?.length > 0 && (
                <ol className="list-decimal space-y-1 pl-5 text-[#171411]">
                  {ex.stepByStepWalkthrough.map((step, sIdx) => (
                    <li key={sIdx}>{step}</li>
                  ))}
                </ol>
              )}
              {ex.codeOrFormula && (
                <pre className="overflow-x-auto rounded-lg border border-[#D4BE9D] bg-[#F3E4C8] p-3 font-mono text-[11px] text-teal-800">
                  {ex.codeOrFormula}
                </pre>
              )}
              {ex.keyLesson && (
                <p className="text-[11px] text-violet-800">
                  <strong>Takeaway:</strong> {ex.keyLesson}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {activeMode === 'revision_notes' && (
        <div className="space-y-4 text-xs">
          {output.topicSummary && (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-violet-800">
                Topic Summary
              </h4>
              <p className="mt-1.5 leading-relaxed text-[#171411]">{output.topicSummary}</p>
            </div>
          )}

          {output.keyTerms?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {output.keyTerms.map((term, idx) => (
                <span
                  key={idx}
                  className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-2.5 py-1 text-[11px] text-violet-800"
                >
                  {term}
                </span>
              ))}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {output.importantConcepts?.length > 0 && (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2.5">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                  <FiBookmark className="h-3.5 w-3.5" />
                  Important Concepts
                </h4>
                {output.importantConcepts.map((c, idx) => (
                  <div key={idx} className="border-t border-[#D4BE9D]/80 pt-2">
                    <p className="font-semibold text-[#171411]">{c.concept}</p>
                    <p className="mt-0.5 text-[#2D261E]">{c.explanation}</p>
                  </div>
                ))}
              </div>
            )}

            {output.definitions?.length > 0 && (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2.5">
                <h4 className="text-xs font-semibold text-teal-800">Key Definitions</h4>
                {output.definitions.map((d, idx) => (
                  <div key={idx} className="border-t border-[#D4BE9D]/80 pt-2">
                    <p className="font-semibold text-[#171411]">{d.term}</p>
                    <p className="mt-0.5 text-[#2D261E]">{d.definition}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {output.formulasOrRules?.length > 0 && (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2.5">
              <h4 className="text-xs font-semibold text-amber-800">Formulas &amp; Rules</h4>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {output.formulasOrRules.map((f, idx) => (
                  <div key={idx} className="rounded-lg border border-[#D4BE9D] bg-[#F8EBD5] p-3">
                    <p className="font-semibold text-[#171411]">{f.label}</p>
                    <p className="mt-1 font-mono text-[11px] text-teal-800">{f.expression}</p>
                    {f.whenToUse && (
                      <p className="mt-1 text-[11px] text-[#625644]">{f.whenToUse}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {output.quickRevisionBullets?.length > 0 && (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4">
              <h4 className="text-xs font-semibold text-indigo-800">High-Yield Revision Bullets</h4>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[#171411]">
                {output.quickRevisionBullets.map((b, idx) => (
                  <li key={idx}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeMode === 'related_videos' && (
        <div className="space-y-4">
          {output.limitationNote && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900">
              <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{output.limitationNote}</span>
            </div>
          )}

          {output.videos?.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {output.videos.map((vid) => (
                <a
                  key={vid.videoId}
                  href={vid.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col justify-between rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 transition hover:border-rose-500/40"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-rose-800">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <FiYoutube className="h-4 w-4" />
                        YouTube
                      </span>
                      {vid.durationText && (
                        <span className="text-[#625644]">{vid.durationText}</span>
                      )}
                    </div>
                    <h4 className="mt-2 line-clamp-2 text-xs font-semibold text-[#171411] group-hover:text-rose-900">
                      {vid.title}
                    </h4>
                    <p className="mt-1 text-[11px] text-[#625644]">{vid.channel}</p>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-violet-800">
                    <span>Watch Video</span>
                    <FiExternalLink className="h-3 w-3" />
                  </span>
                </a>
              ))}
            </div>
          ) : null}

          {output.fallbackSearchLinks?.length > 0 && (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                Suggested Concept Searches on YouTube
              </p>
              <div className="flex flex-wrap gap-2">
                {output.fallbackSearchLinks.map((linkItem) => (
                  <a
                    key={linkItem.query}
                    href={linkItem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-1.5 text-xs text-[#171411] hover:border-rose-500/40 hover:text-[#171411]"
                  >
                    <FiVideo className="h-3.5 w-3.5 text-rose-700" />
                    <span>{linkItem.query}</span>
                    <FiExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
