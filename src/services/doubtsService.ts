import {
  DoubtResponse,
  AnswerMode,
  DetectedIntent,
  AskConversation,
  AskMessage,
  AskImageAttachment,
  SendAskMessageResult,
} from '../types/doubts';
import { apiFetch, readApiErrorMessage } from './api';

async function parseErrorDetail(res: Response, fallback: string): Promise<string> {
  return readApiErrorMessage(res, fallback);
}

class DoubtsService {
  // -------------------------------------------------------------------------
  // Dynamic Multi-Turn Conversations API (Real Gemini Backend Only)
  // -------------------------------------------------------------------------
  async listConversations(): Promise<AskConversation[]> {
    const res = await apiFetch('/api/ask/conversations');
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not load your conversations.'));
    }
    const data = await res.json();
    return Array.isArray(data.conversations) ? data.conversations : [];
  }

  async getConversation(conversationId: string): Promise<{
    conversation: AskConversation;
    messages: AskMessage[];
  }> {
    const res = await apiFetch(`/api/ask/conversations/${encodeURIComponent(conversationId)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not open this conversation.'));
    }
    return await res.json();
  }

  async createConversation(title?: string): Promise<AskConversation> {
    const res = await apiFetch('/api/ask/conversations', {
      method: 'POST',
      body: JSON.stringify({ title: title || 'New Study Chat' }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not start a new conversation.'));
    }
    const data = await res.json();
    return data.conversation;
  }

  async renameConversation(conversationId: string, title: string): Promise<AskConversation> {
    const res = await apiFetch(`/api/ask/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not rename this conversation.'));
    }
    const data = await res.json();
    return data.conversation;
  }

  async deleteConversation(conversationId: string): Promise<void> {
    const res = await apiFetch(`/api/ask/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Could not delete this conversation.'));
    }
  }

  async sendMessage(payload: {
    conversationId?: string | null;
    question: string;
    image?: AskImageAttachment | null;
    preferredLanguage?: 'auto' | 'en' | 'hi';
  }): Promise<SendAskMessageResult> {
    const res = await apiFetch('/api/ask/message', {
      method: 'POST',
      body: JSON.stringify({
        conversation_id: payload.conversationId || null,
        question: payload.question,
        image: payload.image
          ? {
              mime_type: payload.image.mime_type,
              base64: payload.image.base64,
            }
          : null,
        preferred_language: payload.preferredLanguage || 'auto',
      }),
    });
    if (!res.ok) {
      throw new Error(
        await parseErrorDetail(res, 'Could not get an answer right now. Please try again.')
      );
    }
    return await res.json();
  }

  // -------------------------------------------------------------------------
  // Legacy single-turn endpoint (now backed by real dynamic Gemini too)
  // -------------------------------------------------------------------------
  async askDoubt(
    question: string,
    mode: AnswerMode = 'simple',
    detectedOverride?: DetectedIntent
  ): Promise<DoubtResponse> {
    const res = await apiFetch('/api/doubts/ask', {
      method: 'POST',
      body: JSON.stringify({
        question,
        mode,
        detected_override: detectedOverride,
      }),
    });
    if (!res.ok) {
      throw new Error(
        await parseErrorDetail(res, 'Could not generate an answer. Please try again.')
      );
    }
    return await res.json();
  }
}

export const doubtsService = new DoubtsService();
