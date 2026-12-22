import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  UploadCloud,
  Film,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { UploadedLecture } from '../../types/lectures';
import { formatFileSize, lecturesService } from '../../services/lecturesService';
import { Button } from '../ui/Button';

const MAX_SIZE_BYTES = 200 * 1024 * 1024;
const ACCEPTED_EXT = ['.mp4', '.webm', '.mov', '.m4v'];

interface LectureUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadComplete: (lecture: UploadedLecture) => void;
}

export const LectureUploadModal: React.FC<LectureUploadModalProps> = ({
  isOpen,
  onClose,
  onUploadComplete,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [chapter, setChapter] = useState('');

  const [stage, setStage] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setTitle('');
    setSubject('');
    setChapter('');
    setStage('idle');
    setProgress(0);
    setUploadedBytes(0);
    setErrorMessage(null);
    setIsDragging(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (stage === 'uploading') return;
    resetForm();
    onClose();
  };

  const applyFile = (file: File) => {
    setErrorMessage(null);
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ACCEPTED_EXT.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      setErrorMessage(
        isHindi
          ? 'कृपया MP4, WebM, MOV, या M4V वीडियो फ़ाइल चुनें।'
          : 'Unsupported file format. Please select an MP4, WebM, MOV, or M4V video.'
      );
      return;
    }
    if (file.size === 0) {
      setErrorMessage(isHindi ? 'यह फ़ाइल खाली है।' : 'The selected file is empty.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setErrorMessage(
        isHindi
          ? 'फ़ाइल का आकार 200 MB से अधिक है। कृपया छोटा वीडियो अपलोड करें।'
          : 'Video exceeds the 200 MB upload limit. Please choose a smaller file.'
      );
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setStage('idle');

    if (!title.trim()) {
      const cleanTitle = file.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      setTitle(cleanTitle.slice(0, 120));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) applyFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stage === 'uploading') return;

    const cleanTitle = title.trim();
    if (!selectedFile) {
      setErrorMessage(isHindi ? 'कृपया पहले एक वीडियो फ़ाइल चुनें।' : 'Please select a lecture video to upload.');
      return;
    }
    if (!cleanTitle) {
      setErrorMessage(isHindi ? 'कृपया लेक्चर का शीर्षक लिखें।' : 'Please enter a title for this lecture.');
      return;
    }

    setErrorMessage(null);
    setStage('uploading');
    setProgress(0);
    setUploadedBytes(0);

    try {
      const draft = await lecturesService.createLectureDraft({
        title: cleanTitle,
        subject: subject.trim() || 'General',
        chapter: chapter.trim(),
      });

      const queuedLecture = await lecturesService.uploadLectureFile(
        draft.id,
        selectedFile,
        (pct, loaded) => {
          setProgress(pct);
          setUploadedBytes(loaded);
        }
      );

      setStage('done');
      onUploadComplete(queuedLecture);
      setTimeout(() => {
        resetForm();
        onClose();
      }, 900);
    } catch (err) {
      setStage('error');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : isHindi
            ? 'वीडियो अपलोड विफल रहा। कृपया पुनः प्रयास करें।'
            : 'Upload failed. Please try again.'
      );
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#22150D]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-lecture-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[var(--paper-card)] border border-[var(--paper-border)] rounded-sm shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[var(--paper-border)]">
          <div>
            <h3
              id="upload-lecture-title"
              className="font-serif-title text-xl font-bold text-[var(--ink-primary)]"
            >
              {isHindi ? 'अपना लेक्चर वीडियो अपलोड करें' : 'Upload a Personal Lecture'}
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {isHindi
                ? 'PadhAI आपके वीडियो को समझकर टाइमस्टैम्प के साथ आपकी लाइब्रेरी में जोड़ देगा।'
                : 'Your video will be transcribed and indexed with timestamps so you can ask grounded doubts.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={stage === 'uploading'}
            className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] rounded-sm hover:bg-[var(--paper-elevated)] disabled:opacity-40 transition-colors cursor-pointer"
            aria-label="Close upload dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Dropzone or Video Preview */}
          {!selectedFile ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center text-center px-6 py-10 rounded-sm border-2 border-dashed transition-colors cursor-pointer ${
                isDragging
                  ? 'border-[var(--marigold-accent)] bg-[var(--marigold-light)]'
                  : 'border-[var(--paper-border-strong)] bg-[var(--paper-bg)] hover:border-[var(--marigold-accent)] hover:bg-[var(--paper-elevated)]'
              }`}
            >
              <div className="w-12 h-12 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center mb-3">
                <UploadCloud className="w-6 h-6 text-[var(--marigold-accent)]" />
              </div>
              <p className="text-sm font-semibold text-[var(--ink-primary)]">
                {isHindi ? 'वीडियो यहाँ ड्रैग करें या डिवाइस से चुनें' : 'Drag & drop your lecture video, or browse'}
              </p>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                MP4, WebM, MOV, M4V • {isHindi ? 'अधिकतम 200 MB' : 'Up to 200 MB'}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) applyFile(file);
                }}
              />
            </div>
          ) : (
            <div className="rounded-sm overflow-hidden border border-[var(--paper-border)] bg-[var(--paper-bg)]">
              {previewUrl && (
                <video
                  src={previewUrl}
                  controls
                  preload="metadata"
                  className="w-full max-h-60 bg-[#1B120C] object-contain"
                />
              )}
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-[var(--paper-border)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Film className="w-4 h-4 text-[var(--marigold-accent)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--ink-primary)] truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-[11px] font-mono-time text-[var(--ink-muted)]">
                      {formatFileSize(selectedFile.size)}
                    </p>
                  </div>
                </div>
                {stage !== 'uploading' && stage !== 'done' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (previewUrl) URL.revokeObjectURL(previewUrl);
                      setSelectedFile(null);
                      setPreviewUrl(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="inline-flex items-center gap-1 text-xs text-[var(--correction-red)] hover:underline cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isHindi ? 'हटाएँ' : 'Remove'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Metadata Inputs */}
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-primary)] mb-1">
                {isHindi ? 'लेक्चर का शीर्षक *' : 'Lecture Title *'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={stage === 'uploading' || stage === 'done'}
                placeholder={isHindi ? 'जैसे: गोलीय पृष्ठों पर अपवर्तन' : 'e.g., Refraction at Spherical Surfaces'}
                maxLength={140}
                className="w-full px-3 py-2 text-sm bg-[var(--paper-bg)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--marigold-accent)] disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--ink-primary)] mb-1">
                  {isHindi ? 'विषय (वैकल्पिक)' : 'Subject (optional)'}
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  disabled={stage === 'uploading' || stage === 'done'}
                  placeholder={isHindi ? 'जैसे: भौतिक विज्ञान' : 'e.g., Physics'}
                  maxLength={80}
                  className="w-full px-3 py-2 text-sm bg-[var(--paper-bg)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--marigold-accent)] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ink-primary)] mb-1">
                  {isHindi ? 'अध्याय / टॉपिक (वैकल्पिक)' : 'Topic or Chapter (optional)'}
                </label>
                <input
                  type="text"
                  value={chapter}
                  onChange={(e) => setChapter(e.target.value)}
                  disabled={stage === 'uploading' || stage === 'done'}
                  placeholder={isHindi ? 'जैसे: अध्याय 9 - किरण प्रकाशिकी' : 'e.g., Ch 09 Ray Optics'}
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm bg-[var(--paper-bg)] border border-[var(--paper-border-strong)] rounded-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--marigold-accent)] disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          {stage === 'uploading' && (
            <div className="p-3.5 rounded-sm bg-[var(--paper-bg)] border border-[var(--paper-border)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[var(--ink-primary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--marigold-accent)]" />
                  {isHindi ? 'वीडियो अपलोड हो रहा है...' : 'Uploading video...'}
                </span>
                <span className="font-mono-time text-[var(--ink-muted)]">
                  {progress}% ({formatFileSize(uploadedBytes)} / {formatFileSize(selectedFile?.size || 0)})
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--paper-elevated)] overflow-hidden">
                <div
                  className="h-full bg-[var(--marigold-accent)] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Success State */}
          {stage === 'done' && (
            <div className="p-3.5 rounded-sm bg-[var(--success-bg)] border border-[var(--success-green)]/30 flex items-center gap-2.5 text-xs text-[var(--success-green)]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="font-medium">
                {isHindi
                  ? 'वीडियो अपलोड हो गया! अब इसका विश्लेषण शुरू हो रहा है।'
                  : 'Uploaded successfully. Lecture analysis has started in the background.'}
              </span>
            </div>
          )}

          {/* Error State */}
          {errorMessage && (
            <div className="p-3.5 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-start gap-2.5 text-xs text-[var(--correction-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--paper-border)]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClose}
              disabled={stage === 'uploading'}
            >
              {isHindi ? 'रद्द करें' : 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="marigold"
              size="sm"
              disabled={!selectedFile || !title.trim() || stage === 'uploading' || stage === 'done'}
            >
              {stage === 'uploading'
                ? isHindi
                  ? `अपलोड हो रहा है (${progress}%)`
                  : `Uploading (${progress}%)`
                : isHindi
                  ? 'अपलोड और विश्लेषण शुरू करें'
                  : 'Save & Analyse Lecture'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
