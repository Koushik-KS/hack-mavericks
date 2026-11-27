/**
 * Extracts clean, speakable plain text from each Cognitive Learning Studio mode output.
 */
export function buildModeSpeechText(mode, output) {
  if (!output || typeof output !== 'object') return '';

  const parts = [];

  if (mode === 'simple_explanation') {
    if (output.overview) parts.push(`Overview. ${output.overview}`);
    for (const sec of output.sections || []) {
      if (sec.heading) parts.push(`${sec.heading}.`);
      if (sec.content) parts.push(sec.content);
      if (Array.isArray(sec.technicalTerms) && sec.technicalTerms.length > 0) {
        const termsText = sec.technicalTerms
          .map((t) => `${t.term}: ${t.simpleMeaning}`)
          .join('. ');
        parts.push(`Key terms. ${termsText}.`);
      }
    }
    if (output.keyTakeaway) parts.push(`Key takeaway. ${output.keyTakeaway}`);
  } else if (mode === 'visual_learning') {
    if (output.diagramTitle) parts.push(`${output.diagramTitle}.`);
    if (output.caption) parts.push(output.caption);
    if (Array.isArray(output.visualSummarySteps) && output.visualSummarySteps.length > 0) {
      parts.push('Visual flow breakdown.');
      for (const step of output.visualSummarySteps) {
        parts.push(
          `Step ${step.stepNumber || ''}: ${step.title || ''}. ${step.description || ''}`
        );
      }
    } else if (Array.isArray(output.nodes) && output.nodes.length > 0) {
      parts.push('Key concepts in the diagram.');
      for (const node of output.nodes) {
        parts.push(`${node.label || ''}. ${node.detail || ''}`);
      }
    }
  } else if (mode === 'analogies') {
    for (const item of output.analogies || []) {
      parts.push(
        `Concept: ${item.concept}. Analogy: ${item.analogyTitle}. ${item.comparison}.`
      );
      if (item.mappingBreakdown) {
        parts.push(`Concept mapping. ${item.mappingBreakdown}.`);
      }
      if (item.limitations) {
        parts.push(`Limitation. ${item.limitations}.`);
      }
    }
  } else if (mode === 'practical_examples') {
    for (const ex of output.examples || []) {
      parts.push(`${ex.title}. ${ex.scenario}.`);
      if (Array.isArray(ex.stepByStepWalkthrough) && ex.stepByStepWalkthrough.length > 0) {
        parts.push(`Walkthrough: ${ex.stepByStepWalkthrough.join('. ')}.`);
      }
      if (ex.keyLesson) {
        parts.push(`Takeaway: ${ex.keyLesson}.`);
      }
    }
  } else if (mode === 'revision_notes') {
    if (output.topicSummary) parts.push(`Topic summary. ${output.topicSummary}`);
    if (Array.isArray(output.importantConcepts) && output.importantConcepts.length > 0) {
      parts.push(
        `Important concepts. ${output.importantConcepts
          .map((c) => `${c.concept}: ${c.explanation}`)
          .join('. ')}.`
      );
    }
    if (Array.isArray(output.definitions) && output.definitions.length > 0) {
      parts.push(
        `Key definitions. ${output.definitions
          .map((d) => `${d.term}: ${d.definition}`)
          .join('. ')}.`
      );
    }
    if (Array.isArray(output.formulasOrRules) && output.formulasOrRules.length > 0) {
      parts.push(
        `Formulas and rules. ${output.formulasOrRules
          .map((f) => `${f.label}: ${f.expression}. ${f.whenToUse || ''}`)
          .join('. ')}.`
      );
    }
    if (Array.isArray(output.quickRevisionBullets) && output.quickRevisionBullets.length > 0) {
      parts.push(`Revision points. ${output.quickRevisionBullets.join('. ')}.`);
    }
  } else if (mode === 'related_videos') {
    if (output.topicFocus) parts.push(`Related educational videos for ${output.topicFocus}.`);
    if (output.limitationNote) parts.push(output.limitationNote);
    if (Array.isArray(output.videos) && output.videos.length > 0) {
      parts.push(
        output.videos.map((v) => `${v.title} by ${v.channel || 'YouTube'}`).join('. ')
      );
    } else if (Array.isArray(output.fallbackSearchLinks) && output.fallbackSearchLinks.length > 0) {
      parts.push(
        `Suggested searches: ${output.fallbackSearchLinks.map((l) => l.query).join(', ')}.`
      );
    }
  }

  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits long text into sentence-aware chunks so browser speech synthesis
 * remains reliable across long educational explanations.
 */
export function splitSpeechChunks(text = '', maxLen = 220) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const sentences = clean.match(/[^.!?]+(?:[.!?]+|$)/g) || [clean];
  const chunks = [];
  let buffer = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length > maxLen) {
      if (buffer) {
        chunks.push(buffer.trim());
        buffer = '';
      }
      const words = sentence.split(' ');
      let wordBuf = '';
      for (const word of words) {
        if (wordBuf && wordBuf.length + 1 + word.length > maxLen) {
          chunks.push(wordBuf.trim());
          wordBuf = word;
        } else {
          wordBuf = wordBuf ? `${wordBuf} ${word}` : word;
        }
      }
      if (wordBuf) chunks.push(wordBuf.trim());
      continue;
    }

    if (buffer && buffer.length + 1 + sentence.length > maxLen) {
      chunks.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    }
  }

  if (buffer.trim()) {
    chunks.push(buffer.trim());
  }

  return chunks;
}

export function isSpeechSynthesisSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function mapSpeechRecognitionError(code = '') {
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return 'Microphone permission was denied. Allow mic access in your browser to use voice input.';
  }
  if (code === 'audio-capture') {
    return 'No working microphone was detected on this device.';
  }
  if (code === 'no-speech') {
    return 'No speech detected. Click the microphone button and speak clearly.';
  }
  return 'Voice transcription stopped due to a browser speech recognition error.';
}

/**
 * Starts a browser SpeechRecognition session, streaming combined base + recognized
 * transcript updates without auto-submitting.
 */
export function startVoiceRecognitionSession({
  existingText = '',
  maxLength = 4000,
  onTranscript,
  onError,
  onEnd,
}) {
  const SpeechRec = getSpeechRecognitionConstructor();
  if (!SpeechRec) {
    throw new Error('Speech recognition is not supported in this browser. Try Chrome or Edge.');
  }

  const recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

  const baseText = String(existingText || '').trim();

  recognition.onresult = (event) => {
    let finalText = '';
    let interimText = '';
    for (let i = 0; i < event.results.length; i += 1) {
      const transcript = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText += transcript;
      } else {
        interimText += transcript;
      }
    }
    const combinedVoice = `${finalText}${interimText}`.trim();
    const nextValue = [baseText, combinedVoice].filter(Boolean).join(' ').slice(0, maxLength);
    onTranscript?.(nextValue);
  };

  recognition.onerror = (event) => {
    const code = event?.error || '';
    if (code === 'aborted') return;
    onError?.(mapSpeechRecognitionError(code));
  };

  recognition.onend = () => {
    onEnd?.(recognition);
  };

  recognition.start();
  return recognition;
}

export function stopVoiceRecognitionSession(recognition) {
  if (!recognition) return;
  try {
    recognition.stop();
  } catch {
    // Ignore already-stopped recognition instance
  }
}
