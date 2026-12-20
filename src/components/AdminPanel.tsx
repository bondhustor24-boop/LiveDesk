import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Clock3,
  FileSpreadsheet,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  initSheetsAuth,
  signInForSheets,
  signOutSheets,
} from '../lib/googleSheetsAuth';
import type { FormSubmissionRecord } from '../types';
import { GoogleSheetsModal } from './GoogleSheetsModal';

type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

export function AdminPanel() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionBusyCode, setActionBusyCode] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = initSheetsAuth(
      (signedUser, token) => {
        setUser(signedUser);
        setAccessToken(token);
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

  const loadSubmissions = async (token: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/reset/submissions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAccessToken(null);
        setErrorMsg('অননুমোদিত অ্যাকাউন্ট। অনুগ্রহ করে অ্যাডমিন Gmail দিয়ে সাইন ইন করুন।');
        return;
      }
      const data = (await res.json()) as {
        submissions?: FormSubmissionRecord[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'ডেটা লোড করা যায়নি।');
        return;
      }
      setSubmissions(data.submissions || []);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (accessToken && !needsAuth) {
      void loadSubmissions(accessToken);
    }
  }, [accessToken, needsAuth]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const result = await signInForSheets();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
    } catch {
      setErrorMsg('সাইন-ইন বাতিল বা ব্লক হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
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
    setNotice(null);
    setErrorMsg(null);
  };

  const handleApprove = async (shortCode: string) => {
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
        setErrorMsg(data.error || 'অনুমোদন করা যায়নি।');
        return;
      }
      if (data.submissions) setSubmissions(data.submissions);
      setNotice(`টিকিট #${shortCode} সফলভাবে অনুমোদিত হয়েছে।`);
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
      setNotice(`টিকিট #${code} বাতিল করা হয়েছে।`);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setActionBusyCode(null);
    }
  };

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const s of submissions) {
      if (s.approvalStatus === 'pending') pending += 1;
      else if (s.approvalStatus === 'approved') approved += 1;
      else if (s.approvalStatus === 'rejected') rejected += 1;
    }
    return { total: submissions.length, pending, approved, rejected };
  }, [submissions]);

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

  if (isCheckingAuth) {
    return (
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#5c52e6] mx-auto" />
        <p className="mt-2.5 text-[13px] text-slate-500">অ্যাডমিন যাচাই করা হচ্ছে…</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="w-full max-w-[420px] bg-white rounded-2xl border border-slate-200 shadow-[0_14px_40px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="px-6 py-5 bg-gradient-to-r from-[#5c52e6] to-[#746bff] text-white text-center">
          <div className="w-11 h-11 rounded-2xl bg-white/18 border border-white/25 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-[18px] font-bold">Cv666 অ্যাডমিন প্যানেল</h1>
          <p className="text-[12px] text-white/85 mt-1">
            সংরক্ষিত ফর্ম ডেটা দেখতে ও অনুমোদন করতে সাইন ইন করুন
          </p>
        </div>

        <div className="p-6 text-center space-y-4">
          <p className="text-[13px] text-slate-600 leading-relaxed">
            শুধুমাত্র অনুমোদিত অ্যাডমিন Google অ্যাকাউন্ট দিয়ে প্রবেশ করা যাবে। নিরাপত্তার জন্য কোনো পাসওয়ার্ড বা OTP কোড সংরক্ষণ বা প্রদর্শন করা হয় না।
          </p>

          {errorMsg && (
            <p className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={isLoggingIn}
            onClick={() => void handleLogin()}
            className="mx-auto inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-xl shadow-xs hover:bg-slate-50 text-[14px] font-medium text-slate-800 disabled:opacity-50"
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

  const statusBadge = (status: FormSubmissionRecord['approvalStatus']) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" /> অনুমোদিত
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold">
          <XCircle className="w-3 h-3" /> বাতিল
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f4f3ff] border border-[#d6d2ff] text-[#4c42c4] text-[11px] font-semibold">
        <Clock3 className="w-3 h-3" /> অপেক্ষমাণ
      </span>
    );
  };

  return (
    <div className="w-full max-w-5xl bg-white rounded-2xl border border-slate-200 shadow-[0_14px_40px_rgba(15,23,42,0.08)] overflow-hidden flex flex-col max-h-[calc(100vh-32px)]">
      {/* Header */}
      <header className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#5c52e6] to-[#746bff] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[16px] font-bold text-slate-900 leading-tight">
              Cv666 অ্যাডমিন প্যানেল
            </h1>
            <p className="text-[12px] text-slate-500 truncate">{user?.email}</p>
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
            onClick={() => accessToken && void loadSubmissions(accessToken)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[12px] font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            রিফ্রেশ
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            বের হন
          </button>
        </div>
      </header>

      <div className="p-5 overflow-y-auto slim-scroll space-y-5 flex-1">
        {/* KPI Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-medium text-slate-500">মোট জমা ফর্ম</div>
            <div className="text-[22px] font-bold text-slate-900 font-mono tabular-nums mt-1">
              {counts.total}
            </div>
          </div>
          <div className="rounded-xl border border-[#dad6ff] bg-[#f7f6ff] p-3.5">
            <div className="text-[11px] font-medium text-[#4c42c4]">অপেক্ষমাণ (পেন্ডিং)</div>
            <div className="text-[22px] font-bold text-[#4c42c4] font-mono tabular-nums mt-1">
              {counts.pending}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-medium text-emerald-700">অনুমোদিত</div>
            <div className="text-[22px] font-bold text-emerald-700 font-mono tabular-nums mt-1">
              {counts.approved}
            </div>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5">
            <div className="text-[11px] font-medium text-red-700">বাতিল</div>
            <div className="text-[22px] font-bold text-red-700 font-mono tabular-nums mt-1">
              {counts.rejected}
            </div>
          </div>
        </div>

        {/* Filter & Search bar */}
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
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
                  statusFilter === key
                    ? 'bg-[#5c52e6] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="টিকিট, নাম বা ইমেইল খুঁজুন…"
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6]"
            />
          </div>
        </div>

        {errorMsg && (
          <p className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
            {errorMsg}
          </p>
        )}
        {notice && (
          <p className="text-[12px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
            {notice}
          </p>
        )}

        {/* Inline Reject Reason Drawer */}
        {rejectTarget && (
          <div className="border border-red-200 bg-red-50 rounded-xl p-4 space-y-2.5">
            <div className="text-[13px] font-semibold text-red-900">
              টিকিট #{rejectTarget} বাতিলের কারণ (ঐচ্ছিক)
            </div>
            <input
              type="text"
              maxLength={300}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="যেমন: ই-ওয়ালেট নাম ও অ্যাকাউন্ট তথ্য মেলেনি"
              className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-red-200"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectReason('');
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12px] font-medium text-slate-700"
              >
                ফিরে যান
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReject()}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-[12px] font-semibold hover:bg-red-700"
              >
                বাতিল নিশ্চিত করুন
              </button>
            </div>
          </div>
        )}

        {/* Submissions Table / Empty State */}
        {loading && submissions.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-slate-500">ডেটা লোড হচ্ছে…</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-[13px] text-slate-500">
            কোনো সংরক্ষিত ফর্ম রেকর্ড পাওয়া যায়নি।
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px] min-w-[760px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-3">টিকিট</th>
                  <th className="py-2.5 px-3">জমা দেওয়ার সময়</th>
                  <th className="py-2.5 px-3">ইউজারনেম</th>
                  <th className="py-2.5 px-3">ই-ওয়ালেট / উত্তোলন নাম</th>
                  <th className="py-2.5 px-3">ইমেইল</th>
                  <th className="py-2.5 px-3">স্ট্যাটাস</th>
                  <th className="py-2.5 px-3 text-right">সিদ্ধান্ত</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((rec) => {
                  const isBusy = actionBusyCode === rec.shortCode;
                  return (
                    <tr key={rec.shortCode} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-mono font-semibold text-slate-900">
                        #{rec.shortCode}
                      </td>
                      <td className="py-3 px-3 text-[12px] text-slate-500 whitespace-nowrap">
                        {new Date(rec.submittedAt).toLocaleString('bn-BD')}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900">{rec.username}</td>
                      <td className="py-3 px-3 text-slate-700">{rec.walletName}</td>
                      <td className="py-3 px-3 text-[12px] text-slate-600">{rec.email}</td>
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
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {isBusy ? '…' : 'অনুমোদন'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectTarget(rec.shortCode);
                                setRejectReason('');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-200 bg-white text-red-700 text-[11px] font-semibold hover:bg-red-50 disabled:opacity-50"
                            >
                              বাতিল
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">সম্পন্ন</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-[11px] text-slate-400 text-center">
          নিরাপত্তার কারণে কোনো পাসওয়ার্ড বা OTP কোড অ্যাডমিন প্যানেল বা Google Sheet-এ সংরক্ষণ বা প্রদর্শন করা হয় না।
        </p>
      </div>

      {sheetsOpen && <GoogleSheetsModal onClose={() => setSheetsOpen(false)} />}
    </div>
  );
}
