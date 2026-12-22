import React, { useRef, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  MessageSquarePlus,
  Clock,
  ChevronDown,
  ChevronUp,
  ListVideo,
  RotateCcw,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { UploadedLecture, UploadedTranscriptSegment } from '../../types/lectures';
import { formatLectureTime, lecturesService } from '../../services/lecturesService';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

interface UploadedLecturePlayerProps {
  lecture: UploadedLecture;
  segments: UploadedTranscriptSegment[];
  seekRequest: { seconds: number; nonce: number } | null;
  onTimeUpdate: (seconds: number) => void;
  onAskAboutMoment: (seconds: number) => void;
}

export const UploadedLecturePlayer: React.FC<UploadedLecturePlayerProps> = ({
  lecture,
  segments,
  seekRequest,
  onTimeUpdate,
  onAskAboutMoment,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSavedRef = useRef<number>(lecture.last_position_seconds || 0);
  const didResumeRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(lecture.last_position_seconds || 0);
  const [duration, setDuration] = useState(lecture.duration_seconds || 0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Sync external seek requests (e.g., clicking a timestamp chip in AI chat)
  useEffect(() => {
    if (!seekRequest || !videoRef.current) return;
    const target = Math.max(0, Math.min(seekRequest.seconds, duration || seekRequest.seconds));
    videoRef.current.currentTime = target;
    setCurrentTime(target);
    onTimeUpdate(target);
    videoRef.current.play().catch(() => {
      // Browser may block autoplay if no recent gesture; position still jumped
    });
  }, [seekRequest, duration, onTimeUpdate]);

  // Listen to fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Save playback progress on unmount
  useEffect(() => {
    const id = lecture.id;
    return () => {
      if (lastSavedRef.current > 2) {
        void lecturesService.savePlaybackProgress(id, lastSavedRef.current);
      }
    };
  }, [lecture.id]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const vid = videoRef.current;
      if (!vid) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (vid.paused) void vid.play().catch(() => {});
        else vid.pause();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        vid.currentTime = Math.min(vid.duration || duration, vid.currentTime + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        vid.currentTime = Math.max(0, vid.currentTime - 5);
      } else if (e.key === 'm' || e.key === 'M') {
        vid.muted = !vid.muted;
        setIsMuted(vid.muted);
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [duration]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const handleSeek = (seconds: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const clamped = Math.max(0, Math.min(seconds, duration || seconds));
    vid.currentTime = clamped;
    setCurrentTime(clamped);
    onTimeUpdate(clamped);
  };

  const handleVolumeChange = (val: number) => {
    const vid = videoRef.current;
    setVolume(val);
    if (vid) {
      vid.volume = val;
      vid.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const next = !vid.muted;
    vid.muted = next;
    setIsMuted(next);
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const activeSegment = segments.find(
    (seg) => currentTime >= seg.start_time && currentTime <= seg.end_time
  );

  const effectiveDuration = Math.max(duration, lecture.duration_seconds || 0, 1);

  return (
    <div className="space-y-4">
      {/* Actual Uploaded Video Player */}
      <div
        ref={containerRef}
        className="rounded-sm overflow-hidden border border-[var(--paper-border-strong)] bg-[#1A110B] shadow-md"
      >
        <div className="relative aspect-video bg-[#140D08] flex items-center justify-center">
          {lecture.stream_url && !videoError ? (
            <video
              ref={videoRef}
              src={lecture.stream_url}
              poster={lecture.thumbnail_url || undefined}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                if (Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                }
                if (!didResumeRef.current && lecture.last_position_seconds > 3 && lecture.last_position_seconds < (vid.duration || Infinity) - 2) {
                  didResumeRef.current = true;
                  vid.currentTime = lecture.last_position_seconds;
                  setCurrentTime(lecture.last_position_seconds);
                  onTimeUpdate(lecture.last_position_seconds);
                }
                vid.playbackRate = playbackRate;
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                if (videoRef.current) {
                  lastSavedRef.current = videoRef.current.currentTime;
                  void lecturesService.savePlaybackProgress(lecture.id, videoRef.current.currentTime);
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                onTimeUpdate(t);
                if (Math.abs(t - lastSavedRef.current) >= 5) {
                  lastSavedRef.current = t;
                  void lecturesService.savePlaybackProgress(lecture.id, t);
                }
              }}
              onError={() => {
                setVideoError(
                  isHindi
                    ? 'वीडियो लोड नहीं हो सका। कृपया पेज रीफ़्रेश करके पुनः प्रयास करें।'
                    : 'Unable to play this video stream. Refresh the page or re-upload if the issue persists.'
                );
              }}
              className="w-full h-full object-contain cursor-pointer"
            />
          ) : (
            <div className="px-6 text-center text-[#EADBC6] space-y-2">
              <p className="text-sm font-medium">{videoError || (isHindi ? 'वीडियो फ़ाइल उपलब्ध नहीं है।' : 'Video stream unavailable.')}</p>
            </div>
          )}

          {/* Subtle center play button when paused */}
          {!isPlaying && lecture.stream_url && !videoError && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Play lecture"
              className="absolute w-14 h-14 rounded-full bg-[#FBF5EC]/92 text-[#2E1A11] shadow-xl flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
            >
              <Play className="w-6 h-6 ml-0.5 fill-current" />
            </button>
          )}
        </div>

        {/* Controls Bar */}
        <div className="px-4 py-3 bg-[#24170F] text-[#F5EBDC] space-y-2.5 border-t border-[#3E2A1D]">
          {/* Seek Bar with subtle transcript segment tick markers */}
          <div className="relative flex items-center h-5">
            <div className="relative w-full h-1.5 rounded-full bg-[#4A3527] overflow-hidden">
              <div
                className="h-full bg-[#E5B44A] transition-[width] duration-75"
                style={{ width: `${Math.min(100, (currentTime / effectiveDuration) * 100)}%` }}
              />
              {segments.map((seg) => (
                <span
                  key={seg.id}
                  title={`${formatLectureTime(seg.start_time)} — ${seg.section_title}`}
                  className="absolute top-0 bottom-0 w-px bg-[#FBF5EC]/55 pointer-events-none"
                  style={{ left: `${Math.min(99.5, (seg.start_time / effectiveDuration) * 100)}%` }}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={effectiveDuration}
              step={0.5}
              value={Math.min(currentTime, effectiveDuration)}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="Seek video position"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          {/* Main Buttons Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={togglePlay}
                className="p-1.5 rounded-sm hover:bg-[#3A271B] transition-colors cursor-pointer"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              </button>

              <button
                type="button"
                onClick={() => handleSeek(currentTime - 10)}
                className="p-1.5 rounded-sm hover:bg-[#3A271B] transition-colors cursor-pointer text-[#DFCFB8]"
                title={isHindi ? '10 सेकंड पीछे' : 'Back 10s'}
                aria-label="Back 10 seconds"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <span className="font-mono-time text-xs tabular-nums text-[#EEDFC9]">
                {formatLectureTime(currentTime)}{' '}
                <span className="text-[#A88F77]">/ {formatLectureTime(effectiveDuration)}</span>
              </span>

              {/* Volume */}
              <div className="hidden sm:flex items-center gap-1.5 ml-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="p-1 rounded-sm hover:bg-[#3A271B] cursor-pointer text-[#DFCFB8]"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Volume"
                  className="w-16 accent-[#E5B44A] cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Ask about this moment button */}
              <button
                type="button"
                onClick={() => {
                  if (videoRef.current && !videoRef.current.paused) {
                    videoRef.current.pause();
                  }
                  onAskAboutMoment(currentTime);
                }}
                disabled={lecture.status !== 'ready'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-sm bg-[#E5B44A] text-[#22150D] hover:bg-[#EDC364] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                title={isHindi ? 'इस समय पर डाउट पूछें' : 'Ask about this moment'}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isHindi ? `इस पल पर पूछें (${formatLectureTime(currentTime)})` : `Ask about ${formatLectureTime(currentTime)}`}
                </span>
                <span className="sm:hidden">{formatLectureTime(currentTime)}</span>
              </button>

              {/* Playback Speed */}
              <select
                value={playbackRate}
                onChange={(e) => handleSpeedChange(Number(e.target.value))}
                aria-label="Playback speed"
                className="px-1.5 py-1 text-xs font-mono-time bg-[#362419] border border-[#563B29] rounded-sm text-[#F5EBDC] focus:outline-none cursor-pointer"
              >
                {SPEED_OPTIONS.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="p-1.5 rounded-sm hover:bg-[#3A271B] transition-colors cursor-pointer text-[#DFCFB8]"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Currently playing segment indicator */}
      {activeSegment && (
        <div className="px-4 py-2.5 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-3.5 h-3.5 text-[var(--marigold-accent)] shrink-0" />
            <span className="font-mono-time text-[var(--marigold-accent)] shrink-0">
              {formatLectureTime(activeSegment.start_time)}–{formatLectureTime(activeSegment.end_time)}
            </span>
            <span className="font-medium text-[var(--ink-primary)] truncate">
              {activeSegment.section_title}
            </span>
          </div>
        </div>
      )}

      {/* Lecture Summary & Clickable Timeline / Transcript */}
      {lecture.status === 'ready' && segments.length > 0 && (
        <div className="rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowTranscript((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--paper-elevated)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
              <ListVideo className="w-4 h-4 text-[var(--marigold-accent)]" />
              {isHindi
                ? `लेक्चर टाइमलाइन व ट्रांसक्रिप्ट (${segments.length})`
                : `Lecture Timeline & Transcript (${segments.length})`}
            </span>
            {showTranscript ? (
              <ChevronUp className="w-4 h-4 text-[var(--ink-muted)]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--ink-muted)]" />
            )}
          </button>

          {showTranscript && (
            <div className="border-t border-[var(--paper-border)] divide-y divide-[var(--paper-border)]">
              {lecture.summary && (
                <div className="px-4 py-3 bg-[var(--paper-bg)] text-xs text-[var(--ink-secondary)] leading-relaxed">
                  <span className="font-semibold text-[var(--ink-primary)] mr-1.5">
                    {isHindi ? 'सारांश:' : 'Summary:'}
                  </span>
                  {lecture.summary}
                </div>
              )}
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--paper-border)]">
                {segments.map((seg) => {
                  const isActive = activeSegment?.id === seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => handleSeek(seg.start_time)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--marigold-light)] border-l-2 border-l-[var(--marigold-accent)]'
                          : 'hover:bg-[var(--paper-bg)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-mono-time text-[11px] font-semibold text-[var(--marigold-accent)]">
                          {formatLectureTime(seg.start_time)}–{formatLectureTime(seg.end_time)}
                        </span>
                        <span className="text-xs font-semibold text-[var(--ink-primary)]">
                          {seg.section_title}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-muted)] leading-relaxed line-clamp-3">
                        {seg.text}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
