import React, { useState } from 'react';
import {
  Play,
  UploadCloud,
  Trash2,
  Pencil,
  Check,
  X,
  Clock,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Film,
  BookOpen,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { UploadedLecture, LectureStatus } from '../../types/lectures';
import { formatLectureTime, formatFileSize } from '../../services/lecturesService';
import { Button } from '../ui/Button';

interface LectureLibraryProps {
  lectures: UploadedLecture[];
  isLoading: boolean;
  onOpenUpload: () => void;
  onSelectLecture: (lecture: UploadedLecture) => void;
  onRenameLecture: (id: string, updates: { title: string; subject: string; chapter: string }) => Promise<void>;
  onDeleteLecture: (id: string) => Promise<void>;
  onRetryLecture: (id: string) => Promise<void>;
  onOpenSampleLecture: () => void;
}

const STATUS_META: Record<
  LectureStatus,
  { labelEn: string; labelHi: string; className: string; icon: React.ReactNode }
> = {
  uploading: {
    labelEn: 'Uploading',
    labelHi: 'अपलोड हो रहा है',
    className: 'bg-[var(--marigold-light)] text-[var(--marigold-accent)] border-[var(--marigold-border)]',
    icon: <Loader2 className="w-3 h-3 animate-spin" />,
  },
  processing: {
    labelEn: 'Processing',
    labelHi: 'प्रोसेस हो रहा है',
    className: 'bg-[var(--marigold-light)] text-[var(--marigold-accent)] border-[var(--marigold-border)]',
    icon: <Loader2 className="w-3 h-3 animate-spin" />,
  },
  analysing: {
    labelEn: 'Analysing lecture',
    labelHi: 'विश्लेषण जारी',
    className: 'bg-[var(--marigold-light)] text-[var(--marigold-accent)] border-[var(--marigold-border)]',
    icon: <Loader2 className="w-3 h-3 animate-spin" />,
  },
  ready: {
    labelEn: 'Ready to study',
    labelHi: 'अध्ययन के लिए तैयार',
    className: 'bg-[var(--success-bg)] text-[var(--success-green)] border-[var(--success-green)]/30',
    icon: <CheckCircle2 className="w-3 h-3" />,
  },
  failed: {
    labelEn: 'Processing failed',
    labelHi: 'प्रोसेसिंग विफल',
    className: 'bg-[var(--correction-bg)] text-[var(--correction-red)] border-[var(--correction-red)]/30',
    icon: <AlertCircle className="w-3 h-3" />,
  },
};

function formatUploadDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const LectureLibrary: React.FC<LectureLibraryProps> = ({
  lectures,
  isLoading,
  onOpenUpload,
  onSelectLecture,
  onRenameLecture,
  onDeleteLecture,
  onRetryLecture,
  onOpenSampleLecture,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editChapter, setEditChapter] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<UploadedLecture | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const startEdit = (lec: UploadedLecture) => {
    setEditingId(lec.id);
    setEditTitle(lec.title);
    setEditSubject(lec.subject);
    setEditChapter(lec.chapter || '');
  };

  const handleSaveEdit = async (id: string) => {
    if (!editTitle.trim()) return;
    setIsSavingEdit(true);
    try {
      await onRenameLecture(id, {
        title: editTitle.trim(),
        subject: editSubject.trim() || 'General',
        chapter: editChapter.trim(),
      });
      setEditingId(null);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setIsDeleting(true);
    try {
      await onDeleteLecture(confirmDelete.id);
      setConfirmDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRetry = async (id: string) => {
    setRetryingId(id);
    try {
      await onRetryLecture(id);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[var(--paper-border)]">
        <div>
          <p className="text-[11px] font-mono-time uppercase tracking-widest text-[var(--marigold-accent)] mb-1">
            {isHindi ? 'व्यक्तिगत लेक्चर लाइब्रेरी' : 'Personal Lecture Library'}
          </p>
          <h2 className="font-serif-title text-2xl sm:text-3xl font-bold text-[var(--ink-primary)]">
            {isHindi ? 'आपके लेक्चर, आपके डाउट्स' : 'Your Lectures'}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-1 max-w-xl">
            {isHindi
              ? 'अपने खुद के वीडियो लेक्चर अपलोड करें और सही टाइमस्टैम्प के साथ सटीक AI उत्तर पाएँ।'
              : 'Upload your own class recordings to watch, track progress, and ask timestamp-aware doubts grounded strictly in each video.'}
          </p>
        </div>

        <Button
          type="button"
          variant="marigold"
          size="md"
          onClick={onOpenUpload}
          className="inline-flex items-center gap-2 shrink-0"
        >
          <UploadCloud className="w-4 h-4" />
          <span>{isHindi ? 'लेक्चर अपलोड करें' : 'Upload Lecture'}</span>
        </Button>
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-[var(--paper-elevated)]" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-3/4 bg-[var(--paper-elevated)] rounded-sm" />
                <div className="h-3 w-1/2 bg-[var(--paper-elevated)] rounded-sm" />
              </div>
            </div>
          ))}
        </div>
      ) : lectures.length === 0 ? (
        /* Empty State */
        <div className="rounded-sm border border-dashed border-[var(--paper-border-strong)] bg-[var(--paper-card)] px-6 py-14 text-center">
          <div className="w-14 h-14 mx-auto rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center mb-4">
            <Film className="w-7 h-7 text-[var(--marigold-accent)]" />
          </div>
          <h3 className="font-serif-title text-xl font-bold text-[var(--ink-primary)]">
            {isHindi ? 'अभी तक कोई लेक्चर अपलोड नहीं हुआ है' : 'Your lecture library is empty'}
          </h3>
          <p className="text-sm text-[var(--ink-muted)] mt-1.5 max-w-md mx-auto">
            {isHindi
              ? 'अपना पहला MP4 या WebM लेक्चर वीडियो अपलोड करें। PadhAI इसे ट्रांसक्राइब करके टाइमस्टैम्प आधारित पढ़ाई के लिए तैयार करेगा।'
              : 'Upload your first MP4 or WebM lecture video. PadhAI will transcribe it and prepare an interactive study workspace around its exact timeline.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              variant="marigold"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{isHindi ? 'पहला लेक्चर अपलोड करें' : 'Upload Your First Lecture'}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onOpenSampleLecture}
              className="inline-flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              <span>{isHindi ? 'डेमो कक्षा देखें' : 'Try Sample Classroom'}</span>
            </Button>
          </div>
        </div>
      ) : (
        /* Library Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {lectures.map((lec) => {
            const meta = STATUS_META[lec.status] || STATUS_META.processing;
            const hasResume = lec.last_position_seconds > 5 && lec.duration_seconds > 0;
            const pct =
              lec.duration_seconds > 0
                ? Math.min(100, Math.round((lec.last_position_seconds / lec.duration_seconds) * 100))
                : 0;
            const isEditing = editingId === lec.id;

            return (
              <article
                key={lec.id}
                className="group flex flex-col rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] hover:border-[var(--paper-border-strong)] transition-colors overflow-hidden shadow-xs"
              >
                {/* Thumbnail */}
                <button
                  type="button"
                  onClick={() => onSelectLecture(lec)}
                  className="relative aspect-video w-full bg-[#24170F] overflow-hidden cursor-pointer text-left"
                >
                  {lec.thumbnail_url ? (
                    <img
                      src={lec.thumbnail_url}
                      alt={lec.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#EBDDC8]/80 px-4 text-center">
                      {lec.status === 'processing' || lec.status === 'analysing' || lec.status === 'uploading' ? (
                        <Loader2 className="w-6 h-6 animate-spin text-[var(--gold)]" />
                      ) : lec.status === 'failed' ? (
                        <AlertCircle className="w-6 h-6 text-[#E27B6F]" />
                      ) : (
                        <Film className="w-7 h-7 text-[#D9B88C]" />
                      )}
                      <span className="text-[11px] font-mono-time">
                        {lec.processing_stage || (isHindi ? 'पूर्वावलोकन तैयार हो रहा है' : 'Preparing preview')}
                      </span>
                    </div>
                  )}

                  {/* Play overlay */}
                  {lec.stream_url && (
                    <div className="absolute inset-0 bg-[#1B120C]/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <span className="w-11 h-11 rounded-full bg-[var(--paper-card)]/95 text-[var(--ink-primary)] flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 ml-0.5 fill-current" />
                      </span>
                    </div>
                  )}

                  {/* Duration chip */}
                  {lec.duration_seconds > 0 && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-sm bg-[#1B120C]/80 text-[#FBF5EC] font-mono-time text-[10px]">
                      {formatLectureTime(lec.duration_seconds)}
                    </span>
                  )}

                  {/* Resume progress bar */}
                  {hasResume && (
                    <div className="absolute bottom-0 inset-x-0 h-1 bg-[#1B120C]/50">
                      <div
                        className="h-full bg-[#E5B44A]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </button>

                {/* Body */}
                <div className="flex-1 flex flex-col p-4 gap-3">
                  {/* Status row */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium border rounded-sm ${meta.className}`}
                    >
                      {meta.icon}
                      {isHindi ? meta.labelHi : meta.labelEn}
                    </span>
                    <span className="text-[11px] font-mono-time text-[var(--ink-muted)] truncate">
                      {lec.subject}
                    </span>
                  </div>

                  {/* Title / Inline Rename */}
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm bg-[var(--paper-bg)] border border-[var(--marigold-accent)] rounded-sm text-[var(--ink-primary)] focus:outline-none"
                        placeholder="Lecture title"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editSubject}
                          onChange={(e) => setEditSubject(e.target.value)}
                          className="w-full px-2 py-1 text-xs bg-[var(--paper-bg)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] focus:outline-none"
                          placeholder="Subject"
                        />
                        <input
                          type="text"
                          value={editChapter}
                          onChange={(e) => setEditChapter(e.target.value)}
                          className="w-full px-2 py-1 text-xs bg-[var(--paper-bg)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] focus:outline-none"
                          placeholder="Chapter"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(lec.id)}
                          disabled={isSavingEdit || !editTitle.trim()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[var(--marigold-accent)] text-[#FFFBF5] rounded-sm disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {isHindi ? 'सहेजें' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          {isHindi ? 'रद्द करें' : 'Cancel'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="font-serif-title text-base font-bold text-[var(--ink-primary)] leading-snug line-clamp-2">
                        {lec.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-muted)] mt-1">
                        {lec.chapter && <span>{lec.chapter}</span>}
                        {lec.chapter && <span>•</span>}
                        <span>{formatUploadDate(lec.created_at)}</span>
                        {lec.file_size_bytes > 0 && (
                          <>
                            <span>•</span>
                            <span className="font-mono-time">{formatFileSize(lec.file_size_bytes)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Active processing progress message */}
                  {(lec.status === 'processing' || lec.status === 'analysing') && (
                    <p className="text-[11px] text-[var(--marigold-accent)] bg-[var(--marigold-light)] border border-[var(--marigold-border)] rounded-sm px-2.5 py-1.5">
                      {lec.processing_stage}
                    </p>
                  )}

                  {/* Error detail */}
                  {lec.status === 'failed' && lec.processing_error && (
                    <p className="text-[11px] text-[var(--correction-red)] bg-[var(--correction-bg)] border border-[var(--correction-red)]/25 rounded-sm px-2.5 py-1.5 line-clamp-3">
                      {lec.processing_error}
                    </p>
                  )}

                  {/* Resume note */}
                  {hasResume && lec.status === 'ready' && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono-time text-[var(--marigold-accent)]">
                      <Clock className="w-3 h-3" />
                      <span>
                        {isHindi
                          ? `${formatLectureTime(lec.last_position_seconds)} से जारी रखें (${pct}%)`
                          : `Resume at ${formatLectureTime(lec.last_position_seconds)} (${pct}%)`}
                      </span>
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="mt-auto pt-2.5 border-t border-[var(--paper-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectLecture(lec)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        {hasResume
                          ? isHindi
                            ? 'जारी रखें'
                            : 'Continue'
                          : isHindi
                            ? 'खोलें'
                            : 'Open'}
                      </button>

                      {lec.status === 'failed' && lec.stream_url && (
                        <button
                          type="button"
                          onClick={() => handleRetry(lec.id)}
                          disabled={retryingId === lec.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-sm border border-[var(--paper-border-strong)] text-[var(--ink-primary)] hover:bg-[var(--paper-elevated)] disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className={`w-3 h-3 ${retryingId === lec.id ? 'animate-spin' : ''}`} />
                          {isHindi ? 'पुनः प्रयास' : 'Retry'}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(lec)}
                        className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] rounded-sm hover:bg-[var(--paper-elevated)] transition-colors cursor-pointer"
                        title={isHindi ? 'नाम बदलें' : 'Rename lecture'}
                        aria-label="Rename lecture"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(lec)}
                        className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--correction-red)] rounded-sm hover:bg-[var(--correction-bg)] transition-colors cursor-pointer"
                        title={isHindi ? 'हटाएँ' : 'Delete lecture'}
                        aria-label="Delete lecture"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Subtle Secondary Sample Classroom Link when library has lectures */}
      {lectures.length > 0 && (
        <div className="pt-2 flex items-center justify-between gap-4 border-t border-[var(--paper-border)] text-xs text-[var(--ink-muted)]">
          <span>
            {isHindi
              ? 'किरण प्रकाशिकी (Ray Optics) का अंतर्निर्मित डेमो लेक्चर देखना चाहते हैं?'
              : 'Want to explore the built-in Ray Optics sample classroom?'}
          </span>
          <button
            type="button"
            onClick={onOpenSampleLecture}
            className="inline-flex items-center gap-1.5 font-medium text-[var(--marigold-accent)] hover:underline cursor-pointer shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {isHindi ? 'डेमो खोलें' : 'Open sample lecture'}
          </button>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#22150D]/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => !isDeleting && setConfirmDelete(null)}
        >
          <div
            className="w-full max-w-md bg-[var(--paper-card)] border border-[var(--paper-border)] rounded-sm p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-[var(--correction-red)]" />
              </div>
              <div>
                <h4 className="font-serif-title text-lg font-bold text-[var(--ink-primary)]">
                  {isHindi ? 'यह लेक्चर हटाएँ?' : 'Delete this lecture?'}
                </h4>
                <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
                  {isHindi
                    ? `"${confirmDelete.title}", इसका वीडियो, ट्रांसक्रिप्ट और चैट इतिहास स्थायी रूप से हटा दिया जाएगा।`
                    : `"${confirmDelete.title}", its video file, analysed transcript, and chat history will be permanently removed.`}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmDelete(null)}
                disabled={isDeleting}
              >
                {isHindi ? 'रद्द करें' : 'Cancel'}
              </Button>
              <Button
                type="button"
                variant="brick"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
              >
                {isDeleting
                  ? isHindi
                    ? 'हटाया जा रहा है...'
                    : 'Deleting...'
                  : isHindi
                    ? 'हाँ, हटाएँ'
                    : 'Delete permanently'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
