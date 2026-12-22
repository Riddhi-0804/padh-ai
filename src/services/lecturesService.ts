import {
  VideoLecture,
  TranscriptChunk,
  PauseDoubtResult,
  LectureFlashcard,
  UploadedLecture,
  UploadedLectureDetail,
  AskLectureResponse,
} from '../types/lectures';
import { apiFetch, getAuthorizationHeader, notifyUnauthorized, readApiErrorMessage } from './api';

const SEED_VIDEO: VideoLecture = {
  id: 'vid_physics_rayoptics_01',
  title: "Refraction at Spherical Surfaces & Lens Maker's Formula",
  subject: 'Physics',
  chapter: 'Ch 09 Ray Optics',
  video_url: 'https://www.youtube.com/watch?v=sample_rayoptics_01',
  duration_seconds: 420,
  teacher_name: 'Dr. Rameshwar Sharma',
};

const SEED_TRANSCRIPT: TranscriptChunk[] = [
  {
    id: 'chk_tr_01',
    video_id: 'vid_physics_rayoptics_01',
    start_time: 0,
    end_time: 75,
    section_title: 'Introduction to Curved Optical Interfaces',
    text: "In today's session of Ray Optics, we move beyond flat plane mirrors and examine what happens when light enters curved glass boundaries. Remember Snell's law: sin i divided by sin r equals n2 by n1.",
  },
  {
    id: 'chk_tr_02',
    video_id: 'vid_physics_rayoptics_01',
    start_time: 75,
    end_time: 150,
    section_title: 'Single Spherical Surface Refraction',
    text: 'For a single spherical surface separating medium 1 and medium 2, the relation is: n2/v - n1/u = (n2 - n1)/R. Notice the right hand side: (n2 - n1)/R is the bending power across this single boundary. Later, at around 4:45, we combine two surfaces for the Lens Maker formula.',
  },
  {
    id: 'chk_tr_03',
    video_id: 'vid_physics_rayoptics_01',
    start_time: 150,
    end_time: 240,
    section_title: 'Sign Conventions and Paraxial Assumptions',
    text: 'CBSE assumptions: (1) Aperture of curved surface is small. (2) Object is a point object on principal axis. (3) All rays are paraxial with small angles.',
  },
  {
    id: 'chk_tr_04',
    video_id: 'vid_physics_rayoptics_01',
    start_time: 240,
    end_time: 345,
    section_title: "Derivation of the Lens Maker's Formula",
    text: 'Now comes combining two surfaces: Surface 1 gives image at v1. Surface 2 treats v1 as a virtual object. Adding equations cancels out n2/v1, yielding 1/f = (n21 - 1)(1/R1 - 1/R2).',
  },
  {
    id: 'chk_tr_05',
    video_id: 'vid_physics_rayoptics_01',
    start_time: 345,
    end_time: 420,
    section_title: 'Equiconvex Lens Case and Immersion Pitfalls',
    text: 'For an equiconvex lens, R1 = +R, R2 = -R => f = R / [2(n21 - 1)]. When dipped in water, relative refractive index drops, increasing focal length four times.',
  },
];

export function formatLectureTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

async function parseErrorDetail(res: Response, fallback: string): Promise<string> {
  return readApiErrorMessage(res, fallback);
}

class LecturesService {
  private flashcards: LectureFlashcard[] = [];

  constructor() {
    const saved = localStorage.getItem('padhai_lecture_flashcards');
    if (saved) {
      try {
        this.flashcards = JSON.parse(saved);
      } catch {
        this.flashcards = [];
      }
    }
  }

