import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Clock,
  Play,
  Loader2,
  AlertCircle,
  Sparkles,
  BookOpen,
  X,
  RotateCcw,
  BookmarkPlus,
  Eye,
  Compass,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  UploadedLecture,
  LectureChatMessage,
  TimestampRef,
} from '../../types/lectures';
import { formatLectureTime } from '../../services/lecturesService';

interface LectureAIChatProps {
  lecture: UploadedLecture;
  messages: LectureChatMessage[];
  attachedTimestamp: number | null;
  onClearAttachedTimestamp: () => void;
  onJumpToTimestamp: (seconds: number) => void;
  onAskDoubt: (params: {
    question: string;
    currentTimestamp: number | null;
    allowExternal?: boolean;
    revealSpoilers?: boolean;
  }) => Promise<void>;
  onRetryAnalysis: () => Promise<void>;
  onSaveFlashcard: (msg: LectureChatMessage) => void;
  isAsking: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export const LectureAIChat: React.FC<LectureAIChatProps> = ({
  lecture,
  messages,
  attachedTimestamp,
  onClearAttachedTimestamp,
  onJumpToTimestamp,
  onAskDoubt,
  onRetryAnalysis,
  onSaveFlashcard,
  isAsking,
  errorMessage,
  onDismissError,
  composerRef,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const [input, setInput] = useState('');
  const [isRetrying, setIsRetrying] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isAsking]);

