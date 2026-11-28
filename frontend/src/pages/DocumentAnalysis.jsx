import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FiAlertTriangle,
  FiBookOpen,
  FiBookmark,
  FiCompass,
  FiFileText,
  FiFilm,
  FiGitBranch,
  FiGlobe,
  FiImage,
  FiLayers,
  FiLoader,
  FiMessageSquare,
  FiMic,
  FiMicOff,
  FiPlus,
  FiRefreshCw,
  FiRotateCcw,
  FiTool,
  FiTrash2,
  FiType,
  FiUploadCloud,
  FiYoutube,
} from 'react-icons/fi';
import {
  deleteDocumentRequest,
  listDocumentsRequest,
  reanalyzeDocumentRequest,
} from '../services/documentService.js';
import {
  createStudioExistingDocRequest,
  createStudioTextRequest,
  createStudioUrlRequest,
  deleteStudioSessionRequest,
  getStudioSessionRequest,
  listStudioSessionsRequest,
  resetStudioMessagesRequest,
  runStudioModeRequest,
  sendStudioFollowupRequest,
  uploadStudioFileRequest,
} from '../services/studioService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { DocumentList } from '../components/documents/DocumentList.jsx';
import { DocumentDetailView } from '../components/documents/DocumentDetailView.jsx';
import {
  formatDateTime,
  formatFileSize,
  isProcessingStatus,
} from '../components/documents/StatusBadge.jsx';
import { StudioModeRenderer } from '../components/studio/StudioModeRenderer.jsx';
import {
  getSpeechRecognitionConstructor,
  startVoiceRecognitionSession,
  stopVoiceRecognitionSession,
} from '../components/studio/studioVoiceUtils.js';

const INPUT_TABS = [
  { id: 'document', label: 'Document', icon: FiFileText },
  { id: 'image', label: 'Image', icon: FiImage },
  { id: 'text', label: 'Text Input', icon: FiType },
  { id: 'website', label: 'Website Link', icon: FiGlobe },
  { id: 'youtube', label: 'YouTube', icon: FiYoutube },
  { id: 'video_mp4', label: 'MP4 Video', icon: FiFilm },
  { id: 'existing', label: 'Library PDF', icon: FiBookOpen },
  { id: 'voice', label: 'Voice', icon: FiMic },
];

const LEARNING_MODES = [
  { id: 'simple_explanation', label: 'Simple Explanation', icon: FiLayers },
  { id: 'visual_learning', label: 'Visual Learning', icon: FiGitBranch },
  { id: 'analogies', label: 'Analogies', icon: FiCompass },
  { id: 'practical_examples', label: 'Practical Examples', icon: FiTool },
  { id: 'revision_notes', label: 'Key Points & Notes', icon: FiBookmark },
  { id: 'related_videos', label: 'Related Videos', icon: FiYoutube },
  { id: 'followup_chat', label: 'AI Follow-up', icon: FiMessageSquare },
];

const DOC_ACCEPT = '.pdf,.docx,.txt,.ppt,.pptx';
const IMG_ACCEPT = '.jpg,.jpeg,.png,.webp';
const VIDEO_ACCEPT = '.mp4,video/mp4';