  // -------------------------------------------------------------------------
  // Personal Uploaded Video Library API (Real Backend Only — Zero Fake Data)
  // -------------------------------------------------------------------------
  async listPersonalLectures(): Promise<UploadedLecture[]> {
    const res = await apiFetch('/api/lectures/personal');
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not load your lecture library.'));
    }
    const data = await res.json();
    return Array.isArray(data.lectures) ? data.lectures : [];
  }

  async createLectureDraft(payload: {
    title: string;
    subject?: string;
    chapter?: string;
  }): Promise<UploadedLecture> {
    const res = await apiFetch('/api/lectures/personal', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not create lecture record.'));
    }
    const data = await res.json();
    return data.lecture;
  }

  uploadLectureFile(
    lectureId: string,
    file: File,
    onProgress: (percent: number, loaded: number, total: number) => void
  ): Promise<UploadedLecture> {
    return new Promise((resolve, reject) => {
      const authHeader = getAuthorizationHeader();
      if (!authHeader) {
        notifyUnauthorized();
        reject(new Error('Your session has expired or you are not signed in. Please sign in to upload a lecture.'));
        return;
      }

      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `/api/lectures/${encodeURIComponent(lectureId)}/upload`);
      xhr.setRequestHeader('Authorization', authHeader);
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)), ev.loaded, ev.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status === 401) {
          notifyUnauthorized();
          reject(new Error('Your session has expired. Please sign in again to upload your lecture.'));
          return;
        }
        let parsed: { lecture?: UploadedLecture; detail?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          // ignore
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.lecture) {
          onProgress(100, file.size, file.size);
          resolve(parsed.lecture);
        } else {
          reject(new Error(parsed.detail || `Video upload failed (${xhr.status}).`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading the video. Please check your connection and try again.'));
      };

      xhr.onabort = () => {
        reject(new Error('Upload was cancelled.'));
      };

      xhr.send(file);
    });
  }

  async getLectureDetail(lectureId: string): Promise<UploadedLectureDetail> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(lectureId)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not load this lecture.'));
    }
    return await res.json();
  }

  async renameLecture(
    lectureId: string,
    updates: { title?: string; subject?: string; chapter?: string }
  ): Promise<UploadedLecture> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(lectureId)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not update lecture details.'));
    }
    const data = await res.json();
    return data.lecture;
  }

  async deleteLecture(lectureId: string): Promise<void> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(lectureId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not delete lecture.'));
    }
  }

  async retryLectureAnalysis(lectureId: string): Promise<UploadedLecture> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(lectureId)}/retry`, {
      method: 'POST',
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not restart analysis.'));
    }
    const data = await res.json();
    return data.lecture;
  }

  async savePlaybackProgress(lectureId: string, positionSeconds: number): Promise<void> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(lectureId)}/progress`, {
      method: 'PUT',
      body: JSON.stringify({ position_seconds: positionSeconds }),
    });
    if (!res.ok) {
      // Non-fatal background save; don't interrupt playback
      return;
    }
  }

  async askLectureDoubt(payload: {
    lectureId: string;
    question: string;
    currentTimestamp: number | null;
    language?: 'en' | 'hi';
    allowExternal?: boolean;
    revealSpoilers?: boolean;
  }): Promise<AskLectureResponse> {
    const res = await apiFetch(`/api/lectures/${encodeURIComponent(payload.lectureId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({
        question: payload.question,
        current_timestamp: payload.currentTimestamp,
        language: payload.language || 'en',
        allow_external: Boolean(payload.allowExternal),
        reveal_spoilers: Boolean(payload.revealSpoilers),
      }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not get an answer right now. Please try again.'));
    }
    return await res.json();
  }

  // -------------------------------------------------------------------------
  // Sample Classroom Lecture (preserved for existing interactive demo)
  // -------------------------------------------------------------------------
  async getVideo(id: string = 'vid_physics_rayoptics_01'): Promise<{ video: VideoLecture; transcript: TranscriptChunk[] }> {
    try {
      const res = await apiFetch(`/api/lectures/${id}`);
      if (res.ok) {
        const data = await res.json();
        return {
          video: data.video,
          transcript: data.transcript_chunks,
        };
      }
    } catch {
      // Fallback for offline sample classroom demo only
    }
    return { video: SEED_VIDEO, transcript: SEED_TRANSCRIPT };
  }

  async askPauseDoubt(payload: {
    videoId: string;
    timestampSeconds: number;
    doubt: string;
    language?: string;
  }): Promise<PauseDoubtResult> {
    const res = await apiFetch('/api/lectures/pause-doubt', {
      method: 'POST',
      body: JSON.stringify({
        video_id: payload.videoId,
        timestamp_seconds: payload.timestampSeconds,
        doubt: payload.doubt,
        language: payload.language || 'en',
      }),
    });
    if (res.ok) {
      return await res.json();
    }
    throw new Error(await parseErrorDetail(res, 'Could not process pause-point doubt.'));
  }

  saveFlashcard(flashcard: { front: string; back: string; subject: string; sourceTimestamp: string }): LectureFlashcard {
    const card: LectureFlashcard = {
      id: `fc_${Date.now()}`,
      subject: flashcard.subject,
      front: flashcard.front,
      back: flashcard.back,
      source_timestamp: flashcard.sourceTimestamp,
      created_at: new Date().toISOString(),
    };
    this.flashcards.unshift(card);
    localStorage.setItem('padhai_lecture_flashcards', JSON.stringify(this.flashcards));
    return card;
  }

  getFlashcards(): LectureFlashcard[] {
    return [...this.flashcards];
  }
}

export const lecturesService = new LecturesService();