  const isReady = lecture.status === 'ready';
  const isProcessing =
    lecture.status === 'uploading' ||
    lecture.status === 'processing' ||
    lecture.status === 'analysing';

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !isReady || isAsking) return;
    setInput('');
    await onAskDoubt({
      question: trimmed,
      currentTimestamp: attachedTimestamp,
    });
  };

  const handleSuggestedClick = async (q: string) => {
    if (!isReady || isAsking) return;
    await onAskDoubt({
      question: q,
      currentTimestamp: attachedTimestamp,
    });
  };

  const handleRetryClick = async () => {
    setIsRetrying(true);
    try {
      await onRetryAnalysis();
    } finally {
      setIsRetrying(false);
    }
  };

  const renderTimestampButtons = (refs: TimestampRef[]) => {
    if (!refs || refs.length === 0) return null;
    return (
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--marigold-accent)]">
          {isHindi ? 'यह हिस्सा देखें' : 'Watch this part'}
        </p>
        <div className="space-y-1.5">
          {refs.map((ref, idx) => (
            <button
              key={`${ref.start_seconds}-${idx}`}
              type="button"
              onClick={() => onJumpToTimestamp(ref.start_seconds)}
              className="w-full text-left p-2.5 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] hover:border-[var(--marigold-accent)] transition-colors cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono-time font-semibold text-[var(--marigold-accent)]">
                  <Play className="w-3 h-3 fill-current" />
                  {formatLectureTime(ref.start_seconds)}–{formatLectureTime(ref.end_seconds)}
                </span>
                <span className="text-[11px] text-[var(--ink-primary)] font-medium truncate">
                  {ref.label}
                </span>
              </div>
              {ref.quote && (
                <p className="text-[11px] text-[var(--ink-muted)] mt-1 italic line-clamp-2">
                  "{ref.quote}"
                </p>
              )}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-[480px] lg:max-h-[calc(100vh-140px)] rounded-sm border border-[var(--paper-border-strong)] bg-[var(--paper-card)] shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[var(--paper-border)] bg-[var(--paper-bg)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center shrink-0">
            <BookOpen className="w-3.5 h-3.5 text-[var(--marigold-accent)]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-serif-title font-bold text-[var(--ink-primary)] truncate">
              {isHindi ? 'लेक्चर AI ट्यूटर' : 'Lecture Tutor'}
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)] truncate">
              {isHindi ? 'केवल इस अपलोड वीडियो पर आधारित उत्तर' : 'Strictly grounded in your uploaded video'}
            </p>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Readiness Gate: Processing */}
        {isProcessing && (
          <div className="p-4 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--marigold-accent)]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{isHindi ? 'लेक्चर का विश्लेषण चल रहा है' : 'Analysing your lecture'}</span>
            </div>
            <p className="text-xs text-[var(--ink-primary)] leading-relaxed">
              {lecture.processing_stage ||
                (isHindi
                  ? 'ऑडियो और टाइमस्टैम्प तैयार किए जा रहे हैं...'
                  : 'Extracting audio, transcribing, and mapping timestamps...')}
            </p>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {isHindi
                ? 'आप अभी वीडियो देख सकते हैं। विश्लेषण पूरा होते ही डाउट पूछना चालू हो जाएगा।'
                : 'You can start watching right now. Grounded doubt solving unlocks automatically as soon as analysis completes.'}
            </p>
          </div>
        )}

        {/* Readiness Gate: Failed */}
        {lecture.status === 'failed' && (
          <div className="p-4 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 space-y-3">
            <div className="flex items-start gap-2 text-xs text-[var(--correction-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {isHindi ? 'लेक्चर विश्लेषण विफल रहा' : 'Lecture analysis could not finish'}
                </p>
                <p className="mt-1 leading-relaxed">
                  {lecture.processing_error ||
                    (isHindi ? 'कृपया पुनः प्रयास करें।' : 'Please retry analysis or upload another video.')}
                </p>
              </div>
            </div>
            {lecture.stream_url && (
              <button
                type="button"
                onClick={handleRetryClick}
                disabled={isRetrying}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                {isHindi ? 'विश्लेषण पुनः शुरू करें' : 'Retry Analysis'}
              </button>
            )}
          </div>
        )}

        {/* Suggested questions when ready and chat is empty */}
        {isReady && messages.length === 0 && (
          <div className="space-y-3.5 py-2">
            <div className="text-center space-y-1">
              <div className="w-10 h-10 mx-auto rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-[var(--marigold-accent)]" />
              </div>
              <p className="text-sm font-serif-title font-bold text-[var(--ink-primary)]">
                {isHindi ? 'इस लेक्चर से कुछ भी पूछें' : 'Ask anything about this lecture'}
              </p>
              <p className="text-xs text-[var(--ink-muted)] max-w-xs mx-auto">
                {isHindi
                  ? 'मैं केवल वीडियो में पढ़ाई गई बातों और सटीक टाइमस्टैम्प के आधार पर उत्तर दूँगा।'
                  : 'Answers come strictly from what is taught here, with clickable timestamps to jump right back.'}
              </p>
            </div>

            {lecture.suggested_questions && lecture.suggested_questions.length > 0 && (
              <div className="space-y-1.5 pt-2">
                <p className="text-[11px] font-mono-time uppercase tracking-wider text-[var(--ink-muted)]">
                  {isHindi ? 'सुझाए गए सवाल' : 'Try asking'}
                </p>
                {lecture.suggested_questions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSuggestedClick(q)}
                    disabled={isAsking}
                    className="w-full text-left px-3 py-2 text-xs text-[var(--ink-primary)] bg-[var(--paper-bg)] border border-[var(--paper-border)] hover:border-[var(--marigold-accent)] hover:bg-[var(--marigold-light)]/50 rounded-sm transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Chat Messages */}
        {messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex flex-col items-end gap-1">
                {msg.attached_timestamp !== null && msg.attached_timestamp !== undefined && (
                  <button
                    type="button"
                    onClick={() => onJumpToTimestamp(msg.attached_timestamp!)}
                    className="inline-flex items-center gap-1 text-[10px] font-mono-time text-[var(--marigold-accent)] hover:underline cursor-pointer"
                  >
                    <Clock className="w-2.5 h-2.5" />
                    {isHindi ? 'समय' : 'At'} {formatLectureTime(msg.attached_timestamp)}
                  </button>
                )}
                <div className="max-w-[88%] px-3.5 py-2.5 rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] text-xs leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </div>
              </div>
            );
          }

          // Assistant message
          const isOutside = msg.coverage === 'outside_lecture' && !msg.is_external_answer;
          const isPartial = msg.coverage === 'partial';
          const isSpoiler = Boolean(msg.spoiler_warning && msg.future_timestamp_seconds !== null && msg.future_timestamp_seconds !== undefined);

          return (
            <div key={msg.id} className="flex flex-col items-start">
              <div className="w-full max-w-[96%] rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)] p-3.5 space-y-3 text-xs text-[var(--ink-primary)] leading-relaxed">
                {/* Coverage badge line */}
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--paper-border)]">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-time uppercase tracking-wider font-semibold text-[var(--marigold-accent)]">
                    <Compass className="w-3 h-3" />
                    {msg.is_external_answer
                      ? isHindi
                        ? 'अलग से दी गई व्याख्या (लेक्चर के बाहर)'
                        : 'Separate explanation (outside lecture)'
                      : isOutside
                        ? isHindi
                          ? 'लेक्चर की सामग्री से बाहर'
                          : 'Outside uploaded lecture'
                        : isPartial
                          ? isHindi
                            ? 'आंशिक रूप से शामिल'
                            : 'Partially covered'
                          : isSpoiler
                            ? isHindi
                              ? 'आगे के हिस्से से जुड़ा'
                              : 'Covered later in lecture'
                            : isHindi
                              ? 'आपके लेक्चर से सत्यापित'
                              : 'Grounded in lecture'}
                  </span>

                  {!isOutside && !isSpoiler && (
                    <button
                      type="button"
                      onClick={() => onSaveFlashcard(msg)}
                      className="inline-flex items-center gap-1 text-[10px] text-[var(--ink-muted)] hover:text-[var(--marigold-accent)] transition-colors cursor-pointer"
                      title={isHindi ? 'फ़्लैशकार्ड बनाएँ' : 'Save as flashcard'}
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      {isHindi ? 'कार्ड' : 'Flashcard'}
                    </button>
                  )}
                </div>

                {/* Case C: Outside Lecture Refusal */}
                {isOutside && (
                  <div className="space-y-2.5">
                    <p className="font-medium text-[var(--ink-primary)]">
                      {isHindi
                        ? 'यह सवाल आपके अपलोड किए गए लेक्चर की सामग्री के बाहर है।'
                        : 'This doubt is outside the content covered in your uploaded lecture.'}
                    </p>
                    <p className="text-[var(--ink-muted)]">
                      {isHindi
                        ? 'क्या आप चाहते हैं कि मैं इसे अलग से समझाऊँ?'
                        : 'Would you like me to explain this separately?'}
                    </p>
                    {msg.can_explain_externally && msg.question_for_retry && (
                      <button
                        type="button"
                        disabled={isAsking}
                        onClick={() =>
                          onAskDoubt({
                            question: msg.question_for_retry!,
                            currentTimestamp: null,
                            allowExternal: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-sm bg-[var(--marigold-accent)] text-[#FFFBF5] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {isHindi ? 'हाँ, अलग से समझाएँ' : 'Explain separately'}
                      </button>
                    )}
                  </div>
                )}

                {/* External opt-in explanation */}
                {msg.is_external_answer && (
                  <div className="space-y-2">
                    <p className="whitespace-pre-wrap text-[var(--ink-primary)]">
                      {msg.external_explanation || msg.content}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)] italic">
                      {isHindi
                        ? 'नोट: यह जानकारी आपके अपलोड वीडियो के बाहर से सामान्य व्याख्या है।'
                        : 'Note: This explanation comes from general subject knowledge outside your uploaded video.'}
                    </p>
                  </div>
                )}

                {/* Structured Case A / B / Spoiler Answer */}
                {!isOutside && !msg.is_external_answer && (
                  <div className="space-y-3">
                    {msg.understanding && (
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                          {isHindi ? 'संकल्पना को समझें' : 'Understanding the concept'}
                        </p>
                        <p className="whitespace-pre-wrap">{msg.understanding}</p>
                      </div>
                    )}

                    {msg.lecture_explanation && (
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                          {isHindi ? 'आपके लेक्चर में क्या कहा गया है' : 'What your lecture says'}
                        </p>
                        <p className="whitespace-pre-wrap">{msg.lecture_explanation}</p>
                      </div>
                    )}

                    {isPartial && msg.missing_context && (
                      <div className="p-2.5 rounded-sm bg-[var(--paper-card)] border border-[var(--paper-border-strong)] space-y-1">
                        <p className="text-[11px] font-semibold text-[var(--ink-primary)]">
                          {isHindi ? 'लेक्चर में क्या नहीं है' : 'Not covered in your lecture'}
                        </p>
                        <p className="text-[var(--ink-muted)] whitespace-pre-wrap">{msg.missing_context}</p>
                      </div>
                    )}

                    {msg.timestamp_refs && msg.timestamp_refs.length > 0 &&
                      renderTimestampButtons(msg.timestamp_refs)}

                    {isSpoiler && msg.question_for_retry && (
                      <button
                        type="button"
                        disabled={isAsking}
                        onClick={() =>
                          onAskDoubt({
                            question: msg.question_for_retry!,
                            currentTimestamp: msg.attached_timestamp,
                            revealSpoilers: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-[var(--paper-border-strong)] text-[var(--ink-primary)] hover:bg-[var(--paper-elevated)] disabled:opacity-50 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {isHindi ? 'उत्तर अभी दिखाएँ' : 'Reveal answer anyway'}
                      </button>
                    )}

                    {isPartial && msg.can_explain_externally && msg.question_for_retry && (
                      <button
                        type="button"
                        disabled={isAsking}
                        onClick={() =>
                          onAskDoubt({
                            question: msg.question_for_retry!,
                            currentTimestamp: null,
                            allowExternal: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-[var(--marigold-border)] bg-[var(--marigold-light)] text-[var(--marigold-accent)] hover:border-[var(--marigold-accent)] disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {isHindi ? 'बाकी हिस्सा अलग से समझाएँ' : 'Explain missing part separately'}
                      </button>
                    )}

                    {msg.follow_up_prompt && (
                      <p className="text-[11px] text-[var(--ink-muted)] pt-1 border-t border-[var(--paper-border)]">
                        {msg.follow_up_prompt}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Loading bubble */}
        {isAsking && (
          <div className="flex items-center gap-2 px-3.5 py-3 rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)] text-xs text-[var(--ink-muted)] max-w-[85%]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--marigold-accent)] shrink-0" />
            <span>
              {isHindi ? 'आपके लेक्चर के ट्रांसक्रिप्ट में खोज रहे हैं...' : 'Checking your lecture timeline...'}
            </span>
          </div>
        )}

        {/* Error banner */}
        {errorMessage && (
          <div className="p-3 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-start justify-between gap-2 text-xs text-[var(--correction-red)]">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              className="p-0.5 hover:opacity-75 cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-[var(--paper-border)] bg-[var(--paper-bg)] space-y-2"
      >
        {attachedTimestamp !== null && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] text-[11px] text-[var(--marigold-accent)]">
            <span className="inline-flex items-center gap-1.5 font-mono-time font-medium">
              <Clock className="w-3 h-3" />
              {isHindi
                ? `${formatLectureTime(attachedTimestamp)} से संदर्भ जुड़ा है`
                : `Context attached: ${formatLectureTime(attachedTimestamp)}`}
            </span>
            <button
              type="button"
              onClick={onClearAttachedTimestamp}
              className="p-0.5 hover:opacity-70 cursor-pointer"
              aria-label="Remove timestamp context"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          <textarea
            ref={composerRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            disabled={!isReady || isAsking}
            rows={2}
            placeholder={
              !isReady
                ? isHindi
                  ? 'विश्लेषण पूरा होने पर आप यहाँ सवाल पूछ सकते हैं...'
                  : 'Doubt solving unlocks once analysis finishes...'
                : isHindi
                  ? 'इस लेक्चर से अपना डाउट लिखें...'
                  : 'Ask a doubt about this lecture...'
            }
            className="flex-1 resize-none px-3 py-2 text-xs bg-[var(--paper-card)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--marigold-accent)] disabled:opacity-55"
          />
          <button
            type="submit"
            disabled={!isReady || isAsking || !input.trim()}
            aria-label="Send question"
            className="h-[38px] px-3.5 rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity flex items-center justify-center shrink-0 cursor-pointer"
          >
            {isAsking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </form>
    </div>
  );
};
