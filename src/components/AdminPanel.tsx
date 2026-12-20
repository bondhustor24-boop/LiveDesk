import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileSpreadsheet,
  Inbox,
  Loader2,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  initAdminAuth,
  signInForAdmin,
  signOutSheets,
} from '../lib/googleSheetsAuth';
import { formatShortTimeBn } from '../lib/validation';
import type { ChatMessage, ChatSession, FormSubmissionRecord } from '../types';
import { GoogleSheetsModal } from './GoogleSheetsModal';

type AdminTab = 'submissions' | 'chats';
type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

interface AdminSessionItem {
  session: ChatSession;
  messages: ChatMessage[];
}

export function AdminPanel() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('submissions');
  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [chatItems, setChatItems] = useState<AdminSessionItem[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  const [loading, setLoading] = useState(false);
  const [actionBusyCode, setActionBusyCode] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [mismatchApproveTarget, setMismatchApproveTarget] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = initAdminAuth(
      (signedUser, idToken) => {
        setUser(signedUser);
        setAccessToken(idToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsub;
  }, []);

  const loadAllData = async (token: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [subRes, chatRes] = await Promise.all([
        fetch('/api/reset/submissions', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/sessions', { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (subRes.status === 401 || chatRes.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        const signedEmail = user?.email || '';
        setErrorMsg(
          signedEmail
            ? `আপনি ${signedEmail} দিয়ে সাইন ইন করেছেন। অনুগ্রহ করে bondhu.stor24@gmail.com দিয়ে সাইন ইন করুন।`
            : 'অননুমোদিত অ্যাকাউন্ট। অনুগ্রহ করে bondhu.stor24@gmail.com দিয়ে সাইন ইন করুন।',
        );
        return;
      }
      const subData = (await subRes.json()) as {
        submissions?: FormSubmissionRecord[];
        error?: string;
      };
      const chatData = (await chatRes.json()) as {
        items?: AdminSessionItem[];
        error?: string;
      };
      if (subRes.ok) {
        setSubmissions(subData.submissions || []);
      } else {
        setErrorMsg(subData.error || 'ফর্ম ডেটা লোড করা যায়নি।');
      }
      if (chatRes.ok) {
        const list = chatData.items || [];
        setChatItems(list);
        if (!selectedSessionId && list.length > 0) {
          setSelectedSessionId(list[0].session.id);
        }
      }
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (accessToken && !needsAuth) {
      void loadAllData(accessToken);
    }
  }, [accessToken, needsAuth]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const result = await signInForAdmin();
      setUser(result.user);
      setAccessToken(result.idToken);
      setNeedsAuth(false);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `এই ডোমেইনটি (${window.location.hostname}) Firebase Auth Authorized Domains-এ যুক্ত করা নেই। Firebase Console → Authentication → Settings → Authorized domains-এ এটি যোগ করুন।`,
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('ব্রাউজার সাইন-ইন পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।');
      } else if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('সাইন-ইন পপ-আপ বন্ধ করা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
      } else {
        setErrorMsg('সাইন-ইন সম্পন্ন করা যায়নি। অনুগ্রহ করে bondhu.stor24@gmail.com দিয়ে আবার চেষ্টা করুন।');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await signOutSheets();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setSubmissions([]);
    setChatItems([]);
    setSelectedSessionId(null);
    setNotice(null);
    setErrorMsg(null);
  };

  const handleApprove = async (shortCode: string, confirmMismatch = false) => {
    if (!accessToken) return;
    setActionBusyCode(shortCode);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/submissions/${encodeURIComponent(shortCode)}/approve`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ confirmMismatch }),
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        return;
      }
      const data = (await res.json()) as {
        code?: string;
        submissions?: FormSubmissionRecord[];
        error?: string;
      };
      if (res.status === 409 && data.code === 'CURRENT_PASSWORD_MISMATCH') {
        setMismatchApproveTarget(shortCode);
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'অনুমোদন করা যায়নি।');
        return;
      }
      setMismatchApproveTarget(null);
      if (data.submissions) setSubmissions(data.submissions);
      setNotice(`টিকিট #${shortCode} সফলভাবে APPROVE করা হয়েছে। নতুন পাসওয়ার্ড কার্যকর হয়েছে।`);
      void loadAllData(accessToken);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setActionBusyCode(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!accessToken || !rejectTarget) return;
    const code = rejectTarget;
    setActionBusyCode(code);
    setRejectTarget(null);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/submissions/${encodeURIComponent(code)}/reject`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        return;
      }
      const data = (await res.json()) as {
        submissions?: FormSubmissionRecord[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'বাতিল করা যায়নি।');
        return;
      }
      if (data.submissions) setSubmissions(data.submissions);
      setRejectReason('');
      setNotice(`টিকিট #${code} বাতিল (CANCEL) করা হয়েছে। পুরোনো পাসওয়ার্ড অপরিবর্তিত রয়েছে।`);
      void loadAllData(accessToken);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setActionBusyCode(null);
    }
  };

  const handleSendAdminReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedSessionId || !replyDraft.trim()) return;
    setChatBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/sessions/${encodeURIComponent(selectedSessionId)}/reply`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: replyDraft.trim() }),
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        return;
      }
      const data = (await res.json()) as {
        session?: ChatSession;
        messages?: ChatMessage[];
        error?: string;
      };
      if (!res.ok || !data.session) {
        setErrorMsg(data.error || 'উত্তর পাঠানো যায়নি।');
        return;
      }
      setReplyDraft('');
      setChatItems((prev) =>
        prev.map((item) =>
          item.session.id === data.session!.id
            ? { session: data.session!, messages: data.messages || item.messages }
            : item,
        ),
      );
      setNotice(`টিকিট #${data.session.shortCode}-এ উত্তর পাঠানো হয়েছে।`);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setChatBusy(false);
    }
  };

  const handleCloseChat = async (sessionId: string) => {
    if (!accessToken) return;
    setChatBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}/close`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await res.json()) as {
        session?: ChatSession;
        messages?: ChatMessage[];
        error?: string;
      };
      if (!res.ok || !data.session) {
        setErrorMsg(data.error || 'টিকিট বন্ধ করা যায়নি।');
        return;
      }
      setChatItems((prev) =>
        prev.map((item) =>
          item.session.id === data.session!.id
            ? { session: data.session!, messages: data.messages || item.messages }
            : item,
        ),
      );
      setNotice(`টিকিট #${data.session.shortCode} সমাধান হিসেবে বন্ধ করা হয়েছে।`);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setChatBusy(false);
    }
  };

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let mismatchPending = 0;
    for (const s of submissions) {
      if (s.approvalStatus === 'pending') {
        pending += 1;
        if (s.currentPasswordMatch === 'mismatch') mismatchPending += 1;
      } else if (s.approvalStatus === 'approved') approved += 1;
      else if (s.approvalStatus === 'rejected') rejected += 1;
    }
    const waitingChats = chatItems.filter((c) => c.session.status === 'waiting_agent').length;
    return {
      total: submissions.length,
      pending,
      approved,
      rejected,
      mismatchPending,
      waitingChats,
    };
  }, [submissions, chatItems]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter !== 'all' && s.approvalStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        s.shortCode.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        s.walletName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
      );
    });
  }, [submissions, statusFilter, searchQuery]);

  const selectedChat = useMemo(
    () => chatItems.find((item) => item.session.id === selectedSessionId) || null,
    [chatItems, selectedSessionId],
  );

  if (isCheckingAuth) {
    return (
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#5c52e6] mx-auto" />
        <p className="mt-2.5 text-[14px] text-slate-600">অ্যাডমিন যাচাই করা হচ্ছে…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="w-full max-w-[420px] bg-white rounded-2xl border border-slate-200 shadow-[0_14px_40px_rgba(15,23,42,0.08)] overflow-hidden mx-3">
        <div className="px-6 py-5 bg-gradient-to-r from-[#5c52e6] to-[#746bff] text-white text-center">
          <div className="w-11 h-11 rounded-2xl bg-white/18 border border-white/25 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-[19px] font-bold">Cv666 অ্যাডমিন প্যানেল</h1>
          <p className="text-[13px] text-white/90 mt-1">
            সব ফর্ম ডেটা, অনুমোদন ও লাইভ চ্যাট নিয়ন্ত্রণ করুন
          </p>
        </div>

        <div className="p-6 text-center space-y-4">
          <p className="text-[14px] text-slate-700 leading-relaxed">
            শুধুমাত্র অনুমোদিত অ্যাডমিন Google অ্যাকাউন্ট দিয়ে প্রবেশ করা যাবে। নিরাপত্তার জন্য কোনো পাসওয়ার্ড বা OTP কোড সংরক্ষণ বা প্রদর্শন করা হয় না।
          </p>

          {errorMsg && (
            <p className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={isLoggingIn}
            onClick={() => void handleLogin()}
            className="mx-auto inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-xl shadow-xs hover:bg-slate-50 text-[14px] font-semibold text-slate-800 disabled:opacity-50"
          >
            <svg className="w-5 h-5" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            {isLoggingIn ? 'সংযুক্ত হচ্ছে…' : 'Sign in with Google'}
          </button>
        </div>
      </div>
    );
  }

  const passwordMatchBadge = (match?: FormSubmissionRecord['currentPasswordMatch']) => {
    if (match === 'matched') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" /> মিলেছে
        </span>
      );
    }
    if (match === 'mismatch') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 border border-rose-300 text-rose-800 text-[12px] font-bold">
          <AlertTriangle className="w-3.5 h-3.5" /> মেলেনি (CANCEL)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium">
        প্রথমবার
      </span>
    );
  };

  const statusBadge = (status: FormSubmissionRecord['approvalStatus']) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5" /> অনুমোদিত
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-[12px] font-semibold">
          <XCircle className="w-3.5 h-3.5" /> বাতিল
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f4f3ff] border border-[#d6d2ff] text-[#4c42c4] text-[12px] font-semibold">
        <Clock3 className="w-3.5 h-3.5" /> অপেক্ষমাণ
      </span>
    );
  };

  return (
    <div className="w-full max-w-6xl bg-white sm:rounded-2xl border border-slate-200 shadow-[0_14px_40px_rgba(15,23,42,0.08)] overflow-hidden flex flex-col min-h-[100dvh] sm:min-h-0 sm:max-h-[calc(100vh-32px)]">
      {/* Header */}
      <header className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#5c52e6] to-[#746bff] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[16px] font-bold text-slate-900 leading-tight">
              Cv666 অ্যাডমিন কন্ট্রোল প্যানেল
            </h1>
            <p className="text-[12px] text-slate-600 truncate">{user?.email}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSheetsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[12px] font-semibold hover:bg-emerald-100 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Google Sheets সিঙ্ক
          </button>
          <button
            type="button"
            disabled={loading || !accessToken}
            onClick={() => accessToken && void loadAllData(accessToken)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[12px] font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sheet সিঙ্ক / রিফ্রেশ
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-slate-600 hover:text-red-600 hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            বের হন
          </button>
        </div>
      </header>

      {/* Main Navigation Tabs */}
      <nav className="px-4 sm:px-5 pt-2.5 border-b border-slate-100 flex items-center gap-2 shrink-0 bg-slate-50/50">
        <button
          type="button"
          onClick={() => setActiveTab('submissions')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors ${
            activeTab === 'submissions'
              ? 'border-[#5c52e6] text-[#4c42c4]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Inbox className="w-4 h-4" />
          ফর্ম রেকর্ড ({counts.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('chats')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors ${
            activeTab === 'chats'
              ? 'border-[#5c52e6] text-[#4c42c4]'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          লাইভ চ্যাট ({chatItems.length})
          {counts.waitingChats > 0 && (
            <span className="px-1.5 py-0.5 text-[11px] font-mono bg-[#5c52e6] text-white rounded-full">
              {counts.waitingChats}
            </span>
          )}
        </button>
      </nav>

      <div className="p-4 sm:p-5 overflow-y-auto slim-scroll space-y-4 flex-1">
        {errorMsg && (
          <p className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
            {errorMsg}
          </p>
        )}
        {notice && (
          <p className="text-[13px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
            {notice}
          </p>
        )}

        {/* ==================== ফর্ম রেকর্ড ট্যাব ==================== */}
        {activeTab === 'submissions' && (
          <>
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-[13px] text-indigo-950 flex items-start gap-2.5 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[#5c52e6] shrink-0 mt-0.5" />
              <div>
                <strong>Admin-নিয়ন্ত্রিত পাসওয়ার্ড পরিবর্তন:</strong> আপনি <strong>APPROVE</strong> না করা পর্যন্ত কোনো ইউজারের পুরোনো পাসওয়ার্ড পরিবর্তন হয় না। বর্তমান পাসওয়ার্ড <strong>মেলেনি</strong> দেখালে সঙ্গে সঙ্গে <strong>CANCEL</strong> করুন। Google Sheet-এর স্ট্যাটাস ড্রপডাউন পরিবর্তন করেও <strong>Sheet সিঙ্ক</strong> চাপলে সিদ্ধান্ত কার্যকর হবে।
              </div>
            </div>

            {counts.mismatchPending > 0 && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-900 flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  সতর্কতা: <strong>{counts.mismatchPending}</strong>টি অপেক্ষমাণ আবেদনে বর্তমান পাসওয়ার্ড মেলেনি। যাচাই করে বাতিল (CANCEL) করুন।
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-[12px] font-medium text-slate-600">মোট জমা ফর্ম</div>
                <div className="text-[22px] font-bold text-slate-900 font-mono tabular-nums mt-1">
                  {counts.total}
                </div>
              </div>
              <div className="rounded-xl border border-[#dad6ff] bg-[#f7f6ff] p-3.5">
                <div className="text-[12px] font-medium text-[#4c42c4]">অপেক্ষমাণ (পেন্ডিং)</div>
                <div className="text-[22px] font-bold text-[#4c42c4] font-mono tabular-nums mt-1">
                  {counts.pending}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="text-[12px] font-medium text-emerald-700">অনুমোদিত</div>
                <div className="text-[22px] font-bold text-emerald-700 font-mono tabular-nums mt-1">
                  {counts.approved}
                </div>
              </div>
              <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5">
                <div className="text-[12px] font-medium text-red-700">বাতিল</div>
                <div className="text-[22px] font-bold text-red-700 font-mono tabular-nums mt-1">
                  {counts.rejected}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    ['all', 'সব'],
                    ['pending', 'অপেক্ষমাণ'],
                    ['approved', 'অনুমোদিত'],
                    ['rejected', 'বাতিল'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
                      statusFilter === key
                        ? 'bg-[#5c52e6] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="টিকিট, নাম বা ইমেইল খুঁজুন…"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6]"
                />
              </div>
            </div>

            {mismatchApproveTarget && (
              <div className="border border-rose-300 bg-rose-50 rounded-xl p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-rose-900">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="text-[13px] leading-relaxed">
                    <div className="font-bold text-[14px]">
                      সতর্কতা: টিকিট #{mismatchApproveTarget}-এর বর্তমান পাসওয়ার্ড মেলেনি!
                    </div>
                    <p className="mt-0.5">
                      ইউজারের দেওয়া বর্তমান পাসওয়ার্ডটি সংরক্ষিত হ্যাশের সাথে মেলেনি। নিরাপত্তার জন্য এই আবেদনটি <strong>CANCEL</strong> করা উচিত। আপনি কি নিশ্চিতভাবে CANCEL করতে চান?
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMismatchApproveTarget(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700"
                  >
                    বন্ধ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const code = mismatchApproveTarget;
                      setMismatchApproveTarget(null);
                      setRejectTarget(code);
                      setRejectReason('বর্তমান পাসওয়ার্ড মেলেনি — নিরাপত্তার কারণে CANCEL করা হয়েছে।');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[13px] font-semibold hover:bg-rose-700"
                  >
                    CANCEL করুন (প্রস্তাবিত)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprove(mismatchApproveTarget, true)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-emerald-800 text-[12px] font-semibold hover:bg-emerald-50"
                  >
                    তবুও APPROVE করুন
                  </button>
                </div>
              </div>
            )}

            {rejectTarget && (
              <div className="border border-red-200 bg-red-50 rounded-xl p-4 space-y-2.5">
                <div className="text-[14px] font-semibold text-red-900">
                  টিকিট #{rejectTarget} বাতিলের (CANCEL) কারণ (ঐচ্ছিক)
                </div>
                <input
                  type="text"
                  maxLength={300}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="কারণ লিখুন (যেমন: বর্তমান পাসওয়ার্ড মেলেনি)"
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-red-200"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(null);
                      setRejectReason('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700"
                  >
                    ফিরে যান
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmReject()}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-[13px] font-semibold hover:bg-red-700"
                  >
                    CANCEL নিশ্চিত করুন
                  </button>
                </div>
              </div>
            )}

            {loading && submissions.length === 0 ? (
              <div className="py-12 text-center text-[14px] text-slate-500">ডেটা লোড হচ্ছে…</div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-[14px] text-slate-600">
                কোনো সংরক্ষিত ফর্ম রেকর্ড পাওয়া যায়নি।
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px] min-w-[920px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[12px] font-semibold text-slate-700">
                      <th className="py-2.5 px-3">টিকিট</th>
                      <th className="py-2.5 px-3">জমা দেওয়ার সময়</th>
                      <th className="py-2.5 px-3">ইউজারনেম</th>
                      <th className="py-2.5 px-3">ই-ওয়ালেট / উত্তোলন নাম</th>
                      <th className="py-2.5 px-3">ইমেইল</th>
                      <th className="py-2.5 px-3">বর্তমান পাসওয়ার্ড</th>
                      <th className="py-2.5 px-3">স্ট্যাটাস</th>
                      <th className="py-2.5 px-3 text-right">Admin সিদ্ধান্ত</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((rec) => {
                      const isBusy = actionBusyCode === rec.shortCode;
                      const isMismatchPending =
                        rec.approvalStatus === 'pending' && rec.currentPasswordMatch === 'mismatch';
                      return (
                        <tr
                          key={rec.shortCode}
                          className={
                            isMismatchPending
                              ? 'bg-rose-50/70 hover:bg-rose-50'
                              : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="py-3 px-3 font-mono font-semibold text-slate-900">
                            #{rec.shortCode}
                          </td>
                          <td className="py-3 px-3 text-[12px] text-slate-600 whitespace-nowrap">
                            {new Date(rec.submittedAt).toLocaleString('bn-BD')}
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900">{rec.username}</td>
                          <td className="py-3 px-3 text-slate-800">{rec.walletName}</td>
                          <td className="py-3 px-3 text-[13px] text-slate-700">{rec.email}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {passwordMatchBadge(rec.currentPasswordMatch)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {statusBadge(rec.approvalStatus)}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {rec.approvalStatus === 'pending' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleApprove(rec.shortCode)}
                                  className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-50 ${
                                    isMismatchPending
                                      ? 'border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  }`}
                                >
                                  {isBusy ? '…' : 'APPROVE'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setMismatchApproveTarget(null);
                                    setRejectTarget(rec.shortCode);
                                    setRejectReason(
                                      isMismatchPending
                                        ? 'বর্তমান পাসওয়ার্ড মেলেনি — নিরাপত্তার কারণে CANCEL করা হয়েছে।'
                                        : '',
                                    );
                                  }}
                                  className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-50 ${
                                    isMismatchPending
                                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                                      : 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
                                  }`}
                                >
                                  CANCEL
                                </button>
                              </div>
                            ) : (
                              <span className="text-[12px] text-slate-500">সম্পন্ন</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ==================== লাইভ চ্যাট কন্ট্রোল ট্যাব ==================== */}
        {activeTab === 'chats' && (
          <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 min-h-[420px]">
            <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[520px]">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-[13px] font-semibold text-slate-800">
                কাস্টমার কথোপকথন ({chatItems.length})
              </div>
              <div className="overflow-y-auto slim-scroll divide-y divide-slate-100 flex-1">
                {chatItems.length === 0 ? (
                  <p className="p-5 text-[13px] text-slate-500 text-center">
                    এখনও কোনো চ্যাট সেশন শুরু হয়নি।
                  </p>
                ) : (
                  chatItems.map(({ session, messages }) => {
                    const lastMsg = messages[messages.length - 1];
                    const active = selectedSessionId === session.id;
                    return (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => setSelectedSessionId(session.id)}
                        className={`w-full text-left px-3.5 py-3 transition-colors ${
                          active ? 'bg-[#f4f3ff]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-mono font-bold text-slate-900">
                            #{session.shortCode}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              session.status === 'waiting_agent'
                                ? 'bg-[#5c52e6] text-white'
                                : session.status === 'resolved'
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {session.status === 'waiting_agent'
                              ? 'অপেক্ষায়'
                              : session.status === 'resolved'
                                ? 'বন্ধ'
                                : 'সক্রিয়'}
                          </span>
                        </div>
                        <div className="text-[12px] font-medium text-slate-700 truncate mt-1">
                          {session.category}
                        </div>
                        {lastMsg && (
                          <div className="text-[12px] text-slate-500 truncate mt-0.5">
                            {lastMsg.text}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[520px]">
              {!selectedChat ? (
                <div className="flex-1 flex items-center justify-center p-8 text-[14px] text-slate-500">
                  বাম পাশ থেকে একটি কথোপকথন নির্বাচন করুন।
                </div>
              ) : (
                <>
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[14px] font-bold text-slate-900 font-mono">
                        টিকিট #{selectedChat.session.shortCode}
                      </div>
                      <div className="text-[12px] text-slate-600">
                        {selectedChat.session.category}
                      </div>
                    </div>
                    {selectedChat.session.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={chatBusy}
                        onClick={() => void handleCloseChat(selectedChat.session.id)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        সমাধান হিসেবে বন্ধ করুন
                      </button>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-3 bg-white">
                    {selectedChat.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${
                          m.senderRole === 'agent' ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed whitespace-pre-line break-words ${
                            m.senderRole === 'agent'
                              ? 'bg-[#5c52e6] text-white'
                              : m.senderRole === 'customer'
                                ? 'bg-slate-100 text-slate-900'
                                : 'bg-[#f4f3ff] border border-[#dcd8ff] text-slate-900'
                          }`}
                        >
                          {m.text}
                        </div>
                        <span className="text-[11px] text-slate-500 mt-1">
                          {m.senderName} · {formatShortTimeBn(m.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {selectedChat.session.status !== 'resolved' && (
                    <form
                      onSubmit={handleSendAdminReply}
                      className="p-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        maxLength={2000}
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder="কাস্টমারকে সরাসরি উত্তর লিখুন…"
                        className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6]"
                      />
                      <button
                        type="submit"
                        disabled={chatBusy || !replyDraft.trim()}
                        className="px-4 py-2 rounded-xl bg-[#5c52e6] text-white text-[13px] font-semibold hover:bg-[#4c42c4] disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        পাঠান
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <p className="text-[12px] text-slate-500 text-center pt-1">
          নিরাপত্তার কারণে কোনো পাসওয়ার্ড বা OTP কোড অ্যাডমিন প্যানেল বা Google Sheet-এ সংরক্ষণ বা প্রদর্শন করা হয় না।
        </p>
      </div>

      {sheetsOpen && <GoogleSheetsModal onClose={() => setSheetsOpen(false)} />}
    </div>
  );
}
