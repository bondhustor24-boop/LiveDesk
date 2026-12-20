import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react';
import type { ChatSession } from '../types';

type ResetStep = 1 | 2 | 3 | 'done';

interface PasswordResetFormProps {
  token: string | null;
  onSessionUpdate: (session: ChatSession) => void;
  onCancel?: () => void;
}

const STEP_LABELS = [
  { id: 1, title: 'তথ্য দিন' },
  { id: 2, title: 'OTP যাচাই' },
  { id: 3, title: 'নতুন পাসওয়ার্ড' },
] as const;

export function PasswordResetForm({
  token,
  onSessionUpdate,
  onCancel,
}: PasswordResetFormProps) {
  const [step, setStep] = useState<ResetStep>(1);

  // Step 1 fields
  const [username, setUsername] = useState('');
  const [walletName, setWalletName] = useState('');
  const [email, setEmail] = useState('');

  // Step 2 OTP fields
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [resetGrantToken, setResetGrantToken] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Step 3 password fields
  const [loginPassword, setLoginPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(false);

  const headers = (): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (step === 2) {
      otpRefs.current[0]?.focus();
    }
  }, [step]);

  const effectiveWallet = walletName.trim();
  const passwordsMatch =
    newPassword.length > 0 && confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const sendOtpRequest = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/reset/send-otp', {
        method: 'POST',
        credentials: 'include',
        headers: headers(),
        body: JSON.stringify({
          username: username.trim(),
          walletName: effectiveWallet,
          email: email.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        otpChallengeToken?: string;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'OTP পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
        return false;
      }
      if (data.otpChallengeToken) {
        setOtpChallengeToken(data.otpChallengeToken);
      }
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(45);
      setStep(2);
      return true;
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleStep1Submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !effectiveWallet || !email.trim()) {
      setErrorMsg('অনুগ্রহ করে সব তথ্য সঠিকভাবে পূরণ করুন।');
      return;
    }
    await sendOtpRequest();
  };

  const verifyOtpCode = async (code: string) => {
    if (!/^\d{6}$/.test(code) || loading) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/reset/verify-otp', {
        method: 'POST',
        credentials: 'include',
        headers: headers(),
        body: JSON.stringify({ otp: code, otpChallengeToken }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        resetGrantToken?: string;
        error?: string;
      };
      if (!res.ok || !data.resetGrantToken) {
        setErrorMsg(data.error || 'ভুল OTP কোড। আবার চেষ্টা করুন।');
        setOtpDigits(['', '', '', '', '', '']);
        window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
        return;
      }
      setResetGrantToken(data.resetGrantToken);
      setStep(3);
    } catch {
      setErrorMsg('OTP যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    const next = [...otpDigits];
    next[index] = digit;
    setOtpDigits(next);
    setErrorMsg(null);

    if (digit && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }

    const joined = next.join('');
    if (joined.length === 6 && next.every((d) => d.length === 1)) {
      void verifyOtpCode(joined);
    }
  };

  const handleOtpKeyDown = (index: number, key: string) => {
    if (key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    if (pasted.length === 6) {
      void verifyOtpCode(pasted);
    } else {
      otpRefs.current[pasted.length]?.focus();
    }
  };

  const handleStep3Submit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (loginPassword.length < 4) {
      setErrorMsg('সঠিক বর্তমান লগইন পাসওয়ার্ড দিন।');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মেলেনি।');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/reset/submit', {
        method: 'POST',
        credentials: 'include',
        headers: headers(),
        body: JSON.stringify({
          resetGrantToken,
          loginPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        emailSent?: boolean;
        session?: ChatSession;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || 'অনুরোধ জমা দেওয়া যায়নি।');
        return;
      }

      // Immediately wipe sensitive password state from memory
      setLoginPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setResetGrantToken('');
      setEmailSent(Boolean(data.emailSent));
      setStep('done');
      if (data.session) onSessionUpdate(data.session);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  const stepIndex = step === 'done' ? 4 : step;

  return (
    <div className="bg-white border border-[#d9d5ff] rounded-2xl shadow-[0_12px_30px_-10px_rgba(76,66,196,0.22)] overflow-hidden">
      {/* Professional header */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-[#5c52e6] to-[#746bff] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white/18 border border-white/25 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold leading-snug truncate">
              উইথড্রয়াল পাসওয়ার্ড যাচাই ফর্ম
            </h3>
            <p className="text-[12px] text-white/90 leading-snug mt-0.5">
              নিরাপদ ৩-ধাপ অ্যাকাউন্ট ভেরিফিকেশন
            </p>
          </div>
        </div>
        {onCancel && step !== 'done' && (
          <button
            type="button"
            onClick={onCancel}
            className="text-[11px] font-medium text-white/85 hover:text-white px-2 py-1 rounded-lg hover:bg-white/12 transition-colors shrink-0"
          >
            বন্ধ
          </button>
        )}
      </div>

      {/* Numbered 3-step stepper */}
      {step !== 'done' && (
        <div className="px-4 pt-3.5 pb-2.5 bg-[#f7f6ff] border-b border-[#eceaff]">
          <div className="flex items-center justify-between">
            {STEP_LABELS.map((item, idx) => {
              const isCompleted = item.id < stepIndex;
              const isActive = item.id === stepIndex;
              return (
                <div key={item.id} className="flex items-center flex-1 last:flex-none">
                  <div className="flex flex-col items-center gap-1 min-w-[54px]">
                    <div
                      className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center transition-all ${
                        isCompleted
                          ? 'bg-emerald-500 text-white shadow-sm'
                          : isActive
                            ? 'bg-[#5c52e6] text-white shadow-[0_0_0_4px_rgba(92,82,230,0.16)]'
                            : 'bg-white border border-slate-300 text-slate-400'
                      }`}
                    >
                      {isCompleted ? <Check className="w-3.5 h-3.5" /> : item.id}
                    </div>
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap ${
                        isCompleted
                          ? 'text-emerald-700'
                          : isActive
                            ? 'text-[#4c42c4]'
                            : 'text-slate-500'
                      }`}
                    >
                      {item.title}
                    </span>
                  </div>
                  {idx < STEP_LABELS.length - 1 && (
                    <div className="flex-1 h-[2px] mx-1.5 -mt-4 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          item.id < stepIndex ? 'w-full bg-emerald-500' : 'w-0'
                        }`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="p-4">
        {/* ==================== ধাপ ১: তথ্য ==================== */}
        {step === 1 && (
          <form onSubmit={handleStep1Submit} className="space-y-3.5">
            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                ইউজারনেম <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="আপনার গেম ইউজারনেম লিখুন"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-3 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6] transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                ই-ওয়ালেট নাম / উত্তোলন নাম <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Wallet className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={walletName}
                  onChange={(e) => setWalletName(e.target.value)}
                  placeholder="ই-ওয়ালেট / উত্তোলন নাম লিখুন"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-3 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6] transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                ইমেইল ঠিকানা (Gmail) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@gmail.com"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-3 py-2.5 text-[14px] text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6] transition-all"
                />
              </div>
            </div>

            {errorMsg && (
              <p className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 leading-snug">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl widget-btn-gradient text-white text-[14px] font-semibold shadow-[0_6px_16px_-4px_rgba(92,82,230,0.48)] hover:shadow-[0_8px_20px_-4px_rgba(92,82,230,0.58)] active:scale-[0.99] disabled:opacity-50 transition-all inline-flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>OTP পাঠানো হচ্ছে…</span>
                </>
              ) : (
                <>
                  <span>পরবর্তী ধাপে যান</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <p className="text-[12px] text-slate-500 text-center">
              🔒 আপনার তথ্য সম্পূর্ণ এনক্রিপ্টেড ও সুরক্ষিত রাখা হয়
            </p>
          </form>
        )}

        {/* ==================== ধাপ ২: ৬-ডিজিট OTP ==================== */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 bg-[#f4f3ff] border border-[#e0dcff] rounded-xl p-3 text-[12px] text-slate-700 leading-relaxed">
              <div className="w-7 h-7 rounded-lg bg-[#5c52e6] text-white flex items-center justify-center shrink-0">
                <Mail className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">ইমেইল ইনবক্স দেখুন</div>
                <p className="text-[11px] text-slate-600 mt-0.5 break-all">
                  <strong className="text-[#4c42c4]">{email}</strong> ঠিকানায় ৬-ডিজিটের OTP পাঠানো হয়েছে। সব ঘর পূরণ করলে স্বয়ংক্রিয়ভাবে যাচাই হবে।
                </p>
              </div>
            </div>

            <div className="grid grid-cols-6 gap-2" dir="ltr">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  disabled={loading}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e.key)}
                  onPaste={handleOtpPaste}
                  aria-label={`OTP সংখ্যা ${idx + 1}`}
                  className={`h-12 w-full text-center text-[18px] font-bold font-mono rounded-xl border-2 transition-all focus:outline-none disabled:opacity-50 ${
                    digit
                      ? 'border-[#5c52e6] bg-[#f6f5ff] text-[#3f35b8] shadow-xs'
                      : 'border-slate-200 bg-slate-50/70 text-slate-900'
                  } focus:border-[#5c52e6] focus:bg-white focus:ring-2 focus:ring-[#6d63ff]/20`}
                />
              ))}
            </div>

            {loading && (
              <p className="text-[12px] text-center text-[#5c52e6] font-semibold inline-flex w-full items-center justify-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>কোড যাচাই করা হচ্ছে…</span>
              </p>
            )}

            {errorMsg && (
              <p className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-center">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between text-[12px] pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep(1);
                }}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                তথ্য পরিবর্তন
              </button>
              <button
                type="button"
                disabled={resendCooldown > 0 || loading}
                onClick={() => void sendOtpRequest()}
                className="font-semibold text-[#5c52e6] hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {resendCooldown > 0
                  ? `আবার পাঠান (${resendCooldown}s)`
                  : 'আবার কোড পাঠান'}
              </button>
            </div>
          </div>
        )}

        {/* ==================== ধাপ ৩: নতুন পাসওয়ার্ড ==================== */}
        {step === 3 && (
          <form onSubmit={handleStep3Submit} className="space-y-3.5">
            <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-emerald-800 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ইমেইল OTP যাচাই সম্পন্ন
              </span>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium text-[11px]"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPasswords ? 'লুকান' : 'দেখুন'}
              </button>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-slate-700 mb-1.5">
                লগইন পাসওয়ার্ড <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  maxLength={128}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="আপনার বর্তমান লগইন পাসওয়ার্ড"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6] transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-slate-700 mb-1.5">
                নতুন পাসওয়ার্ড <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#6d63ff]/25 focus:border-[#5c52e6] transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-slate-700 mb-1.5">
                কনফার্ম পাসওয়ার্ড <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="নতুন পাসওয়ার্ড পুনরায় লিখুন"
                  className={`w-full rounded-xl border bg-slate-50/70 pl-9 pr-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                    passwordsMismatch
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-200'
                      : passwordsMatch
                        ? 'border-emerald-300 focus:border-emerald-500 focus:ring-emerald-200'
                        : 'border-slate-200 focus:border-[#5c52e6] focus:ring-[#6d63ff]/25'
                  }`}
                />
              </div>
              {passwordsMatch && (
                <p className="text-[11px] text-emerald-700 mt-1 font-medium">
                  ✓ পাসওয়ার্ড মিলেছে
                </p>
              )}
              {passwordsMismatch && (
                <p className="text-[11px] text-red-600 mt-1 font-medium">
                  নতুন ও কনফার্ম পাসওয়ার্ড মেলেনি
                </p>
              )}
            </div>

            {errorMsg && (
              <p className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || passwordsMismatch}
              className="w-full py-2.5 px-4 rounded-xl widget-btn-gradient text-white text-[13px] font-semibold shadow-[0_6px_16px_-4px_rgba(92,82,230,0.48)] hover:shadow-[0_8px_20px_-4px_rgba(92,82,230,0.58)] active:scale-[0.99] disabled:opacity-50 transition-all inline-flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>জমা দেওয়া হচ্ছে…</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>অনুমোদনের জন্য জমা দিন</span>
                </>
              )}
            </button>
            <p className="text-[11px] text-slate-500 text-center leading-relaxed">
              Admin APPROVE না করা পর্যন্ত আপনার পুরোনো পাসওয়ার্ড অপরিবর্তিত থাকবে।
            </p>
          </form>
        )}

        {/* ==================== সম্পন্ন ==================== */}
        {step === 'done' && (
          <div className="flex items-start gap-3 text-[13px] text-emerald-800 leading-relaxed">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">অনুরোধ সফলভাবে জমা হয়েছে</div>
              <p className="text-[12px] text-slate-600 mt-1">
                {emailSent
                  ? `আপনার ইমেইল (${email}) ঠিকানায় অনুমোদন বার্তা পাঠানো হয়েছে।`
                  : 'আপনার যাচাইকৃত অনুরোধটি অ্যাডমিন পর্যালোচনার জন্য পাঠানো হয়েছে।'}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
