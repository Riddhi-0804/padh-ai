import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  Zap,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useBandwidth } from '../../context/BandwidthContext';
import {
  VideoLecture,
  TranscriptChunk,
  PauseDoubtResult,
  UploadedLecture,
  UploadedTranscriptSegment,
  LectureChatMessage,
} from '../../types/lectures';
import { lecturesService, formatLectureTime } from '../../services/lecturesService';
import { LectureLibrary } from '../lecture/LectureLibrary';
import { LectureUploadModal } from '../lecture/LectureUploadModal';
import { UploadedLecturePlayer } from '../lecture/UploadedLecturePlayer';
import { LectureAIChat } from '../lecture/LectureAIChat';
import { LecturePlayer } from '../lecture/LecturePlayer';
import { PauseDoubtModal } from '../lecture/PauseDoubtModal';
import { MarginNotesPanel } from '../lecture/MarginNotesPanel';
import { PredictBeforePlay } from '../lecture/PredictBeforePlay';
import { Tag } from '../ui/Tag';

interface LecturesViewProps {
  onTriggerToast: (title: string, desc?: string, type?: 'info' | 'success' | 'correction') => void;
}

type ViewMode = 'library' | 'uploaded' | 'sample';

export const LecturesView: React.FC<LecturesViewProps> = ({ onTriggerToast }) => {
  const { language } = useLanguage();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { isLowBandwidth } = useBandwidth();
  const isHindi = language === 'hi';

  const [mode, setMode] = useState<ViewMode>('library');
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  // Personal Lecture Library state
  const [library, setLibrary] = useState<UploadedLecture[]>([]);
  const [isLibraryLoading, setIsLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  // Active Uploaded Lecture workspace state
  const [activeLecture, setActiveLecture] = useState<UploadedLecture | null>(null);
  const [activeSegments, setActiveSegments] = useState<UploadedTranscriptSegment[]>([]);
  const [chatMessages, setChatMessages] = useState<LectureChatMessage[]>([]);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [playerCurrentTime, setPlayerCurrentTime] = useState(0);
  const [attachedTimestamp, setAttachedTimestamp] = useState<number | null>(null);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  // Sample Classroom state (preserved)
  const [sampleVideo, setSampleVideo] = useState<VideoLecture | null>(null);
  const [sampleTranscript, setSampleTranscript] = useState<TranscriptChunk[]>([]);
  const [sampleCurrentTime, setSampleCurrentTime] = useState(120);
  const [sampleIsPlaying, setSampleIsPlaying] = useState(false);
  const [sampleDoubts, setSampleDoubts] = useState<PauseDoubtResult[]>([]);
  const [soFarSummary, setSoFarSummary] = useState('');
  const [isDoubtModalOpen, setIsDoubtModalOpen] = useState(false);
  const [isSolvingSample, setIsSolvingSample] = useState(false);
  const [showPredictPrompt, setShowPredictPrompt] = useState(false);

  const loadLibrary = useCallback(async (showLoader: boolean = false) => {
    if (showLoader) setIsLibraryLoading(true);
    setLibraryError(null);
    try {
      const items = await lecturesService.listPersonalLectures();
      setLibrary(items);
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : 'Could not load your uploaded lectures.'
      );
    } finally {
      setIsLibraryLoading(false);
    }
  }, []);

  const loadLectureDetail = useCallback(async (lectureId: string, silent: boolean = false) => {
    if (!silent) setIsDetailLoading(true);
    setChatError(null);
    try {
      const detail = await lecturesService.getLectureDetail(lectureId);
      setActiveLecture(detail.lecture);
      setActiveSegments(detail.transcript_chunks || []);
      setChatMessages(detail.chat_history || []);
      if (!silent) {
        setPlayerCurrentTime(detail.lecture.last_position_seconds || 0);
        setAttachedTimestamp(null);
      }
      setLibrary((prev) =>
        prev.map((l) => (l.id === detail.lecture.id ? detail.lecture : l))
      );
    } catch (err) {
      if (!silent) {
        setChatError(err instanceof Error ? err.message : 'Could not load lecture details.');
      }
    } finally {
      if (!silent) setIsDetailLoading(false);
    }
  }, []);

  // Initial load of personal library only once auth is ready
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setLibrary([]);
      setActiveLecture(null);
      setActiveSegments([]);
      setChatMessages([]);
      setIsLibraryLoading(false);
      return;
    }
    void loadLibrary(true);
  }, [authLoading, isAuthenticated, loadLibrary]);

  // Poll library status when authenticated and any lecture is still processing/analysing
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    const hasPending = library.some(
      (l) => l.status === 'uploading' || l.status === 'processing' || l.status === 'analysing'
    );
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void loadLibrary(false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [authLoading, isAuthenticated, library, loadLibrary]);

  // Poll active lecture workspace when opened while still processing/analysing
  useEffect(() => {
    if (mode !== 'uploaded' || !activeLecture) return;
    if (
      activeLecture.status !== 'uploading' &&
      activeLecture.status !== 'processing' &&
      activeLecture.status !== 'analysing'
    ) {
      return;
    }
    const id = activeLecture.id;
    const timer = window.setInterval(() => {
      void loadLectureDetail(id, true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mode, activeLecture, loadLectureDetail]);

  const handleOpenUploadedLecture = async (lecture: UploadedLecture) => {
    setActiveLecture(lecture);
    setActiveSegments([]);
    setChatMessages([]);
    setMode('uploaded');
    await loadLectureDetail(lecture.id, false);
  };

  const handleUploadComplete = (lecture: UploadedLecture) => {
    setLibrary((prev) => [lecture, ...prev.filter((l) => l.id !== lecture.id)]);
    onTriggerToast(
      isHindi ? 'लेक्चर अपलोड हुआ' : 'Lecture Uploaded',
      isHindi
        ? 'ट्रांसक्रिप्शन और टाइमस्टैम्प विश्लेषण शुरू हो गया है।'
        : 'Transcribing and mapping timestamps in the background.',
      'success'
    );
  };

  const handleRenameLecture = async (
    id: string,
    updates: { title: string; subject: string; chapter: string }
  ) => {
    try {
      const updated = await lecturesService.renameLecture(id, updates);
      setLibrary((prev) => prev.map((l) => (l.id === id ? updated : l)));
      if (activeLecture?.id === id) setActiveLecture(updated);
      onTriggerToast(isHindi ? 'लेक्चर अपडेट हुआ' : 'Lecture Renamed', updated.title, 'success');
    } catch (err) {
      onTriggerToast(
        isHindi ? 'अपडेट विफल' : 'Rename Failed',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
      throw err;
    }
  };

  const handleDeleteLecture = async (id: string) => {
    try {
      await lecturesService.deleteLecture(id);
      setLibrary((prev) => prev.filter((l) => l.id !== id));
      if (activeLecture?.id === id) {
        setActiveLecture(null);
        setMode('library');
      }
      onTriggerToast(
        isHindi ? 'लेक्चर हटाया गया' : 'Lecture Deleted',
        isHindi ? 'वीडियो और चैट इतिहास हटा दिए गए।' : 'Video, transcript, and chat history removed.',
        'info'
      );
    } catch (err) {
      onTriggerToast(
        isHindi ? 'हटाना विफल' : 'Delete Failed',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
      throw err;
    }
  };

  const handleRetryLecture = async (id: string) => {
    try {
      const updated = await lecturesService.retryLectureAnalysis(id);
      setLibrary((prev) => prev.map((l) => (l.id === id ? updated : l)));
      if (activeLecture?.id === id) setActiveLecture(updated);
      onTriggerToast(
        isHindi ? 'विश्लेषण पुनः शुरू हुआ' : 'Re-analysis Started',
        isHindi ? 'आपका लेक्चर फिर से प्रोसेस हो रहा है।' : 'Analysing your lecture video again.',
        'info'
      );
    } catch (err) {
      onTriggerToast(
        isHindi ? 'पुनः प्रयास विफल' : 'Retry Failed',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
    }
  };

  const handleAskDoubt = async (params: {
    question: string;
    currentTimestamp: number | null;
    allowExternal?: boolean;
    revealSpoilers?: boolean;
  }) => {
    if (!activeLecture) return;
    setIsAsking(true);
    setChatError(null);
    try {
      const res = await lecturesService.askLectureDoubt({
        lectureId: activeLecture.id,
        question: params.question,
        currentTimestamp: params.currentTimestamp,
        language,
        allowExternal: params.allowExternal,
        revealSpoilers: params.revealSpoilers,
      });
      setChatMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      if (!params.allowExternal) {
        setAttachedTimestamp(null);
      }
    } catch (err) {
      setChatError(
        err instanceof Error
          ? err.message
          : isHindi
            ? 'उत्तर प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।'
            : 'Could not reach the lecture tutor right now. Please try again.'
      );
    } finally {
      setIsAsking(false);
    }
  };

  const handleJumpToTimestamp = useCallback((seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() });
    setPlayerCurrentTime(seconds);
  }, []);

  const handleAskAboutMoment = useCallback((seconds: number) => {
    setAttachedTimestamp(Math.round(seconds));
    setTimeout(() => composerRef.current?.focus(), 50);
  }, []);

  const handleSaveChatFlashcard = (msg: LectureChatMessage) => {
    const tsLabel =
      msg.timestamp_refs && msg.timestamp_refs.length > 0
        ? formatLectureTime(msg.timestamp_refs[0].start_seconds)
        : formatLectureTime(playerCurrentTime);

    lecturesService.saveFlashcard({
      front: msg.question_for_retry || msg.understanding?.slice(0, 100) || activeLecture?.title || 'Lecture Concept',
      back: msg.lecture_explanation || msg.understanding || msg.content,
      subject: activeLecture?.subject || 'General',
      sourceTimestamp: tsLabel,
    });
    onTriggerToast(
      isHindi ? 'फ़्लैशकार्ड सहेजा गया' : 'Flashcard Created',
      isHindi
        ? `टाइमस्टैम्प [${tsLabel}] से कार्ड जोड़ा गया।`
        : `Saved active recall card from [${tsLabel}].`,
      'success'
    );
  };

  // Sample classroom helpers (preserved)
  const openSampleLecture = async () => {
    setMode('sample');
    if (!sampleVideo) {
      const data = await lecturesService.getVideo('vid_physics_rayoptics_01');
      setSampleVideo(data.video);
      setSampleTranscript(data.transcript);
      updateSampleSoFar(120, data.transcript);
    }
  };

  const updateSampleSoFar = (t: number, chunks: TranscriptChunk[]) => {
    const taught = chunks.filter((c) => c.end_time <= t);
    if (taught.length === 0) {
      setSoFarSummary('Lecture has just commenced; introductory concepts are being defined by Sir.');
    } else {
      setSoFarSummary(`Concepts taught up to this minute: ${taught.map((c) => c.section_title).join(', ')}.`);
    }
  };

  const handleSampleDoubt = async (doubtText: string) => {
    if (!sampleVideo) return;
    setIsSolvingSample(true);
    try {
      const result = await lecturesService.askPauseDoubt({
        videoId: sampleVideo.id,
        timestampSeconds: sampleCurrentTime,
        doubt: doubtText,
        language,
      });
      setSampleDoubts((prev) => [result, ...prev]);
      if (result.taught_summary) setSoFarSummary(result.taught_summary);
      setShowPredictPrompt(true);
      onTriggerToast(
        result.outcome === 'answered_later' ? 'Doubt Protected (No Spoiler)' : 'Margin Note Recorded',
        result.outcome === 'answered_later'
          ? `Sir explains this at ${result.timestamp}. Hint added to margin notes.`
          : 'Answer generated using strictly taught material.',
        result.outcome === 'answered_later' ? 'info' : 'success'
      );
    } catch (err) {
      onTriggerToast(
        'Could not solve doubt',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
    } finally {
      setIsSolvingSample(false);
    }
  };

  // -------------------------------------------------------------------------
  // Render: Personal Lecture Library
  // -------------------------------------------------------------------------
  if (mode === 'library') {
    return (
      <div className="w-full text-left space-y-5">
        {libraryError && (
          <div className="p-3.5 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-center justify-between gap-3 text-xs text-[var(--correction-red)]">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {libraryError}
            </span>
            <button
              type="button"
              onClick={() => void loadLibrary(true)}
              className="font-semibold underline cursor-pointer shrink-0"
            >
              {isHindi ? 'पुनः प्रयास' : 'Retry'}
            </button>
          </div>
        )}

        <LectureLibrary
          lectures={library}
          isLoading={isLibraryLoading}
          onOpenUpload={() => setIsUploadOpen(true)}
          onSelectLecture={handleOpenUploadedLecture}
          onRenameLecture={handleRenameLecture}
          onDeleteLecture={handleDeleteLecture}
          onRetryLecture={handleRetryLecture}
          onOpenSampleLecture={() => void openSampleLecture()}
        />

        <LectureUploadModal
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          onUploadComplete={handleUploadComplete}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Render: Uploaded Personal Lecture Workspace (Split-Screen Player + AI Chat)
  // -------------------------------------------------------------------------
  if (mode === 'uploaded' && activeLecture) {
    return (
      <div className="w-full text-left space-y-5">
        {/* Back & Lecture Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--paper-border)]">
          <div className="space-y-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMode('library');
                void loadLibrary(false);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--marigold-accent)] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isHindi ? 'मेरी लेक्चर लाइब्रेरी पर वापस जाएँ' : 'Back to Lecture Library'}
            </button>
            <h2 className="font-serif-title text-xl sm:text-2xl font-bold text-[var(--ink-primary)] truncate">
              {activeLecture.title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--ink-muted)]">
              <span>{activeLecture.subject}</span>
              {activeLecture.chapter && (
                <>
                  <span>•</span>
                  <span>{activeLecture.chapter}</span>
                </>
              )}
              {activeLecture.duration_seconds > 0 && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 font-mono-time">
                    <Clock className="w-3 h-3" />
                    {formatLectureTime(activeLecture.duration_seconds)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {activeLecture.status === 'ready' ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm bg-[var(--success-bg)] text-[var(--success-green)] border border-[var(--success-green)]/30">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isHindi ? 'अध्ययन के लिए तैयार' : 'Ready to study'}
              </span>
            ) : activeLecture.status === 'failed' ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm bg-[var(--correction-bg)] text-[var(--correction-red)] border border-[var(--correction-red)]/30">
                <AlertCircle className="w-3.5 h-3.5" />
                {isHindi ? 'विश्लेषण विफल' : 'Analysis failed'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm bg-[var(--marigold-light)] text-[var(--marigold-accent)] border border-[var(--marigold-border)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {activeLecture.status === 'analysing'
                  ? isHindi
                    ? 'विश्लेषण जारी...'
                    : 'Analysing lecture...'
                  : isHindi
                    ? 'प्रोसेस हो रहा है...'
                    : 'Processing video...'}
              </span>
            )}
          </div>
        </div>

        {/* Low-Bandwidth note if enabled */}
        {isLowBandwidth && (
          <div className="p-3 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center gap-2 text-xs text-[var(--ink-primary)]">
            <Zap className="w-4 h-4 text-[var(--marigold-accent)] shrink-0" />
            <span>
              {isHindi
                ? 'लो-डेटा मोड चालू है: आपका ट्रांसक्रिप्ट और टाइमस्टैम्प आधारित AI चैट सामान्य रूप से काम करते रहेंगे।'
                : 'Low-Data mode is active: transcript navigation and timestamp-grounded doubts stay fully available.'}
            </span>
          </div>
        )}

        {isDetailLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-[var(--ink-muted)]">
            <Loader2 className="w-6 h-6 animate-spin text-[var(--marigold-accent)]" />
            <span>{isHindi ? 'आपका लेक्चर खुल रहा है...' : 'Opening your lecture workspace...'}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Real Uploaded Video Player + Transcript */}
            <div className="lg:col-span-7">
              <UploadedLecturePlayer
                lecture={activeLecture}
                segments={activeSegments}
                seekRequest={seekRequest}
                onTimeUpdate={setPlayerCurrentTime}
                onAskAboutMoment={handleAskAboutMoment}
              />
            </div>

            {/* Right: Grounded Timestamp-Aware AI Tutor Chat */}
            <div className="lg:col-span-5">
              <LectureAIChat
                lecture={activeLecture}
                messages={chatMessages}
                attachedTimestamp={attachedTimestamp}
                onClearAttachedTimestamp={() => setAttachedTimestamp(null)}
                onJumpToTimestamp={handleJumpToTimestamp}
                onAskDoubt={handleAskDoubt}
                onRetryAnalysis={() => handleRetryLecture(activeLecture.id)}
                onSaveFlashcard={handleSaveChatFlashcard}
                isAsking={isAsking}
                errorMessage={chatError}
                onDismissError={() => setChatError(null)}
                composerRef={composerRef}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Render: Sample Classroom Lecture (preserved interactive demo)
  // -------------------------------------------------------------------------
  if (!sampleVideo) {
    return <div className="p-8 text-center text-xs font-mono-time">Loading sample lecture...</div>;
  }

  return (
    <div className="w-full text-left space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => setMode('library')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--marigold-accent)] hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {isHindi ? 'मेरी लेक्चर लाइब्रेरी पर वापस जाएँ' : 'Back to Lecture Library'}
          </button>
          <div className="flex items-center gap-2 mb-1">
            <Tag variant="marigold">SAMPLE CLASSROOM</Tag>
            <span className="text-xs font-mono-time text-[var(--ink-muted)]">
              {sampleVideo.subject} • {sampleVideo.chapter}
            </span>
          </div>
          <h2 className="font-serif-title text-2xl font-bold text-[var(--ink-primary)]">
            {sampleVideo.title}
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Faculty: {sampleVideo.teacher_name} • Duration: 07:00
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono-time text-[var(--marigold-accent)] bg-[var(--marigold-light)] border border-[var(--marigold-border)] px-3 py-1.5 rounded-sm">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Zero-Spoiler Lookahead Guard Active</span>
        </div>
      </div>

      {isLowBandwidth && (
        <div className="p-3.5 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center gap-2 text-xs text-[var(--ink-primary)]">
          <Zap className="w-4 h-4 text-[var(--marigold-accent)] shrink-0" />
          <span>
            <strong>Low-Bandwidth (2G Text-First) Mode Active:</strong> Audio, synchronized transcript timestamps, and pause-point doubts remain available.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex flex-col gap-4">
          <LecturePlayer
            video={sampleVideo}
            transcript={sampleTranscript}
            currentTime={sampleCurrentTime}
            isPlaying={sampleIsPlaying}
            onTimeChange={(newTime) => {
              setSampleCurrentTime(newTime);
              updateSampleSoFar(newTime, sampleTranscript);
            }}
            onTogglePlay={() => {
              if (sampleIsPlaying) {
                setSampleIsPlaying(false);
                setShowPredictPrompt(true);
              } else {
                setSampleIsPlaying(true);
                setShowPredictPrompt(false);
              }
            }}
            onOpenDoubtModal={() => setIsDoubtModalOpen(true)}
          />

          {showPredictPrompt && !sampleIsPlaying && (
            <PredictBeforePlay
              currentTime={sampleCurrentTime}
              onConfirmResume={() => {
                setSampleIsPlaying(true);
                setShowPredictPrompt(false);
              }}
            />
          )}
        </div>

        <div className="lg:col-span-5 w-full">
          <MarginNotesPanel
            doubts={sampleDoubts}
            soFarSummary={soFarSummary}
            onMakeFlashcard={(doubt) => {
              lecturesService.saveFlashcard({
                front: doubt.hint || doubt.answer?.slice(0, 100) || 'Ray Optics Pause Point',
                back: doubt.answer || doubt.hint || 'Refraction Formula Review',
                subject: sampleVideo.subject || 'Physics',
                sourceTimestamp: doubt.timestamp_formatted,
              });
              onTriggerToast(
                'Flashcard Created',
                `Saved active recall card from timestamp [${doubt.timestamp_formatted}].`,
                'success'
              );
            }}
            onRevealAnyway={(doubtId) => {
              setSampleDoubts((prev) =>
                prev.map((d) =>
                  d.doubt_id === doubtId
                    ? {
                        ...d,
                        revealed_anyway: true,
                        answer:
                          language === 'hi'
                            ? `**[स्पॉइलर रिवील किया गया]:**\nलेंस मेकर सूत्र: \`1/f = (n₂₁ - 1) × [1/R₁ - 1/R₂]\`\n(ध्यान दें: यह व्युत्पत्ति 04:45 पर विस्तृत रूप से आएगी)।`
                            : `**[Revealed early upon student request]:**\nLens Maker's Formula: \`1/f = (n21 - 1) * [1/R1 - 1/R2]\`\n(Note: Sir derives this step-by-step at 04:45).`,
                      }
                    : d
                )
              );
              onTriggerToast('Spoiler Revealed', 'Full formula displayed from future timestamp.', 'correction');
            }}
          />
        </div>
      </div>

      <PauseDoubtModal
        isOpen={isDoubtModalOpen}
        onClose={() => setIsDoubtModalOpen(false)}
        timestampSeconds={sampleCurrentTime}
        onSubmitDoubt={handleSampleDoubt}
        isLoading={isSolvingSample}
      />
    </div>
  );
};
