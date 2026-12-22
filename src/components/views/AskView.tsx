import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Send,
  Plus,
  MessageSquare,
  PanelLeftOpen,
  PanelLeftClose,
  ImagePlus,
  X,
  Pencil,
  Trash2,
  Check,
  Loader2,
  AlertCircle,
  RotateCcw,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { doubtsService } from '../../services/doubtsService';
import {
  AskConversation,
  AskMessage,
  AskImageAttachment,
} from '../../types/doubts';
import { RichTutorMessage } from '../ask/RichTutorMessage';
import { Button } from '../ui/Button';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface AskViewProps {
  onTriggerToast: (title: string, desc?: string, type?: 'info' | 'success' | 'correction') => void;
}

export const AskView: React.FC<AskViewProps> = ({ onTriggerToast }) => {
  const { language } = useLanguage();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const isHindi = language === 'hi';

  const [conversations, setConversations] = useState<AskConversation[]>([]);
  const [activeConv, setActiveConv] = useState<AskConversation | null>(null);
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingThread, setIsLoadingThread] = useState(false);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<AskConversation | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [questionInput, setQuestionInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<AskImageAttachment | null>(null);
  const [preferredLang, setPreferredLang] = useState<'auto' | 'en' | 'hi'>('auto');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPayload, setLastFailedPayload] = useState<{
    question: string;
    image: AskImageAttachment | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const list = await doubtsService.listConversations();
      setConversations(list);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not load conversation history.'
      );
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setConversations([]);
      setActiveConv(null);
      setMessages([]);
      setIsLoadingList(false);
      return;
    }
    void loadConversations();
  }, [authLoading, isAuthenticated, loadConversations]);

  useEffect(() => {
    if (messages.length > 0 || isSending) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, isSending]);

  // Auto-grow multiline composer height smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [questionInput]);

  const handleNewChat = () => {
    setActiveConv(null);
    setMessages([]);
    setErrorMessage(null);
    setLastFailedPayload(null);
    setIsSidebarOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const handleSelectConversation = async (conv: AskConversation) => {
    setActiveConv(conv);
    setIsSidebarOpen(false);
    setErrorMessage(null);
    setLastFailedPayload(null);
    setIsLoadingThread(true);
    try {
      const data = await doubtsService.getConversation(conv.id);
      setActiveConv(data.conversation);
      setMessages(data.messages || []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not load this conversation.'
      );
    } finally {
      setIsLoadingThread(false);
    }
  };

  const handleImagePick = (file: File) => {
    setErrorMessage(null);
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setErrorMessage(
        isHindi
          ? 'कृपया JPEG, PNG, या WebP छवि चुनें।'
          : 'Unsupported image format. Please choose a JPEG, PNG, or WebP image.'
      );
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrorMessage(
        isHindi
          ? 'छवि का आकार 4 MB से अधिक है।'
          : 'Image exceeds the 4 MB size limit. Please choose a smaller photo.'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      const base64 = result.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      setAttachedImage({
        mime_type: file.type,
        base64,
        preview_url: result,
        name: file.name,
      });
    };
    reader.onerror = () => {
      setErrorMessage('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSend = async (overrideQuestion?: string, overrideImage?: AskImageAttachment | null) => {
    if (isSending) return;
    const rawQ = overrideQuestion !== undefined ? overrideQuestion : questionInput;
    const trimmed = rawQ.trim();
    const imgToSend = overrideImage !== undefined ? overrideImage : attachedImage;

    if (!trimmed && !imgToSend) return;

    setErrorMessage(null);
    setLastFailedPayload(null);
    setIsSending(true);

    if (overrideQuestion === undefined) {
      setQuestionInput('');
      setAttachedImage(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }

    try {
      const res = await doubtsService.sendMessage({
        conversationId: activeConv?.id || null,
        question: trimmed,
        image: imgToSend,
        preferredLanguage: preferredLang,
      });

      setActiveConv(res.conversation);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      setConversations((prev) => {
        const rest = prev.filter((c) => c.id !== res.conversation.id);
        return [res.conversation, ...rest];
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isHindi
            ? 'AI उत्तर प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।'
            : 'Could not generate an answer right now. Please try again.';
      setErrorMessage(msg);
      setLastFailedPayload({ question: trimmed, image: imgToSend });
      if (overrideQuestion === undefined) {
        setQuestionInput(rawQ);
        setAttachedImage(imgToSend);
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveRename = async (id: string) => {
    const clean = editTitle.trim();
    if (!clean) return;
    try {
      const updated = await doubtsService.renameConversation(id, clean);
      setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
      if (activeConv?.id === id) setActiveConv(updated);
      setEditingId(null);
      onTriggerToast(
        isHindi ? 'चैट का नाम बदला गया' : 'Conversation Renamed',
        updated.title,
        'success'
      );
    } catch (err) {
      onTriggerToast(
        isHindi ? 'नाम बदलना विफल' : 'Rename Failed',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setIsDeleting(true);
    try {
      await doubtsService.deleteConversation(confirmDelete.id);
      setConversations((prev) => prev.filter((c) => c.id !== confirmDelete.id));
      if (activeConv?.id === confirmDelete.id) {
        setActiveConv(null);
        setMessages([]);
      }
      setConfirmDelete(null);
      onTriggerToast(
        isHindi ? 'चैट हटाई गई' : 'Conversation Deleted',
        undefined,
        'info'
      );
    } catch (err) {
      onTriggerToast(
        isHindi ? 'हटाना विफल' : 'Delete Failed',
        err instanceof Error ? err.message : 'Please try again.',
        'correction'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const examplePrompts = isHindi
    ? [
        'प्रकाश संश्लेषण (Photosynthesis) को सरल भाषा में समझाओ',
        'संधारित्र परिपथ में धारा वोल्टेज से आगे क्यों रहती है?',
        'गतिकी का द्वितीय समीकरण चरण-दर-चरण सिद्ध करो',
        'Mitosis और Meiosis में क्या अंतर है?',
      ]
    : [
        'Explain photosynthesis in simple language',
        'Why does current lead voltage in a capacitive circuit?',
        'Derive the second equation of motion step by step',
        'Compare mitosis and meiosis in a clear table',
      ];

  const isEmptyState = !activeConv && messages.length === 0 && !isLoadingThread;
  const latestAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const renderComposer = (prominent: boolean) => (
    <div
      className={`rounded-sm border border-[var(--paper-border-strong)] bg-[var(--paper-card)] shadow-[var(--paper-shadow-sm)] transition-shadow focus-within:border-[var(--marigold-accent)] focus-within:shadow-md ${
        prominent ? 'p-3.5 sm:p-4' : 'p-2.5 sm:p-3'
      }`}
    >
      {/* Image attachment preview */}
      {attachedImage && (
        <div className="mb-2.5 flex items-center gap-2.5 p-2 rounded-sm bg-[var(--paper-bg)] border border-[var(--paper-border)]">
          <img
            src={attachedImage.preview_url}
            alt="Attached doubt"
            className="w-12 h-12 object-cover rounded-xs border border-[var(--paper-border)] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[var(--ink-primary)] truncate">
              {attachedImage.name}
            </p>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {isHindi ? 'छवि विश्लेषण के लिए तैयार' : 'Ready for visual analysis'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAttachedImage(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            className="p-1 text-[var(--ink-muted)] hover:text-[var(--correction-red)] cursor-pointer"
            aria-label="Remove attached image"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <textarea
        ref={textareaRef}
        value={questionInput}
        onChange={(e) => setQuestionInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
          }
        }}
        rows={prominent ? 3 : 2}
        disabled={isSending}
        placeholder={
          isHindi
            ? 'कोई भी सवाल लिखें — अवधारणा, सूत्र, व्युत्पत्ति, न्यूमेरिकल या कोड... (Shift+Enter नई लाइन)'
            : 'Ask anything about your studies — a concept, derivation, numerical, comparison, or code...'
        }
        className="w-full resize-none bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none leading-relaxed disabled:opacity-60"
      />

      <div className="mt-2 pt-2 border-t border-[var(--paper-border)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* Attach Image */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImagePick(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending}
            title={isHindi ? 'सवाल की फ़ोटो जोड़ें' : 'Attach photo of a problem, diagram, or code'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-sm text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--paper-elevated)] border border-transparent hover:border-[var(--paper-border)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <ImagePlus className="w-4 h-4 text-[var(--marigold-accent)]" />
            <span className="hidden sm:inline">{isHindi ? 'फ़ोटो जोड़ें' : 'Attach Image'}</span>
          </button>

          {/* Subtle Language Selector */}
          <div className="inline-flex items-center rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)] p-0.5 text-[11px] font-medium">
            {(['auto', 'en', 'hi'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setPreferredLang(code)}
                className={`px-2 py-0.5 rounded-xs transition-colors cursor-pointer ${
                  preferredLang === code
                    ? 'bg-[var(--ink-primary)] text-[var(--paper-card)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {code === 'auto' ? 'Auto' : code === 'en' ? 'EN' : 'हिं'}
              </button>
            ))}
          </div>
        </div>

        <Button
          type="button"
          variant="marigold"
          size="sm"
          onClick={() => void handleSend()}
          disabled={isSending || (!questionInput.trim() && !attachedImage)}
          isLoading={isSending}
          className="gap-1.5 px-4 font-semibold"
        >
          {!isSending && <Send className="w-3.5 h-3.5" />}
          <span>{isHindi ? 'पूछें' : 'Send'}</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="w-full text-left flex flex-col lg:flex-row gap-4 min-h-[calc(100vh-145px)]">
      {/* Mobile Sidebar Backdrop */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#22150D]/45 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Conversation History Sidebar */}
      <aside
        className={`${
          isSidebarOpen ? 'fixed inset-y-0 left-0 z-50 w-72 shadow-2xl' : 'hidden'
        } lg:static lg:flex lg:w-64 lg:shadow-none shrink-0 flex-col rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] overflow-hidden`}
      >
        <div className="p-3 border-b border-[var(--paper-border)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isHindi ? 'नई बातचीत' : 'New Chat'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            aria-label="Close history sidebar"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1 max-h-[calc(100vh-220px)]">
          {isLoadingList ? (
            <div className="p-3 text-center text-xs text-[var(--ink-muted)]">
              <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1 text-[var(--marigold-accent)]" />
              {isHindi ? 'लोड हो रहा है...' : 'Loading chats...'}
            </div>
          ) : conversations.length === 0 ? (
            <p className="p-4 text-center text-xs text-[var(--ink-muted)] leading-relaxed">
              {isHindi
                ? 'आपकी पिछली बातचीत यहाँ दिखाई देगी।'
                : 'Your study conversations will appear here.'}
            </p>
          ) : (
            conversations.map((conv) => {
              const isActive = activeConv?.id === conv.id;
              const isEditing = editingId === conv.id;
              return (
                <div
                  key={conv.id}
                  className={`group rounded-sm border transition-colors ${
                    isActive
                      ? 'bg-[var(--marigold-light)] border-[var(--marigold-border)]'
                      : 'border-transparent hover:bg-[var(--paper-elevated)]'
                  }`}
                >
                  {isEditing ? (
                    <div className="p-2 flex items-center gap-1">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(conv.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-1 text-xs bg-[var(--paper-card)] border border-[var(--marigold-accent)] rounded-xs text-[var(--ink-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(conv.id)}
                        className="p-1 text-[var(--marigold-accent)] cursor-pointer"
                        aria-label="Save title"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1 text-[var(--ink-muted)] cursor-pointer"
                        aria-label="Cancel rename"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => void handleSelectConversation(conv)}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      >
                        <MessageSquare
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-[var(--marigold-accent)]' : 'text-[var(--ink-muted)]'
                          }`}
                        />
                        <span className="text-xs font-medium text-[var(--ink-primary)] truncate">
                          {conv.title}
                        </span>
                      </button>
                      <div className="flex items-center opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingId(conv.id);
                            setEditTitle(conv.title);
                          }}
                          className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                          title={isHindi ? 'नाम बदलें' : 'Rename'}
                          aria-label="Rename conversation"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDelete(conv);
                          }}
                          className="p-1 text-[var(--ink-muted)] hover:text-[var(--correction-red)] cursor-pointer"
                          title={isHindi ? 'हटाएँ' : 'Delete'}
                          aria-label="Delete conversation"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Conversational Panel */}
      <div className="flex-1 min-w-0 flex flex-col rounded-sm border border-[var(--paper-border)] bg-[var(--paper-bg)] overflow-hidden">
        {/* Top Bar */}
        <div className="px-4 py-3 border-b border-[var(--paper-border)] bg-[var(--paper-card)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-sm border border-[var(--paper-border)] text-[var(--ink-primary)] hover:bg-[var(--paper-elevated)] cursor-pointer shrink-0"
              aria-label="Open chat history"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="font-serif-title text-base sm:text-lg font-bold text-[var(--ink-primary)] truncate">
                {activeConv ? activeConv.title : isHindi ? 'PadhAI शिक्षक' : 'Ask PadhAI'}
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                {isHindi
                  ? 'अंग्रेज़ी, हिंदी या हिंग्लिश में कुछ भी पूछें — फॉलो-अप सवालों सहित'
                  : 'Conversational AI tutor for concepts, derivations, numericals, comparisons, and code'}
              </p>
            </div>
          </div>

          {(activeConv || messages.length > 0) && (
            <button
              type="button"
              onClick={handleNewChat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-sm border border-[var(--paper-border-strong)] text-[var(--ink-primary)] hover:bg-[var(--paper-elevated)] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isHindi ? 'नई चैट' : 'New Chat'}</span>
            </button>
          )}
        </div>

        {/* Content Body */}
        {isEmptyState ? (
          /* Initial Welcome State */
          <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-10 sm:py-14">
            <div className="w-full max-w-2xl space-y-6">
              <div className="text-center space-y-2">
                <div className="w-11 h-11 mx-auto rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-[var(--marigold-accent)]" />
                </div>
                <h1 className="font-serif-title text-2xl sm:text-4xl font-bold text-[var(--ink-primary)] tracking-tight">
                  {isHindi
                    ? 'आज आप क्या समझना चाहते हैं?'
                    : 'What would you like to understand?'}
                </h1>
                <p className="text-xs sm:text-sm text-[var(--ink-muted)] max-w-lg mx-auto">
                  {isHindi
                    ? 'अपने शब्दों में कोई भी सवाल टाइप करें या किसी प्रश्न की फ़ोटो जोड़ें। हम एक लगातार बातचीत में मिलकर समझेंगे।'
                    : 'Type any study question in your own words, or attach a photo of a problem, diagram, or code snippet.'}
                </p>
              </div>

              {renderComposer(true)}

              {errorMessage && (
                <div className="p-3.5 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-center justify-between gap-3 text-xs text-[var(--correction-red)]">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {errorMessage}
                  </span>
                  {lastFailedPayload && (
                    <button
                      type="button"
                      onClick={() => void handleSend(lastFailedPayload.question, lastFailedPayload.image)}
                      className="inline-flex items-center gap-1 font-semibold underline cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isHindi ? 'पुनः प्रयास' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              {/* Subtle optional starter prompts */}
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-mono-time uppercase tracking-wider text-[var(--ink-muted)] text-center">
                  {isHindi ? 'या इनमें से किसी से शुरुआत करें' : 'Optional examples'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {examplePrompts.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void handleSend(prompt, null)}
                      disabled={isSending}
                      className="text-left px-3.5 py-2.5 text-xs text-[var(--ink-secondary)] bg-[var(--paper-card)] border border-[var(--paper-border)] hover:border-[var(--marigold-accent)] hover:text-[var(--ink-primary)] rounded-sm transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Active Conversation State */
          <>
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
              {isLoadingThread ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[var(--ink-muted)]">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--marigold-accent)]" />
                  <span>{isHindi ? 'बातचीत खुल रही है...' : 'Loading conversation...'}</span>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[88%] sm:max-w-[76%] rounded-sm bg-[var(--ink-primary)] text-[var(--paper-card)] px-4 py-3 space-y-2 shadow-xs">
                          {msg.image_data_url && (
                            <img
                              src={msg.image_data_url}
                              alt="Uploaded study attachment"
                              className="max-h-60 rounded-xs border border-[#FBF5EC]/20 object-contain bg-[#1C120C]"
                            />
                          )}
                          <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                        </div>
                      </div>
                    );
                  }

                  const isLatest = latestAssistantMsg?.id === msg.id;

                  return (
                    <div key={msg.id} className="flex justify-start">
                      <div className="w-full max-w-3xl rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] px-4 sm:px-5 py-4 space-y-3 shadow-xs">
                        {/* Subtle topic & intent header */}
                        {msg.detected_intent && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-2 border-b border-[var(--paper-border)] text-[11px] font-mono-time text-[var(--marigold-accent)]">
                            <span className="font-semibold uppercase tracking-wider">
                              {msg.detected_intent.question_type.replace(/_/g, ' ')}
                            </span>
                            <span className="text-[var(--ink-muted)]">•</span>
                            <span className="text-[var(--ink-muted)] font-sans">
                              {msg.detected_intent.topic}
                            </span>
                          </div>
                        )}

                        <RichTutorMessage content={msg.content} />

                        {/* Real notebook citations ONLY when genuinely matched */}
                        {msg.citations && msg.citations.length > 0 && (
                          <div className="pt-2.5 border-t border-[var(--paper-border)] space-y-1.5">
                            <p className="inline-flex items-center gap-1.5 text-[11px] font-mono-time uppercase tracking-wider text-[var(--ink-muted)]">
                              <BookOpen className="w-3 h-3 text-[var(--marigold-accent)]" />
                              {isHindi ? 'आपके नोट्स से संदर्भ' : 'Referenced from your notes'}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((c, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 text-[11px] rounded-xs bg-[var(--paper-elevated)] border border-[var(--paper-border)] text-[var(--ink-secondary)]"
                                >
                                  {c.source} — {c.section}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Contextual AI-generated follow-up prompts on the latest response */}
                        {isLatest &&
                          !isSending &&
                          msg.follow_up_suggestions &&
                          msg.follow_up_suggestions.length > 0 && (
                            <div className="pt-2.5 border-t border-[var(--paper-border)] space-y-2">
                              <p className="text-[11px] font-mono-time uppercase tracking-wider text-[var(--ink-muted)]">
                                {isHindi ? 'आगे क्या समझें?' : 'Continue exploring'}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {msg.follow_up_suggestions.map((suggestion, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => void handleSend(suggestion, null)}
                                    className="px-3 py-1.5 text-xs text-[var(--marigold-accent)] bg-[var(--marigold-light)] border border-[var(--marigold-border)] hover:border-[var(--marigold-accent)] rounded-sm transition-colors cursor-pointer text-left"
                                  >
                                    {suggestion}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Loading indicator */}
              {isSending && (
                <div className="flex justify-start">
                  <div className="px-4 py-3 rounded-sm border border-[var(--paper-border)] bg-[var(--paper-card)] flex items-center gap-2.5 text-xs text-[var(--ink-muted)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--marigold-accent)] shrink-0" />
                    <span>
                      {isHindi
                        ? 'आपके सवाल को समझकर उत्तर तैयार किया जा रहा है...'
                        : 'Thinking through your question...'}
                    </span>
                  </div>
                </div>
              )}

              {/* Error Banner */}
              {errorMessage && !isSending && (
                <div className="max-w-3xl p-3.5 rounded-sm bg-[var(--correction-bg)] border border-[var(--correction-red)]/30 flex items-center justify-between gap-3 text-xs text-[var(--correction-red)]">
                  <span className="inline-flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {errorMessage}
                  </span>
                  {lastFailedPayload && (
                    <button
                      type="button"
                      onClick={() => void handleSend(lastFailedPayload.question, lastFailedPayload.image)}
                      className="inline-flex items-center gap-1 font-semibold underline cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isHindi ? 'पुनः प्रयास' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Pinned Follow-up Composer */}
            <div className="px-4 sm:px-6 py-3 border-t border-[var(--paper-border)] bg-[var(--paper-bg)]">
              <div className="max-w-3xl mx-auto">{renderComposer(false)}</div>
            </div>
          </>
        )}
      </div>

      {/* Delete Confirmation Modal */}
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
                  {isHindi ? 'यह बातचीत हटाएँ?' : 'Delete this conversation?'}
                </h4>
                <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
                  {isHindi
                    ? `"${confirmDelete.title}" और इसके सभी संदेश स्थायी रूप से हटा दिए जाएँगे।`
                    : `"${confirmDelete.title}" and all its messages will be permanently deleted.`}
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
                onClick={() => void handleConfirmDelete()}
                disabled={isDeleting}
              >
                {isDeleting
                  ? isHindi
                    ? 'हटाया जा रहा है...'
                    : 'Deleting...'
                  : isHindi
                    ? 'हाँ, हटाएँ'
                    : 'Delete'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
