import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  LogOut,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  createSupportSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetInfo,
  initSheetsAuth,
  signInForSheets,
  signOutSheets,
  syncSubmissionsToSheet,
} from '../lib/googleSheetsAuth';
import type { FormSubmissionRecord } from '../types';

interface GoogleSheetsModalProps {
  onClose: () => void;
}

export function GoogleSheetsModal({ onClose }: GoogleSheetsModalProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [sheetInput, setSheetInput] = useState('');
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [sheetTitle, setSheetTitle] = useState<string>('');
  const [tabOptions, setTabOptions] = useState<string[]>([]);
  const [selectedTab, setSelectedTab] = useState<string>('');

  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);
  const [busy, setBusy] = useState(false);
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
    setLoadingData(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/reset/submissions', {
        headers: { Authorization: `Bearer ${token}` },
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
        setErrorMsg(data.error || 'ফর্ম ডেটা লোড করা যায়নি।');
        return;
      }
      setSubmissions(data.submissions || []);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ করা যায়নি।');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (accessToken && !needsAuth) {
      void loadSubmissions(accessToken);
    }
  }, [accessToken, needsAuth]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const result = await signInForSheets();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
    } catch {
      setErrorMsg('সাইন-ইন বাতিল বা ব্লক হয়েছে। অনুগ্রহ করে পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।');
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
    setSheetId(null);
    setTabOptions([]);
    setNotice(null);
  };

  const handleConnectSheet = async () => {
    if (!accessToken) return;
    const id = extractSpreadsheetId(sheetInput);
    if (!id) {
      setErrorMsg('সঠিক Google Sheet লিংক বা Spreadsheet ID দিন।');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const info = await fetchSpreadsheetInfo(accessToken, id);
      setSheetId(id);
      setSheetTitle(info.title);
      setTabOptions(info.sheetTitles);
      setSelectedTab(info.sheetTitles[0] || '');
      setNotice(`"${info.title}" শিটটি যুক্ত হয়েছে।`);
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        setNeedsAuth(true);
        setAccessToken(null);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'শিট যুক্ত করা যায়নি।');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSheet = async () => {
    if (!accessToken) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const created = await createSupportSpreadsheet(accessToken, 'Cv666 সাপোর্ট ফর্ম ডেটা');
      setSheetId(created.spreadsheetId);
      setSheetTitle('Cv666 সাপোর্ট ফর্ম ডেটা');
      setTabOptions([created.sheetTitle]);
      setSelectedTab(created.sheetTitle);
      setSheetInput(created.url);
      setNotice('নতুন Google Sheet তৈরি হয়েছে।');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'নতুন শিট তৈরি করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSync = async () => {
    if (!accessToken || !sheetId || !selectedTab) return;
    setConfirmSyncOpen(false);
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const count = await syncSubmissionsToSheet(
        accessToken,
        sheetId,
        selectedTab,
        submissions,
      );
      setNotice(`${count}টি ফর্ম রেকর্ড সফলভাবে Google Sheet-এ সংরক্ষিত হয়েছে।`);
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        setNeedsAuth(true);
        setAccessToken(null);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'সিঙ্ক সম্পন্ন করা যায়নি।');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Google Sheets সিঙ্ক"
    >
      <div className="w-full max-w-[440px] max-h-[90vh] bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col">
        <header className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-slate-900">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <h2 className="text-[15px] font-semibold">Google Sheets সিঙ্ক</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-5 overflow-y-auto slim-scroll space-y-4">
          {isCheckingAuth ? (
            <div className="py-10 text-center text-sm text-slate-500">যাচাই করা হচ্ছে…</div>
          ) : needsAuth ? (
            <div className="space-y-4 text-center py-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900">
                  অ্যাডমিন Google অ্যাকাউন্ট সংযুক্ত করুন
                </h3>
                <p className="mt-1.5 text-[13px] text-slate-600 leading-relaxed">
                  চ্যাট ডেস্কের ফর্ম থেকে জমা দেওয়া তথ্য (<strong>টিকিট নম্বর, ইউজারনেম, ই-ওয়ালেট নাম, ইমেইল, OTP ও অনুমোদন স্ট্যাটাস</strong>) আপনার Google Sheet-এ পাঠাতে সাইন ইন করুন।
                </p>
                <p className="mt-2 text-[12px] text-slate-500">
                  নিরাপত্তার কারণে কোনো পাসওয়ার্ড বা OTP কোড Google Sheet-এ পাঠানো হয় না।
                </p>
              </div>

              {errorMsg && <p className="text-[12px] text-red-600">{errorMsg}</p>}

              <button
                type="button"
                disabled={isLoggingIn}
                onClick={() => void handleGoogleLogin()}
                className="mx-auto inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-lg shadow-xs hover:bg-slate-50 text-[14px] font-medium text-slate-800 disabled:opacity-50"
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
          ) : (
            <>
              <div className="flex items-center justify-between text-[12px] text-slate-600 pb-3 border-b border-slate-100">
                <span className="truncate font-medium text-slate-800">{user?.email}</span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-red-600 shrink-0 ml-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  বের হন
                </button>
              </div>

              <div className="space-y-2.5">
                <label className="block text-[12px] font-semibold text-slate-700">
                  Google Sheet লিংক বা ID
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sheetInput}
                    onChange={(e) => setSheetInput(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25"
                  />
                  <button
                    type="button"
                    disabled={busy || !sheetInput.trim()}
                    onClick={() => void handleConnectSheet()}
                    className="px-3 py-2 rounded-lg bg-slate-900 text-white text-[12px] font-medium hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    যুক্ত করুন
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreateSheet()}
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5c52e6] hover:underline disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  নতুন Google Sheet তৈরি করুন
                </button>
              </div>

              {sheetId && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-slate-800 truncate">{sheetTitle}</span>
                    <a
                      href={`https://docs.google.com/spreadsheets/d/${sheetId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#5c52e6] hover:underline shrink-0"
                    >
                      খুলুন <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {tabOptions.length > 0 && (
                    <select
                      value={selectedTab}
                      onChange={(e) => setSelectedTab(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12px]"
                    >
                      {tabOptions.map((t) => (
                        <option key={t} value={t}>
                          ট্যাব: {t}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between text-[12px] text-slate-600 pt-1">
                <span>মোট জমা দেওয়া রেকর্ড: <strong className="text-slate-900 font-mono">{submissions.length}</strong></span>
                <button
                  type="button"
                  disabled={loadingData || !accessToken}
                  onClick={() => accessToken && void loadSubmissions(accessToken)}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                  রিফ্রেশ
                </button>
              </div>

              {!loadingData && submissions.length === 0 && (
                <p className="text-[12px] text-slate-500 bg-slate-50 border border-slate-100 rounded-xl p-3 text-center">
                  এখনও কোনো যাচাইকৃত ফর্ম জমা হয়নি।
                </p>
              )}

              {errorMsg && <p className="text-[12px] text-red-600">{errorMsg}</p>}
              {notice && (
                <div className="flex items-center gap-2 text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {confirmSyncOpen ? (
                <div className="border border-amber-200 bg-amber-50 rounded-xl p-3.5 space-y-2.5">
                  <p className="text-[12px] text-amber-900 leading-relaxed">
                    আপনি কি <strong>&ldquo;{sheetTitle}&rdquo;</strong> ({selectedTab}) শিটে <strong>{submissions.length}টি</strong> রেকর্ড আপডেট/সংরক্ষণ করতে নিশ্চিত?
                  </p>
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setConfirmSyncOpen(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[12px] font-medium text-slate-700"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmSync()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-medium hover:bg-emerald-700"
                    >
                      নিশ্চিত করুন
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy || !sheetId || !selectedTab}
                  onClick={() => setConfirmSyncOpen(true)}
                  className="w-full py-2.5 rounded-full widget-btn-gradient text-white text-[13px] font-semibold disabled:opacity-50"
                >
                  {busy ? 'সিঙ্ক হচ্ছে…' : 'Google Sheet-এ ডেটা পাঠান'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
