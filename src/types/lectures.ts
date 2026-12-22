export interface VideoLecture {
  id: string;
  title: string;
  subject: string;
  chapter: string;
  video_url: string;
  duration_seconds: number;
  teacher_name: string;
}

export interface TranscriptChunk {
  id: string;
  video_id: string;
  start_time: number;
  end_time: number;
  text: string;
  section_title: string;
}

export type DoubtOutcome = 'answer_now' | 'answered_later' | 'not_covered';

export interface PauseDoubtResult {
  doubt_id: string;
  outcome: DoubtOutcome;
  answer?: string;
  hint?: string;
  timestamp?: string;
  answered_later?: boolean;
  confidence?: 'High' | 'Medium' | 'Low';
  source?: string;
  tag?: string;
  leak_guarded?: boolean;
  taught_summary?: string;
  timestamp_formatted: string;
  taught_chunks_count?: number;
  revealed_anyway?: boolean;
}

export interface LectureFlashcard {
  id: string;
  subject: string;
  front: string;
  back: string;
  source_timestamp: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Personal Uploaded Video Lectures
// ---------------------------------------------------------------------------
export type LectureStatus = 'uploading' | 'processing' | 'analysing' | 'ready' | 'failed';
export type DoubtCoverage = 'covered' | 'partial' | 'outside_lecture';

export interface UploadedLecture {
  id: string;
  user_id: string;
  title: string;
  subject: string;
  chapter: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  duration_seconds: number;
  has_audio: boolean;
  status: LectureStatus;
  processing_stage: string;
  processing_error: string | null;
  summary: string;
  suggested_questions: string[];
  last_position_seconds: number;
  created_at: string;
  updated_at: string;
  stream_url: string | null;
  thumbnail_url: string | null;
  segments_count: number;
}

export interface UploadedTranscriptSegment {
  id: string;
  lecture_id: string;
  start_time: number;
  end_time: number;
  section_title: string;
  text: string;
  key_concepts: string[];
}

export interface TimestampRef {
  start_seconds: number;
  end_seconds: number;
  label: string;
  quote: string;
}

export interface LectureChatMessage {
  id: string;
  lecture_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  attached_timestamp: number | null;
  coverage?: DoubtCoverage;
  understanding?: string;
  lecture_explanation?: string;
  missing_context?: string;
  external_explanation?: string;
  timestamp_refs?: TimestampRef[];
  spoiler_warning?: boolean;
  future_timestamp_seconds?: number | null;
  follow_up_prompt?: string;
  can_explain_externally?: boolean;
  is_external_answer?: boolean;
  question_for_retry?: string;
}

export interface UploadedLectureDetail {
  lecture: UploadedLecture;
  transcript_chunks: UploadedTranscriptSegment[];
  chat_history: LectureChatMessage[];
}

export interface AskLectureResponse {
  user_message: LectureChatMessage;
  assistant_message: LectureChatMessage;
}
