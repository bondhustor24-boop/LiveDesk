import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  ImageUp,
  MessageCircle,
  RotateCcw,
  Send,
  Smile,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { DEFAULT_BOT_FLOWS, DEFAULT_DESK_SETTINGS } from '../data/defaultFlows';
import { clampText, formatShortDateBn, formatShortTimeBn, LIMITS } from '../lib/validation';
import type { BotFlow, ChatMessage, ChatSession } from '../types';
import { BrandGlobeIcon, LiveAgentIcon, SupportAvatarStack } from './BrandAvatar';
import { PasswordResetForm } from './PasswordResetForm';

type WidgetScreen = 'welcome' | 'prechat' | 'chat';

const QUICK_EMOJIS = ['😊', '🙏', '👍', '❤️', '😢', '🎉', '💰', '🎰', '✅', '🙋‍♀️', '🎁', '🔒'];

export function CustomerWidget() {
  const [screen, setScreen] = useState<WidgetScreen>('welcome');
  const [loadingSession, setLoadingSession] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prechatMessage, setPrechatMessage] = useState('');
  const [gameId, setGameId] = useState('');
  const [composerText, setComposerText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isBotTyping, setIsBotTyping] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Rating state when resolved
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [ratingSubmitting, setRatingSubmitting] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const flowMap = useMemo(() => {
    const map = new Map<string, BotFlow>();
    DEFAULT_BOT_FLOWS.forEach((f) => map.set(f.flowKey, f));
    return map;
  }, []);

  const authHeaders = (overrideToken?: string | null): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const t = overrideToken ?? token;
    if (t) headers.Authorization = `Bearer ${t}`;
    return headers;
  };

  // Restore existing server session on boot (via HttpOnly cookie)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/chat/session', { credentials: 'include' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          session: ChatSession | null;
          messages: ChatMessage[];
          token: string | null;
        };
        if (!active) return;
        if (data.session) {
          setSession(data.session);
          setMessages(data.messages || []);
          setToken(data.token || null);
          setRatingValue(data.session.rating || 5);
          setRatingFeedback(data.session.ratingFeedback || '');
        }
      } catch {
        // Offline / initial boot
      } finally {
        if (active) setLoadingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Connect real-time SSE stream for instant Telegram admin replies
  useEffect(() => {
    if (!session?.id) return;
    const url = token
      ? `/api/chat/stream?token=${encodeURIComponent(token)}`
      : '/api/chat/stream';
    const es = new EventSource(url, { withCredentials: true });

    es.addEventListener('message', (evt) => {
      try {
        const incoming = JSON.parse((evt as MessageEvent).data) as ChatMessage;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
        if (incoming.senderRole === 'bot' || incoming.senderRole === 'agent') {
          setIsBotTyping(false);
        }
      } catch {
        // Ignore malformed event
      }
    });

    es.addEventListener('session', (evt) => {
      try {
        const nextSession = JSON.parse((evt as MessageEvent).data) as ChatSession;
        setSession(nextSession);
      } catch {
        // Ignore malformed event
      }
    });

    return () => {
      es.close();
    };
  }, [session?.id, token]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isBotTyping, screen]);

  const handleOpenStart = () => {
    setErrorMsg(null);
    if (session && session.status !== 'resolved') {
      setScreen('chat');
      return;
    }
    setScreen('prechat');
  };

  const handleSubmitPrechat = async (e: FormEvent) => {
    e.preventDefault();
    const message = clampText(prechatMessage, LIMITS.messageText);
    if (!message) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/chat/session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          gameId: clampText(gameId, LIMITS.gameId),
        }),
      });
      const data = (await res.json()) as {
        session?: ChatSession;
        messages?: ChatMessage[];
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.session) {
        setErrorMsg(data.error || 'বার্তা পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
        return;
      }
      setSession(data.session);
      setMessages(data.messages || []);
      setToken(data.token || null);
      setPrechatMessage('');
      setScreen('chat');
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendQuickButton = async (label: string, nextFlowKey: string) => {
    if (!session || session.status === 'resolved') return;
    setErrorMsg(null);
    setIsBotTyping(true);
    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          text: label,
          isButton: true,
          nextFlowKey,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: ChatMessage;
        session?: ChatSession;
        error?: string;
      };
      if (!res.ok) {
        setIsBotTyping(false);
        setErrorMsg(data.error || 'বার্তা পাঠানো যায়নি।');
        return;
      }
      if (data.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message!.id) ? prev : [...prev, data.message!],
        );
      }
      if (data.session) setSession(data.session);
    } catch {
      setIsBotTyping(false);
      setErrorMsg('ইন্টারনেট সংযোগ পরীক্ষা করুন।');
    }
  };

  const handleSendMessage = async () => {
    if (!session || session.status === 'resolved') return;
    const raw = composerText.trim();
    if (!raw && !pendingAttachment) return;

    const text = clampText(raw, LIMITS.messageText);
    const attachmentName = pendingAttachment
      ? clampText(pendingAttachment, LIMITS.attachmentName)
      : undefined;

    setComposerText('');
    setPendingAttachment(null);
    setShowEmojiPicker(false);
    setErrorMsg(null);

    const lower = text.toLowerCase();
    const isGreeting = ['hi', 'hello', 'hey', 'hii', 'হাই', 'হ্যালো', 'মেনু', 'menu'].includes(lower);
    if (isGreeting) setIsBotTyping(true);

    try {
      const res = await fetch('/api/chat/message', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ text, isButton: false, attachmentName }),
      });
      const data = (await res.json()) as {
        message?: ChatMessage;
        session?: ChatSession;
        error?: string;
      };
      if (!res.ok) {
        setIsBotTyping(false);
        setErrorMsg(data.error || 'বার্তা পাঠানো যায়নি।');
        return;
      }
      if (data.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message!.id) ? prev : [...prev, data.message!],
        );
      }
      if (data.session) setSession(data.session);
    } catch {
      setIsBotTyping(false);
      setErrorMsg('বার্তা পাঠানো যায়নি। আবার চেষ্টা করুন।');
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPendingAttachment(file.name);
    }
    e.target.value = '';
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleReplay = async (flowKey?: string) => {
    if (!flowKey || !session || session.status === 'resolved') return;
    setIsBotTyping(true);
    try {
      await fetch('/api/chat/replay', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ flowKey }),
      });
    } catch {
      setIsBotTyping(false);
    }
  };

  const handleStartNewConversation = async () => {
    setErrorMsg(null);
    setIsBotTyping(false);
    try {
      await fetch('/api/chat/reset', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
    } catch {
      // Ignore reset error
    }
    setSession(null);
    setToken(null);
    setMessages([]);
    setPrechatMessage('');
    setPendingAttachment(null);
    setScreen('prechat');
  };

  const handleOpenResetForm = async () => {
    if (!session || session.status === 'resolved') return;
    try {
      const res = await fetch('/api/reset/open', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { session?: ChatSession };
      if (res.ok && data.session) setSession(data.session);
    } catch {
      // Ignore error
    }
  };

  const handleSubmitRating = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setRatingSubmitting(true);
    try {
      const res = await fetch('/api/chat/rating', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({
          rating: ratingValue,
          feedback: clampText(ratingFeedback, LIMITS.ratingFeedback),
        }),
      });
      const data = (await res.json()) as { session?: ChatSession };
      if (res.ok && data.session) setSession(data.session);
    } finally {
      setRatingSubmitting(false);
    }
  };

  return (
    <div className="w-full h-[100dvh] sm:h-[720px] sm:max-w-[430px] sm:max-h-[calc(100vh-32px)] bg-white sm:rounded-2xl sm:shadow-[0_14px_45px_rgba(30,41,59,0.14)] sm:border sm:border-slate-200/80 overflow-hidden flex flex-col">
      {/* ==================== স্বাগতম স্ক্রিন ==================== */}
      {screen === 'welcome' && (
        <div className="flex-1 flex flex-col overflow-y-auto slim-scroll widget-hero-gradient">
          <div className="px-5 pt-6 pb-4 flex items-center justify-between">
            <BrandGlobeIcon size="md" />
            <SupportAvatarStack extraCount={DEFAULT_DESK_SETTINGS.onlineAgentCount} />
          </div>

          <div className="px-5 pt-7 pb-6">
            <h1 className="text-[28px] leading-[1.25] font-bold text-white drop-shadow-[0_1px_2px_rgba(40,35,120,0.22)] tracking-tight">
              {DEFAULT_DESK_SETTINGS.welcomeTitle}
            </h1>
            <p className="mt-2.5 text-[14px] font-medium text-white/95 drop-shadow-[0_1px_2px_rgba(40,35,120,0.18)]">
              {DEFAULT_DESK_SETTINGS.welcomeSubtitle}
            </p>
          </div>

          <div className="px-4 pb-6">
            <div className="bg-white rounded-2xl p-5 shadow-[0_6px_24px_rgba(15,23,42,0.08)]">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-full bg-[#6b65ff] text-white flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold text-slate-900 leading-snug">
                    {DEFAULT_DESK_SETTINGS.welcomeTitle}
                  </h2>
                  <p className="mt-1 text-[13px] text-slate-600 leading-relaxed">
                    {DEFAULT_DESK_SETTINGS.cardGreeting}
                  </p>
                  <div className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-emerald-600">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                    <span>{DEFAULT_DESK_SETTINGS.replyEstimate}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={loadingSession}
                onClick={handleOpenStart}
                className="mt-5 w-full py-3 px-4 rounded-full widget-btn-gradient text-white text-[15px] font-semibold transition-all shadow-sm active:scale-[0.99] disabled:opacity-60"
              >
                {session && session.status !== 'resolved'
                  ? 'কথোপকথন চালিয়ে যান'
                  : 'কথোপকথন শুরু করুন'}
              </button>

              {session && (
                <button
                  type="button"
                  onClick={() => void handleStartNewConversation()}
                  className="mt-2.5 w-full py-2 text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                  নতুন সমস্যা জমা দিন
                </button>
              )}
            </div>

            {session && (
              <div className="mt-4 bg-white/95 rounded-2xl border border-slate-200/70 px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-slate-900 truncate">
                    টিকিট #{session.shortCode} · {session.category}
                  </div>
                  <div className="text-[12px] text-slate-500 mt-0.5">
                    {session.approvalStatus === 'approved'
                      ? 'অনুরোধ অনুমোদিত হয়েছে'
                      : session.approvalStatus === 'pending'
                        ? 'অ্যাডমিনের অনুমোদনের অপেক্ষায়'
                        : session.status === 'resolved'
                          ? 'সমাধান হয়েছে'
                          : session.status === 'waiting_agent'
                            ? 'অ্যাডমিনের উত্তরের অপেক্ষায়'
                            : 'চলমান কথোপকথন'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScreen('chat')}
                  className="text-[13px] font-semibold text-[#5c52e6] hover:underline whitespace-nowrap shrink-0"
                >
                  খুলুন
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== সমস্যা লেখার ফর্ম ==================== */}
      {screen === 'prechat' && (
        <div className="flex-1 flex flex-col bg-white">
          <header className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setScreen('welcome')}
                aria-label="পিছনে যান"
                className="p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <BrandGlobeIcon size="sm" />
              <span className="text-[15px] font-semibold text-slate-900">
                {DEFAULT_DESK_SETTINGS.brandName}
              </span>
            </div>
          </header>

          <form onSubmit={handleSubmitPrechat} className="flex-1 flex flex-col p-5">
            <p className="text-[16px] font-medium text-slate-700 mb-5">এখানে আপনার সমস্যা লিখুন</p>

            <label className="text-[13px] font-semibold text-slate-800 mb-2">
              <span className="text-red-500 mr-1">*</span>বার্তা
            </label>
            <textarea
              required
              rows={4}
              maxLength={LIMITS.messageText}
              value={prechatMessage}
              onChange={(e) => setPrechatMessage(e.target.value)}
              placeholder="অনুগ্রহ করে আপনার বার্তা লিখুন"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/30 focus:border-[#6d63ff] resize-none"
            />

            <label className="text-[13px] font-medium text-slate-700 mt-4 mb-1.5">
              গেম অ্যাকাউন্ট আইডি <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
            </label>
            <input
              type="text"
              maxLength={LIMITS.gameId}
              value={gameId}
              onChange={(e) => setGameId(e.target.value)}
              placeholder="যেমন: cv666_user01"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/30 focus:border-[#6d63ff]"
            />

            {errorMsg && <p className="mt-3 text-[13px] text-red-600">{errorMsg}</p>}

            <div className="mt-auto pt-5">
              <button
                type="submit"
                disabled={submitting || !prechatMessage.trim()}
                className="w-full py-3 px-4 rounded-full widget-btn-gradient text-white text-[15px] font-semibold transition-all disabled:opacity-50 active:scale-[0.99]"
              >
                {submitting ? 'পাঠানো হচ্ছে…' : 'জমা দিন'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== লাইভ চ্যাট স্ক্রিন ==================== */}
      {screen === 'chat' && (
        <div className="flex-1 flex flex-col bg-white min-h-0">
          <header className="px-4 py-3 border-b border-slate-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setScreen('welcome')}
                aria-label="হোমে ফিরে যান"
                className="p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <BrandGlobeIcon size="sm" />
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-slate-900 truncate">
                  {DEFAULT_DESK_SETTINGS.brandName} লাইভডেস্ক
                </div>
                {session && (
                  <div className="text-[11px] text-slate-500 font-mono">#{session.shortCode}</div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleStartNewConversation()}
              title="নতুন কথোপকথন"
              aria-label="নতুন কথোপকথন"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          {session && session.status !== 'open' && (
            <div className="px-4 py-2 bg-[#f5f4ff] border-b border-[#e6e4ff] text-[12px] text-[#4c42c4] shrink-0">
              {session.status === 'waiting_agent'
                ? 'আপনার বার্তা সাপোর্ট অ্যাডমিনের কাছে পাঠানো হয়েছে। উত্তরের জন্য অপেক্ষা করুন…'
                : 'এই কথোপকথনটি সমাধান হিসেবে বন্ধ করা হয়েছে।'}
            </div>
          )}

          <div className="flex-1 overflow-y-auto slim-scroll px-4 py-4 space-y-4 min-h-0">
            <div className="text-center text-[11px] font-medium text-slate-400">
              {formatShortDateBn(messages[0]?.createdAt)}
            </div>

            {messages.map((msg) => {
              if (msg.senderRole === 'customer') {
                return (
                  <div key={msg.id} className="flex flex-col items-end">
                    <div className="max-w-[85%] bg-[#f1f0fb] text-slate-900 rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-[14px] leading-relaxed break-words">
                      <div className="flex items-center gap-2 flex-wrap">
                        {msg.isButton && (
                          <span className="bg-[#dedee6] text-slate-900 text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0">
                            বাটন
                          </span>
                        )}
                        <span className="whitespace-pre-line">{msg.text}</span>
                      </div>
                      {msg.attachmentName && (
                        <div className="mt-1.5 text-[11px] text-slate-600 flex items-center gap-1">
                          <ImageUp className="w-3 h-3 shrink-0" />
                          <span className="truncate">{msg.attachmentName}</span>
                        </div>
                      )}
                    </div>
                    <span className="mt-1 text-[10px] text-slate-400">
                      {formatShortTimeBn(msg.createdAt)}
                    </span>
                  </div>
                );
              }

              const flow = msg.quickReplyFlowKey ? flowMap.get(msg.quickReplyFlowKey) : undefined;
              const isAgent = msg.senderRole === 'agent';

              return (
                <div key={msg.id} className="flex items-start gap-2.5">
                  {isAgent ? (
                    <div className="w-6 h-6 rounded-full bg-[#5c52e6] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                      অ
                    </div>
                  ) : (
                    <LiveAgentIcon />
                  )}

                  <div className="min-w-0 flex-1 max-w-[88%]">
                    <div className="flex items-center gap-2 text-[12px] text-slate-500 mb-1">
                      <span className="font-medium text-slate-700 truncate">{msg.senderName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatShortTimeBn(msg.createdAt)}
                      </span>
                    </div>

                    <p
                      className={`text-[14px] leading-[1.6] whitespace-pre-line break-words ${
                        isAgent
                          ? 'bg-[#f4f3ff] border border-[#e3e0ff] rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-slate-900'
                          : 'text-slate-900'
                      }`}
                    >
                      {msg.text}
                    </p>

                    {flow && (flow.buttons.length > 0 || flow.flowKey === 'password_withdraw') && session?.status !== 'resolved' && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {flow.flowKey === 'password_withdraw' &&
                          !session?.resetCompleted &&
                          session?.approvalStatus !== 'pending' &&
                          session?.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => void handleOpenResetForm()}
                            className="text-left text-[13px] font-semibold text-white bg-[#5c52e6] hover:bg-[#4c42c4] rounded-full px-3.5 py-1.5 transition-colors leading-snug"
                          >
                            🔐 পাসওয়ার্ড রিসেট ফর্ম খুলুন
                          </button>
                        )}
                        {flow.buttons.map((btn, idx) => (
                          <button
                            key={`${msg.id}_${idx}`}
                            type="button"
                            onClick={() => void handleSendQuickButton(btn.label, btn.nextFlowKey)}
                            className="text-left text-[13px] font-medium text-[#5c52e6] bg-white border border-[#d4d1ff] hover:bg-[#f4f3ff] hover:border-[#b7b1ff] rounded-full px-3.5 py-1.5 transition-colors leading-snug"
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {!isAgent && (
                      <div className="mt-2 flex items-center gap-2.5 text-slate-400">
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.text)}
                          title={copiedId === msg.id ? 'কপি হয়েছে' : 'কপি করুন'}
                          aria-label="কপি করুন"
                          className="hover:text-slate-700 transition-colors"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {msg.quickReplyFlowKey && (
                          <button
                            type="button"
                            onClick={() => void handleReplay(msg.quickReplyFlowKey)}
                            title="আবার অপশন দেখুন"
                            aria-label="আবার অপশন দেখুন"
                            className="hover:text-slate-700 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isBotTyping && (
              <div className="flex items-center gap-2" aria-label="টাইপ করা হচ্ছে">
                <div className="bg-slate-100 rounded-2xl px-3.5 py-2.5 inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 typing-dot" />
                </div>
              </div>
            )}

            {session?.awaitingResetForm && session.status !== 'resolved' && (
              <PasswordResetForm
                token={token}
                onSessionUpdate={(next) => setSession(next)}
                onCancel={() =>
                  setSession((prev) => (prev ? { ...prev, awaitingResetForm: false } : prev))
                }
              />
            )}

            {/* ৩ডি লাইভ অ্যাডমিন অনুমোদন প্রগ্রেস কার্ড */}
            {session?.approvalStatus === 'pending' && (
              <div className="pending-card-3d rounded-2xl p-5 space-y-4">
                <div className="flex flex-col items-center text-center pt-1">
                  <div className="relative flex items-center justify-center mb-3.5">
                    <span
                      className="pending-ring-3d absolute w-14 h-14 rounded-2xl bg-[#6d63ff]/35"
                      aria-hidden="true"
                    />
                    <div className="pending-cube-3d relative w-14 h-14 rounded-2xl flex items-center justify-center text-white">
                      <Clock3 className="w-7 h-7 drop-shadow-sm" />
                    </div>
                  </div>

                  <div className="text-[11px] font-mono font-bold tracking-wider text-[#5c52e6] uppercase">
                    PENDING · #{session.shortCode}
                  </div>
                  <h4 className="mt-1 text-[15px] font-bold text-slate-900">
                    অনুমোদনের অপেক্ষায় (পেন্ডিং)
                  </h4>
                  <p className="mt-1 text-[12px] text-slate-600 leading-relaxed max-w-[270px]">
                    আপনার ফর্ম সফলভাবে জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন করলেই এখানে এবং ইমেইলে নিশ্চিতকরণ বার্তা দেখানো হবে।
                  </p>
                </div>

                {/* 3D glossy progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="text-[#4c42c4]">যাচাই অগ্রগতি</span>
                    <span className="font-mono text-[#5c52e6] tabular-nums">৬৫%</span>
                  </div>
                  <div className="progress-track-3d w-full h-3 rounded-full p-0.5">
                    <div
                      className="progress-fill-3d h-full rounded-full transition-all duration-500"
                      style={{ width: '65%' }}
                    />
                  </div>
                </div>

                {/* 3-step depth nodes */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="bg-white/90 border border-emerald-200 rounded-xl py-2 px-1.5 text-center shadow-[0_3px_0_rgba(16,185,129,0.16)]">
                    <div className="text-[10px] font-bold text-emerald-700">১. তথ্য ও OTP</div>
                    <div className="text-[10px] text-emerald-600 mt-0.5">সম্পন্ন ✓</div>
                  </div>
                  <div className="bg-white border border-[#b9b4ff] rounded-xl py-2 px-1.5 text-center shadow-[0_3px_0_rgba(92,82,230,0.22)]">
                    <div className="text-[10px] font-bold text-[#4c42c4]">২. পর্যালোচনা</div>
                    <div className="text-[10px] text-[#5c52e6] mt-0.5">চলমান…</div>
                  </div>
                  <div className="bg-white/60 border border-slate-200/80 rounded-xl py-2 px-1.5 text-center">
                    <div className="text-[10px] font-semibold text-slate-400">৩. অনুমোদন</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">অপেক্ষায়</div>
                  </div>
                </div>
              </div>
            )}

            {session?.approvalStatus === 'approved' && (
              <div className="approved-card-3d rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-[0_4px_0_#047857] shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block text-[13px] font-bold leading-tight">অনুরোধ অনুমোদিত হয়েছে</span>
                      <span className="text-[11px] font-mono text-emerald-700">#{session.shortCode}</span>
                    </div>
                  </div>
                  <span className="text-[12px] font-mono font-bold text-emerald-700 tabular-nums">
                    ১০০%
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-emerald-200/80 p-0.5 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 w-full transition-all duration-500" />
                </div>
                <p className="text-[12px] text-emerald-900 leading-relaxed">
                  {session.approvalNote || 'আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধ অ্যাডমিন কর্তৃক অনুমোদিত হয়েছে।'}
                </p>
              </div>
            )}

            {session?.approvalStatus === 'rejected' && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-red-800">
                  <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span className="text-[13px] font-semibold">অনুরোধটি বাতিল হয়েছে</span>
                </div>
                <p className="text-[12px] text-red-700 leading-relaxed">
                  {session.approvalNote || 'প্রদত্ত তথ্য যাচাই করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'}
                </p>
                <button
                  type="button"
                  onClick={() => void handleOpenResetForm()}
                  className="text-[12px] font-semibold text-[#5c52e6] hover:underline"
                >
                  পুনরায় ফর্ম পূরণ করুন
                </button>
              </div>
            )}

            {session?.status === 'resolved' && (
              <form
                onSubmit={handleSubmitRating}
                className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3"
              >
                <div className="text-[13px] font-semibold text-slate-900">
                  {session.rating
                    ? `আপনার মতামতের জন্য ধন্যবাদ (${session.rating}/৫)`
                    : 'আমাদের সেবা কেমন লেগেছে?'}
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRatingValue(star)}
                      aria-label={`${star} স্টার দিন`}
                      className="p-1"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= ratingValue
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={LIMITS.ratingFeedback}
                  value={ratingFeedback}
                  onChange={(e) => setRatingFeedback(e.target.value)}
                  placeholder="আপনার মন্তব্য লিখুন (ঐচ্ছিক)…"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/30"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={ratingSubmitting}
                    className="px-4 py-1.5 rounded-lg bg-[#5c52e6] text-white text-[12px] font-medium hover:bg-[#4c42c4] disabled:opacity-50"
                  >
                    {ratingSubmitting ? 'সংরক্ষণ হচ্ছে…' : 'রেটিং জমা দিন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartNewConversation()}
                    className="text-[12px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    নতুন চ্যাট শুরু করুন
                  </button>
                </div>
              </form>
            )}

            <div ref={threadEndRef} />
          </div>

          {errorMsg && (
            <div className="px-4 py-1.5 bg-red-50 text-red-700 text-[12px] border-t border-red-100">
              {errorMsg}
            </div>
          )}

          {/* বার্তা লেখার বক্স */}
          <div className="px-3.5 py-3 border-t border-slate-100 bg-white relative shrink-0">
            {showEmojiPicker && (
              <div className="absolute bottom-[68px] right-4 bg-white border border-slate-200 rounded-xl shadow-lg p-2 grid grid-cols-6 gap-1 z-20">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setComposerText((prev) => `${prev}${em}`);
                      setShowEmojiPicker(false);
                    }}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-base"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {pendingAttachment && (
              <div className="mb-2 flex items-center justify-between bg-[#f4f3ff] border border-[#dfdcff] rounded-lg px-2.5 py-1 text-[12px] text-[#4c42c4]">
                <span className="truncate flex items-center gap-1.5">
                  <ImageUp className="w-3.5 h-3.5 shrink-0" />
                  {pendingAttachment}
                </span>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  className="ml-2 hover:text-slate-900"
                  aria-label="সংযুক্ত ফাইল সরান"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 border border-slate-200 rounded-2xl pl-3.5 pr-1.5 py-1.5 focus-within:border-[#6d63ff] focus-within:ring-2 focus-within:ring-[#6d63ff]/15 transition-all">
              <input
                type="text"
                disabled={session?.status === 'resolved'}
                maxLength={LIMITS.messageText}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  session?.status === 'resolved'
                    ? 'কথোপকথনটি বন্ধ হয়েছে'
                    : 'একটি বার্তা লিখুন…'
                }
                className="flex-1 min-w-0 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:bg-transparent disabled:text-slate-400"
              />

              <button
                type="button"
                disabled={session?.status === 'resolved'}
                onClick={() => setShowEmojiPicker((prev) => !prev)}
                aria-label="ইমোজি যুক্ত করুন"
                className="p-1.5 text-slate-500 hover:text-slate-800 rounded-full hover:bg-slate-100 disabled:opacity-40"
              >
                <Smile className="w-4 h-4" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={session?.status === 'resolved'}
                onClick={() => fileInputRef.current?.click()}
                aria-label="স্ক্রিনশট সংযুক্ত করুন"
                className="p-1.5 text-slate-500 hover:text-slate-800 rounded-full hover:bg-slate-100 disabled:opacity-40"
              >
                <ImageUp className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={
                  session?.status === 'resolved' ||
                  (!composerText.trim() && !pendingAttachment)
                }
                onClick={() => void handleSendMessage()}
                aria-label="পাঠান"
                className="w-8 h-8 rounded-full bg-[#b6b1ff] hover:bg-[#5c52e6] disabled:opacity-50 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
