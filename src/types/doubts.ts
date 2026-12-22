export type AnswerMode = 'simple' | 'exam' | 'deep';

export interface DetectedIntent {
  language: 'hi' | 'en';
  question_type: string;
  topic: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
}

export interface ClarificationPrompt {
  question: string;
  options: string[];
}

export interface Citation {
  source: string;
  section: string;
  exact_snippet?: string;
}

export interface DoubtResponse {
  id?: string;
  question: string;
  detected: DetectedIntent;
  clarification?: ClarificationPrompt | null;
  answer: string;
  mode: AnswerMode;
  confidence: 'High' | 'Medium' | 'Low';
  citations: Citation[];
  low_confidence_warning?: string | null;
  weak_topics_noted?: string[];
  follow_up_suggestions?: string[];
  created_at?: string;
}

// ---------------------------------------------------------------------------
// Dynamic Multi-Turn ASK Conversations
// ---------------------------------------------------------------------------
export interface AskConversation {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface AskMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  image_data_url?: string | null;
  detected_intent?: DetectedIntent;
  follow_up_suggestions?: string[];
  citations?: Citation[];
  created_at: string;
}

export interface AskImageAttachment {
  mime_type: string;
  base64: string;
  preview_url: string;
  name: string;
}

export interface SendAskMessageResult {
  conversation: AskConversation;
  user_message: AskMessage;
  assistant_message: AskMessage;
}