const MAX_DOC_IMG_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export function DocumentAnalysis() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDocParam = searchParams.get('doc') || '';
  const initialSessionParam = searchParams.get('session') || '';
  const initialDocRef = useRef(initialDocParam);
  const activeSessionIdRef = useRef('');
  const loadingSessionIdRef = useRef('');
  const lastTriggeredUrlSessionRef = useRef('');
  const sessionLoadSeqRef = useRef(0);
  const modeGenSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const urlDocRef = useRef(initialDocParam);
  const urlSessionRef = useRef(initialSessionParam);
  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;

  const fileInputRef = useRef(null);

  // Unified workspace switcher: 'studio' (Cognitive Learning Modes) or 'documents' (Analyzed PDFs)
  const [workspaceTab, setWorkspaceTab] = useState(
    initialDocParam && !initialSessionParam ? 'documents' : 'studio'
  );
  const [showInputPanel, setShowInputPanel] = useState(true);

  // --- Cognitive Studio state ---
  const [sessions, setSessions] = useState([]);
  const [libraryDocs, setLibraryDocs] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [activeMode, setActiveMode] = useState('simple_explanation');

  const [inputTab, setInputTab] = useState('document');
  const [sourceTitle, setSourceTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [selectedLibraryDocId, setSelectedLibraryDocId] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);

  // Voice Input Source state
  const [voiceTextInput, setVoiceTextInput] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceInputError, setVoiceInputError] = useState('');
  const [autoSpeakSignal, setAutoSpeakSignal] = useState(null);
  const voiceRecRef = useRef(null);
  const isRecordingVoiceRef = useRef(false);
  const voiceSupported = useMemo(() => Boolean(getSpeechRecognitionConstructor()), []);

  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingSession, setIsLoadingSession] = useState(Boolean(initialSessionParam && !initialDocParam));
  const [sessionError, setSessionError] = useState('');
  const [failedSessionId, setFailedSessionId] = useState('');
  const [isCreatingSource, setIsCreatingSource] = useState(false);
  const [isGeneratingMode, setIsGeneratingMode] = useState(false);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [modeError, setModeError] = useState('');
  const [chatError, setChatError] = useState('');
  const [deleteSessionTarget, setDeleteSessionTarget] = useState(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);

  // --- Traditional Document Analysis state ---
  const [documents, setDocuments] = useState([]);
  const [totalAllDocuments, setTotalAllDocuments] = useState(0);
  const [selectedDocId, setSelectedDocId] = useState(initialDocParam);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('newest');
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [isRefreshingDocs, setIsRefreshingDocs] = useState(false);
  const [reanalyzingDocId, setReanalyzingDocId] = useState('');
  const [deleteDocTarget, setDeleteDocTarget] = useState(null);
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);

  const [error, setError] = useState('');

  // --- Fetchers ---
  const fetchSessionsAndLibrary = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const [sessRes, libRes] = await Promise.all([
        listStudioSessionsRequest(),
        listDocumentsRequest({ status: 'completed', limit: 50 }),
      ]);
      const sessList = sessRes?.data?.sessions || [];
      setSessions(sessList);
      setLibraryDocs(libRes?.data?.documents || []);
      return sessList;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load learning sessions.');
      setError(parsed.message);
      return [];
    } finally {
      setIsLoadingSessions(false);
    }
  }, []);

  const fetchDocuments = useCallback(
    async ({ silent = false, overrideStatus = null } = {}) => {
      if (!silent) {
        setIsRefreshingDocs(true);
      }
      try {
        const effectiveStatus = overrideStatus ?? statusFilter;
        const params = { sort: sortOrder };
        if (searchQuery.trim()) {
          params.q = searchQuery.trim();
        }
        if (effectiveStatus && effectiveStatus !== 'all') {
          params.status = effectiveStatus;
        }

        const res = await listDocumentsRequest(params);
        const list = res?.data?.documents || [];
        const totalAll = res?.data?.pagination?.totalAllDocuments ?? list.length;

        setDocuments(list);
        setTotalAllDocuments(totalAll);
        setSelectedDocId((prev) => {
          if (prev && list.some((d) => d.id === prev)) return prev;
          if (initialDocRef.current && list.some((d) => d.id === initialDocRef.current)) {
            return initialDocRef.current;
          }
          return list[0]?.id || '';
        });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load analyzed PDF documents.');
        setError(parsed.message);
      } finally {
        setIsLoadingDocs(false);
        setIsRefreshingDocs(false);
      }
    },
    [searchQuery, statusFilter, sortOrder]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDocuments();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchDocuments]);

  // Poll automatically while any PDF document is uploaded/extracting/analyzing
  const hasProcessingDocs = useMemo(
    () => documents.some((doc) => isProcessingStatus(doc.status)),
    [documents]
  );

  useEffect(() => {
    if (!hasProcessingDocs) return undefined;
    const interval = setInterval(() => {
      fetchDocuments({ silent: true });
    }, 2500);
    return () => clearInterval(interval);
  }, [hasProcessingDocs, fetchDocuments]);

  const selectedDocument = useMemo(
    () => documents.find((d) => d.id === selectedDocId) || null,
    [documents, selectedDocId]
  );

  const stopVoiceCapture = useCallback(() => {
    isRecordingVoiceRef.current = false;
    setIsRecordingVoice(false);
    const rec = voiceRecRef.current;
    voiceRecRef.current = null;
    stopVoiceRecognitionSession(rec);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopVoiceCapture();
    };
  }, [stopVoiceCapture]);

  // --- Studio mode generation & session opening ---
  const triggerModeGeneration = useCallback(async (sessionObj, targetMode, force = false) => {
    if (!sessionObj) return;
    setActiveMode(targetMode);
    setModeError('');

    if (targetMode === 'followup_chat') {
      return;
    }
    if (!force && sessionObj.modeOutputs?.[targetMode]) {
      return;
    }

    const reqSeq = ++modeGenSeqRef.current;
    const targetSessionId = sessionObj.id;
    setIsGeneratingMode(true);
    try {
      const res = await runStudioModeRequest(targetSessionId, {
        mode: targetMode,
        forceRegenerate: force,
      });
      if (!isMountedRef.current || modeGenSeqRef.current !== reqSeq) return;
      if (activeSessionIdRef.current !== targetSessionId) return;
      if (res?.data?.session) {
        setActiveSession(res.data.session);
      }
    } catch (err) {
      if (!isMountedRef.current || modeGenSeqRef.current !== reqSeq) return;
      if (activeSessionIdRef.current !== targetSessionId) return;
      const parsed = extractApiError(err, 'Failed to generate this learning mode.');
      setModeError(parsed.message);
    } finally {
      if (isMountedRef.current && modeGenSeqRef.current === reqSeq) {
        setIsGeneratingMode(false);
      }
    }
  }, []);

  const openSession = useCallback(
    async (sessionId, { updateUrl = true, switchTab = true } = {}) => {
      if (!sessionId) return;
      const requestId = ++sessionLoadSeqRef.current;
      loadingSessionIdRef.current = sessionId;
      lastTriggeredUrlSessionRef.current = sessionId;
      modeGenSeqRef.current += 1;

      setIsLoadingSession(true);
      setIsGeneratingMode(false);
      setAutoSpeakSignal(null);
      setSessionError('');
      setFailedSessionId('');
      setError('');
      setModeError('');
      setChatError('');
      if (switchTab) {
        setWorkspaceTab('studio');
      }

      let loadedSession = null;
      try {
        const res = await getStudioSessionRequest(sessionId);
        if (!isMountedRef.current || sessionLoadSeqRef.current !== requestId) return;

        const sess = res?.data?.session || null;
        if (!sess) {
          activeSessionIdRef.current = '';
          setActiveSession(null);
          setFailedSessionId(sessionId);
          setSessionError('Learning session could not be loaded.');
          return;
        }

        loadedSession = sess;
        activeSessionIdRef.current = sess.id;
        lastTriggeredUrlSessionRef.current = sess.id;
        setFailedSessionId('');
        setActiveSession(sess);
        const nextMode = sess.activeMode || 'simple_explanation';
        setActiveMode(nextMode);
        if (updateUrl) {
          setSearchParamsRef.current({ session: sess.id }, { replace: true });
        }
      } catch (err) {
        if (!isMountedRef.current || sessionLoadSeqRef.current !== requestId) return;
        const parsed = extractApiError(err, 'Failed to load learning session.');
        activeSessionIdRef.current = '';
        setActiveSession(null);
        setFailedSessionId(sessionId);
        setSessionError(parsed.message);
      } finally {
        if (isMountedRef.current && sessionLoadSeqRef.current === requestId) {
          loadingSessionIdRef.current = '';
          setIsLoadingSession(false);
        }
      }

      if (loadedSession && isMountedRef.current && sessionLoadSeqRef.current === requestId) {
        const nextMode = loadedSession.activeMode || 'simple_explanation';
        if (nextMode !== 'followup_chat' && !loadedSession.modeOutputs?.[nextMode]) {
          await triggerModeGeneration(loadedSession, nextMode, false);
        }
      }
    },
    [triggerModeGeneration]
  );

  // Initial Studio sessions & library fetch; auto-open latest session only when no ?session= or ?doc= is in URL
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await fetchSessionsAndLibrary();
      if (cancelled || !isMountedRef.current) return;
      if (
        !urlSessionRef.current &&
        !urlDocRef.current &&
        !activeSessionIdRef.current &&
        !loadingSessionIdRef.current &&
        list[0]?.id
      ) {
        await openSession(list[0].id, {
          updateUrl: true,
          switchTab: true,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchSessionsAndLibrary, openSession]);

  useEffect(() => {
    activeSessionIdRef.current = activeSession?.id || '';
  }, [activeSession?.id]);

  // React to deep links like ?doc=<id> or ?session=<id> when navigating to Document Analysis
  const urlDocParam = searchParams.get('doc') || '';
  const urlSessionParam = searchParams.get('session') || '';
  urlDocRef.current = urlDocParam;
  urlSessionRef.current = urlSessionParam;

  useEffect(() => {
    if (urlDocParam) {
      setWorkspaceTab('documents');
      initialDocRef.current = urlDocParam;
      setSelectedDocId(urlDocParam);
      return;
    }
    if (
      urlSessionParam &&
      activeSessionIdRef.current !== urlSessionParam &&
      lastTriggeredUrlSessionRef.current !== urlSessionParam
    ) {
      lastTriggeredUrlSessionRef.current = urlSessionParam;
      openSession(urlSessionParam, { updateUrl: false, switchTab: true });
    }
  }, [urlDocParam, urlSessionParam, openSession]);

  // --- Input Panel Handlers ---
  const handleSelectInputTab = (tabId) => {
    if (tabId !== 'voice') {
      stopVoiceCapture();
      setVoiceInputError('');
    }
    setInputTab(tabId);
    setSelectedFile(null);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleToggleVoiceCapture = () => {
    setVoiceInputError('');
    setError('');
    if (isRecordingVoiceRef.current) {
      stopVoiceCapture();
      return;
    }

    try {
      const recognition = startVoiceRecognitionSession({
        existingText: voiceTextInput,
        maxLength: 100000,
        onTranscript: (nextValue) => setVoiceTextInput(nextValue),
        onError: (msg) => {
          setVoiceInputError(msg);
          stopVoiceCapture();
        },
        onEnd: (endedRec) => {
          if (voiceRecRef.current === endedRec) {
            voiceRecRef.current = null;
          }
          isRecordingVoiceRef.current = false;
          setIsRecordingVoice(false);
        },
      });
      voiceRecRef.current = recognition;
      isRecordingVoiceRef.current = true;
      setIsRecordingVoice(true);
    } catch (err) {
      stopVoiceCapture();
      setVoiceInputError(err?.message || 'Could not start voice transcription in this browser.');
    }
  };

  const handleResetVoiceInput = () => {
    stopVoiceCapture();
    setVoiceTextInput('');
    setVoiceInputError('');
    setError('');
  };

  const handleAutoSpeakConsumed = useCallback(() => {
    setAutoSpeakSignal(null);
  }, []);

  const handleFileChange = (fileList) => {
    const file = fileList?.[0];
    if (!file) return;
    setError('');
    const ext = file.name.includes('.')
      ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      : '';

    if (inputTab === 'document' && !['.pdf', '.docx', '.txt', '.ppt', '.pptx'].includes(ext)) {
      setError('Unsupported document format. Accepted: PDF, DOCX, TXT, PPT, PPTX.');
      return;
    }
    if (inputTab === 'image' && !['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      setError('Unsupported image format. Accepted: JPG, JPEG, PNG, WebP.');
      return;
    }
    if (inputTab === 'video_mp4' && ext !== '.mp4') {
      setError('Only MP4 files (.mp4) are supported for Video Upload.');
      return;
    }
    if (file.size <= 0) {
      setError('Selected file is empty.');
      return;
    }
    const maxLimit = inputTab === 'video_mp4' ? MAX_VIDEO_BYTES : MAX_DOC_IMG_BYTES;
    if (file.size > maxLimit) {
      setError(
        inputTab === 'video_mp4'
          ? 'MP4 file exceeds the 50 MB maximum upload limit.'
          : 'Selected file exceeds the 20 MB limit.'
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleCreateSource = async (e) => {
    e.preventDefault();
    if (isCreatingSource) return;

    const isVoiceInput = inputTab === 'voice';
    if (isVoiceInput && isRecordingVoiceRef.current) {
      stopVoiceCapture();
    }

    setIsCreatingSource(true);
    setUploadProgress(0);
    setError('');
    setVoiceInputError('');
    setModeError('');
    setChatError('');

    try {
      let res;
      if (inputTab === 'document' || inputTab === 'image' || inputTab === 'video_mp4') {
        if (!selectedFile) {
          throw new Error('Please choose a file to upload.');
        }
        res = await uploadStudioFileRequest(
          { file: selectedFile, title: sourceTitle },
          setUploadProgress
        );
      } else if (inputTab === 'text') {
        res = await createStudioTextRequest({ title: sourceTitle, text: textInput });
      } else if (inputTab === 'voice') {
        if (voiceTextInput.trim().length < 10) {
          throw new Error('Please record or enter at least 10 characters of spoken instruction.');
        }
        res = await createStudioTextRequest({ title: sourceTitle, text: voiceTextInput });
      } else if (inputTab === 'website' || inputTab === 'youtube') {
        res = await createStudioUrlRequest({
          title: sourceTitle,
          url: urlInput,
          sourceKind: inputTab,
        });
      } else if (inputTab === 'existing') {
        if (!selectedLibraryDocId) {
          throw new Error('Please select a completed document from your library.');
        }
        res = await createStudioExistingDocRequest({
          documentId: selectedLibraryDocId,
          title: sourceTitle,
        });
      }

      const created = res?.data?.session || null;
      if (created) {
        sessionLoadSeqRef.current += 1;
        loadingSessionIdRef.current = '';
        activeSessionIdRef.current = created.id;
        lastTriggeredUrlSessionRef.current = created.id;
        setIsLoadingSession(false);
        setSessionError('');
        setActiveSession(created);
        setActiveMode(created.activeMode || 'simple_explanation');
        setWorkspaceTab('studio');
        setSearchParams({ session: created.id }, { replace: true });
        setSourceTitle('');
        setSelectedFile(null);
        setTextInput('');
        setVoiceTextInput('');
        setUrlInput('');
        if (fileInputRef.current) fileInputRef.current.value = '';
        if (isVoiceInput) {
          setAutoSpeakSignal({
            sessionId: created.id,
            mode: 'simple_explanation',
            nonce: Date.now(),
          });
        } else {
          setAutoSpeakSignal(null);
        }
        await Promise.all([
          fetchSessionsAndLibrary(),
          created.sourceMeta?.existingDocumentId
            ? (() => {
                initialDocRef.current = created.sourceMeta.existingDocumentId;
                setSelectedDocId(created.sourceMeta.existingDocumentId);
                return fetchDocuments({ silent: true });
              })()
            : Promise.resolve(),
        ]);
        await triggerModeGeneration(created, 'simple_explanation', false);
      }
    } catch (err) {
      setAutoSpeakSignal(null);
      const parsed = extractApiError(err, err?.message || 'Failed to process learning source.');
      setError(parsed.message);
    } finally {
      setIsCreatingSource(false);
      setUploadProgress(0);
    }
  };

  // --- Studio Chat & Delete Handlers ---
  const handleSendFollowup = async (content, attachmentOptions = {}) => {
    if (!activeSession || isSendingChat) return false;
    setIsSendingChat(true);
    setChatError('');
    try {
      const payload = { content };
      if (typeof attachmentOptions?.includeSourceContext === 'boolean') {
        payload.includeSourceContext = attachmentOptions.includeSourceContext;
      }
      if (attachmentOptions?.attachedSessionId) {
        payload.attachedSessionId = attachmentOptions.attachedSessionId;
      }
      if (attachmentOptions?.attachedDocumentId) {
        payload.attachedDocumentId = attachmentOptions.attachedDocumentId;
      }
      const res = await sendStudioFollowupRequest(activeSession.id, payload);
      if (res?.data?.session) {
        setActiveSession(res.data.session);
      }
      return true;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to answer follow-up question.');
      setChatError(parsed.message);
      return false;
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleResetFollowup = async () => {
    if (!activeSession || isSendingChat) return;
    setChatError('');
    try {
      const res = await resetStudioMessagesRequest(activeSession.id);
      if (res?.data?.session) {
        setActiveSession(res.data.session);
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to reset conversation.');
      setChatError(parsed.message);
    }
  };

  const handleConfirmDeleteSession = async () => {
    if (!deleteSessionTarget || isDeletingSession) return;
    setIsDeletingSession(true);
    setError('');
    try {
      await deleteStudioSessionRequest(deleteSessionTarget.id);
      const remaining = await fetchSessionsAndLibrary();
      if (activeSession?.id === deleteSessionTarget.id) {
        activeSessionIdRef.current = '';
        lastTriggeredUrlSessionRef.current = '';
        setActiveSession(null);
        setSessionError('');
        if (workspaceTab === 'studio') {
          setSearchParams({}, { replace: true });
        }
        if (remaining[0]?.id) {
          await openSession(remaining[0].id, {
            updateUrl: workspaceTab === 'studio',
            switchTab: false,
          });
        }
      }
      setDeleteSessionTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete learning session.');
      setError(parsed.message);
      setDeleteSessionTarget(null);
    } finally {
      setIsDeletingSession(false);
    }
  };

  // --- Traditional Document Handlers ---
  const handleSelectDocument = (docId) => {
    setSelectedDocId(docId);
    initialDocRef.current = docId || '';
    setWorkspaceTab('documents');
    setSearchParams(docId ? { doc: docId } : {}, { replace: true });
  };

  const handleReanalyzeDocument = async (docId) => {
    setReanalyzingDocId(docId);
    setError('');
    try {
      await reanalyzeDocumentRequest(docId);
      await fetchDocuments({ silent: true });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to start reanalysis.');
      setError(parsed.message);
    } finally {
      setReanalyzingDocId('');
    }
  };

  const handleConfirmDeleteDocument = async () => {
    if (!deleteDocTarget || isDeletingDoc) return;
    setIsDeletingDoc(true);
    setError('');
    try {
      await deleteDocumentRequest(deleteDocTarget.id);
      if (selectedDocId === deleteDocTarget.id) {
        setSelectedDocId('');
        initialDocRef.current = '';
        if (workspaceTab === 'documents') {
          setSearchParams({}, { replace: true });
        }
      }
      setDeleteDocTarget(null);
      await Promise.all([fetchDocuments({ silent: true }), fetchSessionsAndLibrary()]);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete document.');
      setError(parsed.message);
      setDeleteDocTarget(null);
    } finally {
      setIsDeletingDoc(false);
    }
  };

  const handleSwitchWorkspaceTab = (nextTab) => {
    setWorkspaceTab(nextTab);
    if (nextTab === 'studio') {
      if (!activeSession && !isLoadingSession && !sessionError && sessions[0]?.id) {
        openSession(sessions[0].id, { updateUrl: true, switchTab: true });
      } else {
        setSearchParams(activeSession?.id ? { session: activeSession.id } : {}, { replace: true });
      }
    } else {
      setSearchParams(selectedDocId ? { doc: selectedDocId } : {}, { replace: true });
    }
  };

  const canSubmitInput = useMemo(() => {
    if (isCreatingSource) return false;
    if (inputTab === 'document' || inputTab === 'image' || inputTab === 'video_mp4') {
      return Boolean(selectedFile);
    }
    if (inputTab === 'text') return textInput.trim().length >= 10;
    if (inputTab === 'voice') return voiceTextInput.trim().length >= 10;
    if (inputTab === 'website' || inputTab === 'youtube') return urlInput.trim().length >= 8;
    if (inputTab === 'existing') return Boolean(selectedLibraryDocId);
    return false;
  }, [
    isCreatingSource,
    inputTab,
    selectedFile,
    textInput,
    voiceTextInput,
    urlInput,
    selectedLibraryDocId,
  ]);

  const acceptAttr =
    inputTab === 'image' ? IMG_ACCEPT : inputTab === 'video_mp4' ? VIDEO_ACCEPT : DOC_ACCEPT;

  return (
    <div className="space-y-6">
      {/* Unified Page Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Document Analysis</h2>
          <p className="text-sm text-[#625644]">
            Bring documents (PDF, DOCX, TXT, PPT, PPTX), images, notes, web links, YouTube lectures,
            MP4 videos, or analyzed library PDFs to generate AI learning modes and structured
            breakdowns.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowInputPanel((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-400/50"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showInputPanel ? 'Hide Input Panel' : 'Bring Learning Material'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}

      {/* Section 1: Unified Cognitive Input Panel + Saved Learning Sessions */}
      {showInputPanel && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <form
            onSubmit={handleCreateSource}
            className="lg:col-span-7 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-[#171411]">1. Bring Your Learning Material</h3>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {INPUT_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = inputTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectInputTab(tab.id)}
                      disabled={isCreatingSource}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'border-violet-500/60 bg-violet-600/20 text-violet-800'
                          : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="studio-title" className="block text-xs font-medium text-[#2D261E]">
                Session Title (optional)
              </label>
              <input
                id="studio-title"
                type="text"
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                disabled={isCreatingSource}
                maxLength={180}
                placeholder="Auto-detected from source if left blank"
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
              />
            </div>

            {(inputTab === 'document' || inputTab === 'image' || inputTab === 'video_mp4') && (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  id="studio-file-input"
                  type="file"
                  accept={acceptAttr}
                  onChange={(e) => handleFileChange(e.target.files)}
                  className="hidden"
                />
                <label
                  htmlFor="studio-file-input"
                  className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C8AF8A] bg-[#FAEFDD] p-5 text-center transition hover:border-violet-500/60"
                >
                  <FiUploadCloud className="h-6 w-6 text-violet-700" aria-hidden="true" />
                  <span className="mt-2 text-xs font-medium text-[#171411]">
                    {selectedFile
                      ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                      : inputTab === 'document'
                        ? 'Upload PDF, DOCX, TXT, PPT, or PPTX (max 20 MB)'
                        : inputTab === 'image'
                          ? 'Upload JPG, JPEG, PNG, or WebP diagram / notes (max 20 MB)'
                          : 'Upload compressed MP4 educational video (max 50 MB)'}
                  </span>
                  {inputTab === 'video_mp4' && (
                    <span className="mt-1 text-[11px] text-[#625644]">
                      Recommended: short compressed MP4 (&le; 15 MB) or MP4 with embedded captions.
                    </span>
                  )}
                </label>

                {isCreatingSource && uploadProgress > 0 && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#625644]">
                      <span>Uploading &amp; processing...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5D3B3]">
                      <div
                        className="h-full bg-violet-500 transition-all"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {inputTab === 'text' && (
              <div>
                <textarea
                  rows={5}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  disabled={isCreatingSource}
                  maxLength={100000}
                  placeholder="Paste lecture notes, concepts, questions, or paragraphs (minimum 10 characters)..."
                  className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-xs leading-relaxed text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
                />
                <p className="mt-1 text-right text-[10px] text-[#625644]">
                  {textInput.length.toLocaleString()} / 100,000 chars
                </p>
              </div>
            )}

            {(inputTab === 'website' || inputTab === 'youtube') && (
              <div>
                <label
                  htmlFor="studio-url-input"
                  className="block text-xs font-medium text-[#2D261E]"
                >
                  {inputTab === 'youtube' ? 'Public YouTube Video / Shorts URL' : 'Public Webpage URL'}
                </label>
                <input
                  id="studio-url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  disabled={isCreatingSource}
                  placeholder={
                    inputTab === 'youtube'
                      ? 'https://www.youtube.com/watch?v=... or https://youtu.be/...'
                      : 'https://example.org/tutorial-article'
                  }
                  className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2.5 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#625644]">
                  {inputTab === 'youtube'
                    ? 'Extracts accessible video metadata & captions/transcript safely.'
                    : 'Private/local IPs are blocked; login-gated or bot-protected pages are reported honestly.'}
                </p>
              </div>
            )}

            {inputTab === 'existing' && (
              <div>
                <label
                  htmlFor="studio-existing-doc"
                  className="block text-xs font-medium text-[#2D261E]"
                >
                  Select an Analyzed PDF from My Library
                </label>
                {libraryDocs.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-xs text-[#625644]">
                    No completed PDF documents found in My Library yet. Upload a document using the
                    Document tab above first.
                  </p>
                ) : (
                  <select
                    id="studio-existing-doc"
                    value={selectedLibraryDocId}
                    onChange={(e) => setSelectedLibraryDocId(e.target.value)}
                    disabled={isCreatingSource}
                    className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
                  >
                    <option value="">-- Choose an analyzed document --</option>
                    {libraryDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} ({d.pageCount || 1} pages)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {inputTab === 'voice' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleToggleVoiceCapture}
                      disabled={isCreatingSource || !voiceSupported}
                      aria-label={isRecordingVoice ? 'Stop voice recording' : 'Start voice recording'}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                        isRecordingVoice
                          ? 'border-rose-500/60 bg-rose-500/20 text-rose-900 hover:bg-rose-500/30'
                          : 'border-violet-500/60 bg-violet-600/20 text-violet-900 hover:bg-violet-600/30'
                      }`}
                    >
                      {isRecordingVoice ? (
                        <>
                          <FiMicOff className="h-4 w-4 text-rose-800" aria-hidden="true" />
                          <span>Stop Listening</span>
                        </>
                      ) : (
                        <>
                          <FiMic className="h-4 w-4 text-teal-800" aria-hidden="true" />
                          <span>Speak Topic</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isRecordingVoice ? 'bg-teal-400 animate-ping' : 'bg-[#C4AE8B]'
                        }`}
                      />
                      <span className={isRecordingVoice ? 'font-medium text-teal-800' : 'text-[#625644]'}>
                        {!voiceSupported
                          ? 'Speech recognition unavailable in this browser'
                          : isRecordingVoice
                            ? 'Listening... speak your question or learning request'
                            : voiceTextInput.trim()
                              ? 'Transcription ready — review or edit below'
                              : 'Click Speak Topic and speak naturally'}
                      </span>
                    </div>
                  </div>
                </div>

                {voiceInputError && <AlertBanner variant="error" message={voiceInputError} />}

                <div>
                  <label
                    htmlFor="studio-voice-transcript"
                    className="block text-xs font-medium text-[#2D261E]"
                  >
                    Recognized Speech (review &amp; edit before starting)
                  </label>
                  <textarea
                    id="studio-voice-transcript"
                    rows={4}
                    value={voiceTextInput}
                    onChange={(e) => setVoiceTextInput(e.target.value)}
                    disabled={isCreatingSource}
                    maxLength={100000}
                    placeholder='Speak or edit a request, e.g. "Explain database normalization with examples" (minimum 10 characters)...'
                    className={`mt-1.5 w-full rounded-xl border bg-[#FAEFDD] p-3 text-xs leading-relaxed text-[#171411] placeholder-[#8C7A62] focus:outline-none ${
                      isRecordingVoice
                        ? 'border-teal-500/60 ring-1 ring-teal-500/30'
                        : 'border-[#D4BE9D] focus:border-violet-500/60'
                    }`}
                  />
                  <p className="mt-1 text-right text-[10px] text-[#625644]">
                    {voiceTextInput.length.toLocaleString()} / 100,000 chars
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#D4BE9D] pt-3">
              {inputTab === 'voice' && (
                <button
                  type="button"
                  onClick={handleResetVoiceInput}
                  disabled={isCreatingSource || (!voiceTextInput && !isRecordingVoice && !voiceInputError)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3.5 py-2 text-xs font-medium text-[#2D261E] transition hover:border-[#BEA37B] hover:text-[#171411] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <FiRotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="submit"
                disabled={!canSubmitInput}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCreatingSource ? (
                  <>
                    <FiLoader className="h-3.5 w-3.5 animate-spin" />
                    <span>Processing Source...</span>
                  </>
                ) : (
                  <span>Start Learning</span>
                )}
              </button>
            </div>
          </form>

          {/* Saved Cognitive Learning Sessions */}
          <div className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#171411]">Learning Sessions</h3>
              <span className="text-[11px] text-[#625644]">{sessions.length} saved</span>
            </div>

            {isLoadingSessions ? (
              <LoadingSpinner label="Loading learning sessions..." />
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                No learning sessions yet. Bring any document, image, text, link, or video on the
                left to start.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                {sessions.map((s) => {
                  const isActive = workspaceTab === 'studio' && activeSession?.id === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 p-3 transition ${
                        isActive ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSession(s.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-[#171411]">{s.title}</p>
                        <p className="mt-0.5 text-[11px] capitalize text-[#625644]">
                          {s.sourceType.replace('_', ' ')} • {formatDateTime(s.updatedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteSessionTarget(s)}
                        aria-label={`Delete ${s.title}`}
                        className="rounded-lg p-1.5 text-[#625644] hover:bg-rose-500/10 hover:text-rose-800"
                      >
                        <FiTrash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Workspace Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] px-4 py-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleSwitchWorkspaceTab('studio')}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
              workspaceTab === 'studio'
                ? 'border-violet-500/60 bg-violet-600/20 text-[#171411]'
                : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
            }`}
          >
            <FiLayers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cognitive Learning Modes</span>
            <span className="rounded-full bg-[#E5D3B3] px-2 py-0.5 text-[10px] text-[#2D261E]">
              {sessions.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchWorkspaceTab('documents')}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
              workspaceTab === 'documents'
                ? 'border-violet-500/60 bg-violet-600/20 text-[#171411]'
                : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
            }`}
          >
            <FiFileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Analyzed PDF Documents</span>
            <span className="rounded-full bg-[#E5D3B3] px-2 py-0.5 text-[10px] text-[#2D261E]">
              {totalAllDocuments}
            </span>
          </button>
        </div>

        <p className="text-[11px] text-[#625644]">
          {workspaceTab === 'studio'
            ? '7 interactive AI learning modes grounded in your active source'
            : 'Structured summaries, concepts, outlines & original PDF viewer'}
        </p>
      </div>

      {/* Section 2A: Cognitive Learning Modes Workspace */}
      {workspaceTab === 'studio' && (
        <>
          {isLoadingSession ? (
            <LoadingSpinner label="Loading learning workspace..." />
          ) : sessionError ? (
            <div className="rounded-2xl border border-rose-500/30 bg-[#F8EBD5] p-6 space-y-4">
              <AlertBanner
                variant="error"
                message={sessionError}
                action={
                  failedSessionId || urlSessionParam ? (
                    <button
                      type="button"
                      onClick={() => {
                        const retryId = failedSessionId || urlSessionParam;
                        openSession(retryId, {
                          updateUrl: retryId !== urlSessionParam,
                          switchTab: true,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-900 hover:bg-rose-500/25"
                    >
                      <FiRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  ) : null
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                {sessions[0]?.id && sessions[0].id !== urlSessionParam && (
                  <button
                    type="button"
                    onClick={() => openSession(sessions[0].id, { updateUrl: true, switchTab: true })}
                    className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-violet-500"
                  >
                    Open Latest Session
                  </button>
                )}
                {urlSessionParam && (
                  <button
                    type="button"
                    onClick={() => {
                      lastTriggeredUrlSessionRef.current = '';
                      setSessionError('');
                      setSearchParams({}, { replace: true });
                    }}
                    className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3.5 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/50 hover:text-[#171411]"
                  >
                    Clear Session Parameter
                  </button>
                )}
              </div>
            </div>
          ) : !activeSession ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
                <FiLayers className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-[#171411]">No Active Learning Session</h3>
              <p className="mt-1 max-w-md text-xs text-[#625644]">
                Bring a document, image, text snippet, website, YouTube link, or MP4 video above to
                unlock Simple Explanation, Visual Learning, Analogies, Practical Examples, Revision
                Notes, Related Videos, and AI Follow-up Chat.
              </p>
              {totalAllDocuments > 0 && (
                <button
                  type="button"
                  onClick={() => handleSwitchWorkspaceTab('documents')}
                  className="mt-4 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/50 hover:text-[#171411]"
                >
                  Browse {totalAllDocuments} Analyzed PDF Document{totalAllDocuments === 1 ? '' : 's'}
                </button>
              )}
            </div>
          ) : (
            <section className="space-y-5">
              <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-800">
                        {activeSession.sourceType.replace('_', ' ')}
                      </span>
                      {activeSession.sourceUnderstanding?.subjectArea && (
                        <span className="rounded-full border border-blue-500/25 bg-blue-500/10 px-2.5 py-0.5 text-[10px] text-blue-800">
                          {activeSession.sourceUnderstanding.subjectArea}
                        </span>
                      )}
                      <span className="text-[11px] text-[#625644]">
                        {activeSession.extractedContent?.charCount?.toLocaleString() || 0} extracted
                        chars
                      </span>
                    </div>
                    <h3 className="mt-2 text-lg font-semibold text-[#171411]">{activeSession.title}</h3>
                    {activeSession.sourceUnderstanding?.summary && (
                      <p className="mt-1 text-xs leading-relaxed text-[#2D261E]">
                        {activeSession.sourceUnderstanding.summary}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setDeleteSessionTarget(activeSession)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-1.5 text-xs font-medium text-[#2D261E] hover:border-rose-500/40 hover:text-rose-900"
                  >
                    <FiTrash2 className="h-3.5 w-3.5" />
                    <span>Delete Session</span>
                  </button>
                </div>

                {activeSession.sourceMeta?.limitations?.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900">
                    <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="space-y-0.5">
                      {activeSession.sourceMeta.limitations.map((lim, idx) => (
                        <p key={idx}>{lim}</p>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7-Mode Navigation Tabs */}
                <div className="flex flex-wrap gap-2 border-t border-[#D4BE9D] pt-3">
                  {LEARNING_MODES.map((m) => {
                    const Icon = m.icon;
                    const isActive = activeMode === m.id;
                    const isCached = Boolean(activeSession.modeOutputs?.[m.id]);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setAutoSpeakSignal(null);
                          triggerModeGeneration(activeSession, m.id, false);
                        }}
                        disabled={isGeneratingMode}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                          isActive
                            ? 'border-violet-500/60 bg-violet-600/20 text-[#171411]'
                            : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                        } disabled:opacity-60`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{m.label}</span>
                        {isCached && m.id !== 'followup_chat' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-teal-400" title="Ready" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6">
                <StudioModeRenderer
                  session={activeSession}
                  activeMode={activeMode}
                  isGeneratingMode={isGeneratingMode}
                  modeError={modeError}
                  onGenerateOrRetryMode={(mode, force) => {
                    setAutoSpeakSignal(null);
                    triggerModeGeneration(activeSession, mode, force);
                  }}
                  onSendFollowup={handleSendFollowup}
                  onResetFollowup={handleResetFollowup}
                  isSendingChat={isSendingChat}
                  chatError={chatError}
                  autoSpeakSignal={autoSpeakSignal}
                  onAutoSpeakConsumed={handleAutoSpeakConsumed}
                />
              </div>
            </section>
          )}
        </>
      )}

      {/* Section 2B: Preserved PDF Document Analysis Master-Detail Workspace */}
      {workspaceTab === 'documents' && (
        <>
          {isLoadingDocs ? (
            <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-10 text-center text-xs text-[#625644]">
              Loading your analyzed documents...
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12 items-start">
              <div className="lg:col-span-4">
                <DocumentList
                  documents={documents}
                  totalAllDocuments={totalAllDocuments}
                  selectedId={selectedDocId}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  statusFilter={statusFilter}
                  onStatusFilterChange={setStatusFilter}
                  sortOrder={sortOrder}
                  onSortOrderChange={setSortOrder}
                  onRefresh={() => fetchDocuments()}
                  isRefreshing={isRefreshingDocs}
                  onSelectDocument={handleSelectDocument}
                  onReanalyze={handleReanalyzeDocument}
                  reanalyzingId={reanalyzingDocId}
                  onRequestDelete={setDeleteDocTarget}
                />
              </div>

              <div className="lg:col-span-8 min-w-0">
                <DocumentDetailView
                  documentSummary={selectedDocument}
                  onReanalyze={handleReanalyzeDocument}
                  reanalyzingId={reanalyzingDocId}
                  onRequestDelete={setDeleteDocTarget}
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* Confirm Delete Studio Session */}
      <ConfirmModal
        open={Boolean(deleteSessionTarget)}
        title="Delete Learning Session"
        message={
          deleteSessionTarget
            ? `Are you sure you want to delete "${deleteSessionTarget.title}" and its saved modes and follow-up chat?`
            : ''
        }
        confirmLabel="Delete Session"
        isProcessing={isDeletingSession}
        onConfirm={handleConfirmDeleteSession}
        onCancel={() => !isDeletingSession && setDeleteSessionTarget(null)}
      />

      {/* Confirm Delete PDF Document */}
      <ConfirmModal
        open={Boolean(deleteDocTarget)}
        title="Delete document permanently?"
        message={`This will remove "${
          deleteDocTarget?.title || deleteDocTarget?.originalFilename || 'this document'
        }", its extracted text, and its saved AI analysis. This action cannot be undone.`}
        confirmLabel="Delete Document"
        isProcessing={isDeletingDoc}
        onConfirm={handleConfirmDeleteDocument}
        onCancel={() => !isDeletingDoc && setDeleteDocTarget(null)}
      />
    </div>
  );
}
