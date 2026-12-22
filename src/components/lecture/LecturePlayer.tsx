import React, { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  Clock,
  HelpCircle,
  Video,
  Info,
} from 'lucide-react';
import { VideoLecture, TranscriptChunk } from '../../types/lectures';
import { Tag } from '../ui/Tag';
import { Button } from '../ui/Button';

interface LecturePlayerProps {
  video: VideoLecture;
  transcript: TranscriptChunk[];
  currentTime: number;
  isPlaying: boolean;
  onTimeChange: (time: number) => void;
  onTogglePlay: () => void;
  onOpenDoubtModal: () => void;
}

export const LecturePlayer: React.FC<LecturePlayerProps> = ({
  video,
  transcript,
  currentTime,
  isPlaying,
  onTimeChange,
  onTogglePlay,
  onOpenDoubtModal,
}) => {
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const activeChunk = transcript.find(
    (c) => currentTime >= c.start_time && currentTime < c.end_time
  ) || transcript[0];

  const quickJumps = [
    { label: '00:30 (Intro)', time: 30 },
    { label: '01:45 (Single Surface)', time: 105 },
    { label: '02:00 (Pause Point)', time: 120 },
    { label: '04:45 (Lens Maker)', time: 285 },
    { label: '05:50 (Equiconvex)', time: 350 },
  ];

  return (
    <div className="w-full flex flex-col gap-3 text-left">
      {/* 16:9 Video Canvas Container */}
      <div className="relative aspect-video w-full rounded-2xl bg-[#221610] border border-[var(--paper-border)] overflow-hidden flex flex-col justify-between p-5 shadow-[var(--paper-shadow-lift)] select-none">
        {/* Top Video Header */}
        <div className="flex items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2">
            <Tag variant="marigold" size="sm">
              {video.subject.toUpperCase()}
            </Tag>
            <span className="text-[11px] font-mono-time text-[#EFE3D3]">
              {video.chapter} · {video.teacher_name}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono-time text-[#C9B39B] bg-[#160E0A]/60 px-2.5 py-1 rounded-full">
            <Info className="w-3 h-3 text-[#E5B44A]" />
            <span>Transcript-Synced</span>
          </div>
        </div>

        {/* Center Blackboard Area with Live Transcript Stream */}
        <div className="my-auto text-center px-4 sm:px-8 z-10">
          <span className="text-[11px] font-mono-time text-[#E5B44A] block mb-1.5 tracking-wider uppercase">
            Classroom Lecture Board · {activeChunk?.section_title}
          </span>
          <p className="font-serif-title text-base sm:text-lg text-[#FAF2E7] font-medium italic leading-relaxed max-w-xl mx-auto">
            "{activeChunk?.text}"
          </p>
        </div>

        {/* Pause Doubt Callout Overlay when Paused */}
        {!isPlaying && (
          <div className="absolute inset-0 bg-[#1B110B]/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 z-20 animate-in fade-in">
            <div className="p-5 rounded-2xl border border-[var(--marigold-border)] bg-[var(--paper-card)] text-[var(--ink-primary)] max-w-md w-full shadow-[var(--paper-shadow-lift)] text-center space-y-3">
              <div className="flex items-center justify-center gap-1.5 text-xs font-mono-time text-[var(--marigold-accent)] font-semibold">
                <Clock className="w-4 h-4" />
                <span>PAUSED AT {formatTime(currentTime)}</span>
              </div>

              <h4 className="font-serif-title text-base font-bold text-[var(--ink-primary)]">
                Stuck on this derivation step or formula?
              </h4>

              <p className="text-xs text-[var(--ink-secondary)]">
                Ask a question now. The AI will explain strictly up to {formatTime(currentTime)} without spoiling later formulas.
              </p>

              <div className="flex items-center justify-center gap-3 pt-1">
                <Button
                  variant="marigold"
                  onClick={onOpenDoubtModal}
                  className="gap-2 font-semibold text-xs"
                >
                  <HelpCircle className="w-4 h-4" />
                  <span>I Have a Doubt at {formatTime(currentTime)}</span>
                </Button>

                <Button
                  variant="outline"
                  onClick={onTogglePlay}
                  className="gap-1.5 text-xs"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume Play</span>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Playback Control Bar */}
        <div className="flex flex-col gap-2 z-10 pt-2">
          {/* Scrubber Line */}
          <div className="relative w-full flex items-center">
            <input
              type="range"
              min={0}
              max={video.duration_seconds}
              value={currentTime}
              onChange={(e) => onTimeChange(Number(e.target.value))}
              className="w-full h-1.5 bg-[#4D3628] rounded-full appearance-none cursor-pointer accent-[#E5B44A]"
            />
          </div>

          <div className="flex items-center justify-between text-[#FAF2E7] text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onTogglePlay}
                className="p-2 rounded-full bg-[#FAF2E7]/12 hover:bg-[#FAF2E7]/22 text-[#FAF2E7] cursor-pointer transition-colors"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>

              <span className="font-mono-time text-[11px] text-[#E6D6C2]">
                {formatTime(currentTime)} / {formatTime(video.duration_seconds)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenDoubtModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--marigold-accent)] hover:bg-[var(--marigold-hover)] text-[#FFFBF5] text-xs font-semibold cursor-pointer transition-colors"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Pause & Ask</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Jump Timeline Ribbon */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-[10px] font-mono-time uppercase text-[var(--ink-muted)] mr-1">
          Jump to key points:
        </span>
        {quickJumps.map((jump) => (
          <button
            key={jump.time}
            type="button"
            onClick={() => onTimeChange(jump.time)}
            className={`px-3 py-1 rounded-full border text-[11px] font-mono-time transition-colors cursor-pointer ${
              Math.abs(currentTime - jump.time) < 10
                ? 'border-[var(--marigold-accent)] bg-[var(--marigold-light)] text-[var(--marigold-accent)] font-semibold'
                : 'border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-secondary)] hover:border-[var(--marigold-border)]'
            }`}
          >
            {jump.label}
          </button>
        ))}
      </div>
    </div>
  );
};
