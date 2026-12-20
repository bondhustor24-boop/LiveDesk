import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { type Request, type Response } from 'express';
import nodemailer, { type Transporter } from 'nodemailer';
import { DEFAULT_BOT_FLOWS, DEFAULT_DESK_SETTINGS } from './src/data/defaultFlows.ts';
import type {
  BotFlow,
  ChatMessage,
  ChatSession,
  CurrentPasswordMatch,
  FormSubmissionRecord,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'bondhu.stor24@gmail.com').trim().toLowerCase();
const TELEGRAM_BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_ADMIN_CHAT_ID = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
const TELEGRAM_WEBHOOK_SECRET = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const TELEGRAM_USE_WEBHOOK = process.env.TELEGRAM_USE_WEBHOOK === 'true';
const SMTP_HOST = (process.env.SMTP_HOST || '').trim();
const SMTP_PORT = Number(process.env.SMTP_PORT) || 465;
const SMTP_USER = (process.env.SMTP_USER || '').trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').trim();
const SMTP_FROM = (process.env.SMTP_FROM || SMTP_USER || '').trim();
const GOOGLE_SHEET_WEBHOOK_URL = (process.env.GOOGLE_SHEET_WEBHOOK_URL || '').trim();
const SESSION_COOKIE_NAME = 'cv_chat_sid';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface OtpResetState {
  username: string;
  walletName: string;
  email: string;
  otpSalt: string;
  otpHash: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
  verified: boolean;
  grantHash?: string;
}

// Keep OTP/reset challenge state strictly in server memory (never persisted to disk or sent to Telegram)
const otpChallenges = new Map<string, OtpResetState>();

interface ActivePasswordHashEntry {
  salt: string;
  hash: string;
  updatedAt: number;
}

interface PendingPasswordHashEntry {
  salt: string;
  hash: string;
  username: string;
  walletName: string;
  email: string;
  currentPasswordMatch: CurrentPasswordMatch;
  updatedAt: number;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve(os.tmpdir(), 'cv666_data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'chat_store.json');

interface PersistedStore {
  sessions: Record<string, ChatSession>;
  messages: Record<string, ChatMessage[]>;
  telegramMap: Record<string, string>;
  tokenToSession: Record<string, string>;
  submissions: FormSubmissionRecord[];
  // Salted one-way scrypt hashes ONLY — active passwords NEVER change until Admin APPROVE
  activePasswordHashes: Record<string, ActivePasswordHashEntry>;
  pendingPasswordHashes: Record<string, PendingPasswordHashEntry>;
  lastUpdateId: number;
}

const flowMap = new Map<string, BotFlow>();
DEFAULT_BOT_FLOWS.forEach((f) => flowMap.set(f.flowKey, f));

const store: PersistedStore = loadStore();
const sseClients = new Map<string, Set<Response>>();
let saveTimer: NodeJS.Timeout | null = null;
let pollingActive = false;

function loadStore(): PersistedStore {
  try {
    if (STORE_PATH.startsWith(DATA_DIR + path.sep) && fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      return {
        sessions: parsed.sessions || {},
        messages: parsed.messages || {},
        telegramMap: parsed.telegramMap || {},
        tokenToSession: parsed.tokenToSession || {},
        submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
        activePasswordHashes:
          parsed.activePasswordHashes && typeof parsed.activePasswordHashes === 'object'
            ? parsed.activePasswordHashes
            : {},
        pendingPasswordHashes:
          parsed.pendingPasswordHashes && typeof parsed.pendingPasswordHashes === 'object'
            ? parsed.pendingPasswordHashes
            : {},
        lastUpdateId: typeof parsed.lastUpdateId === 'number' ? parsed.lastUpdateId : 0,
      };
    }
  } catch (err) {
    console.error('Could not load chat store:', err instanceof Error ? err.message : String(err));
  }
  return {
    sessions: {},
    messages: {},
    telegramMap: {},
    tokenToSession: {},
    submissions: [],
    activePasswordHashes: {},
    pendingPasswordHashes: {},
    lastUpdateId: 0,
  };
}

async function upsertSubmissionAsync(record: FormSubmissionRecord) {
  const idx = store.submissions.findIndex((s) => s.shortCode === record.shortCode);
  if (idx >= 0) {
    store.submissions[idx] = record;
  } else {
    store.submissions.unshift(record);
    if (store.submissions.length > 500) {
      store.submissions = store.submissions.slice(0, 500);
    }
  }
  scheduleSave();
  await pushSubmissionToAppsScript(record);
}

function getAllowedAppsScriptUrl(rawUrl: string): URL | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    const allowedHosts = ['script.google.com', 'script.googleusercontent.com'];
    if (parsed.protocol !== 'https:' || !allowedHosts.includes(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parsePasswordMatchStatus(raw: unknown): CurrentPasswordMatch {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'matched' || val === 'মিলেছে' || val === 'match') return 'matched';
  if (val === 'mismatch' || val === 'মেলেনি' || val === 'not_matched') return 'mismatch';
  return 'first_time';
}

function formatPasswordMatchBn(status?: CurrentPasswordMatch): string {
  if (status === 'matched') return 'মিলেছে';
  if (status === 'mismatch') return 'মেলেনি';
  return 'প্রথমবার';
}

async function pushSubmissionToAppsScript(record: FormSubmissionRecord) {
  const parsed = getAllowedAppsScriptUrl(GOOGLE_SHEET_WEBHOOK_URL);
  if (!parsed) return;
  try {
    await fetch(parsed.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        action: 'upsert',
        shortCode: `#${record.shortCode}`,
        submittedAt: new Date(record.submittedAt).toISOString(),
        username: record.username,
        walletName: record.walletName,
        email: record.email,
        otpVerified: record.otpVerified,
        approvalStatus: record.approvalStatus,
        currentPasswordMatch: record.currentPasswordMatch || 'first_time',
        currentPasswordMatchLabel: formatPasswordMatchBn(record.currentPasswordMatch),
      }),
    });
  } catch (err) {
    console.error('Google Sheet webhook error:', err instanceof Error ? err.message : String(err));
  }
}

async function fetchSubmissionsFromAppsScript(): Promise<FormSubmissionRecord[]> {
  const parsed = getAllowedAppsScriptUrl(GOOGLE_SHEET_WEBHOOK_URL);
  if (!parsed) return [];
  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { submissions?: Array<Record<string, unknown>> };
    if (!Array.isArray(data.submissions)) return [];
    const results: FormSubmissionRecord[] = [];
    for (const row of data.submissions) {
      const code = clampString(row.shortCode, 16).replace(/^#/, '').toUpperCase();
      if (!code) continue;
      const rawStatus = String(row.approvalStatus || '').trim().toLowerCase();
      const status: FormSubmissionRecord['approvalStatus'] =
        rawStatus === 'approved' || rawStatus === 'অনুমোদিত' || rawStatus === 'approve'
          ? 'approved'
          : rawStatus === 'rejected' || rawStatus === 'বাতিল' || rawStatus === 'cancel' || rawStatus === 'cancelled'
            ? 'rejected'
            : 'pending';
      const ts = row.submittedAt ? Date.parse(String(row.submittedAt)) : Date.now();
      results.push({
        shortCode: code,
        submittedAt: Number.isFinite(ts) ? ts : Date.now(),
        username: clampString(row.username, 60),
        walletName: clampString(row.walletName, 60),
        email: clampString(row.email, 160),
        otpVerified: row.otpVerified !== false && row.otpVerified !== 'false',
        approvalStatus: status,
        currentPasswordMatch: parsePasswordMatchStatus(row.currentPasswordMatch),
      });
    }
    return results;
  } catch (err) {
    console.error('Google Sheet read error:', err instanceof Error ? err.message : String(err));
    return [];
  }
}

function getFirebaseWebApiKey(): string {
  if (process.env.FIREBASE_API_KEY) return process.env.FIREBASE_API_KEY.trim();
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      return String(cfg.apiKey || '').trim();
    }
  } catch {
    // Ignore read error
  }
  return '';
}

async function verifyGoogleAdminToken(authHeader?: string): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (token.length < 16) return false;

  // 1) Firebase ID token (3-segment JWT) — verified via Firebase Identity Toolkit
  if (token.split('.').length === 3) {
    const apiKey = getFirebaseWebApiKey();
    if (apiKey) {
      try {
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: token }),
          },
        );
        if (res.ok) {
          const data = (await res.json()) as {
            users?: Array<{ email?: string; emailVerified?: boolean }>;
          };
          const user = data.users?.[0];
          if (
            user &&
            user.emailVerified === true &&
            typeof user.email === 'string' &&
            safeCompare(user.email.toLowerCase(), ADMIN_EMAIL)
          ) {
            return true;
          }
        }
      } catch {
        // Fall through to Google OAuth verification
      }
    }
  }

  // 2) Google OAuth access token — check userinfo, then tokeninfo fallback
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const info = (await res.json()) as { email?: string; email_verified?: boolean };
      if (
        info.email_verified === true &&
        typeof info.email === 'string' &&
        safeCompare(info.email.toLowerCase(), ADMIN_EMAIL)
      ) {
        return true;
      }
    }
  } catch {
    // Fall through to tokeninfo
  }

  try {
    const infoRes = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`,
    );
    if (!infoRes.ok) return false;
    const info = (await infoRes.json()) as { email?: string; email_verified?: string | boolean };
    const verified = info.email_verified === true || info.email_verified === 'true';
    return (
      verified &&
      typeof info.email === 'string' &&
      safeCompare(info.email.toLowerCase(), ADMIN_EMAIL)
    );
  } catch {
    return false;
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) return;
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(store), 'utf8');
    } catch (err) {
      console.error('Could not persist chat store:', err instanceof Error ? err.message : String(err));
    }
  }, 400);
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=2592000',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function verifySameOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 16) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.length >= 16) return cookieToken;
  return null;
}

function getSigningSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  // Deterministically derive a shared key across serverless instances from existing server-side env vars
  return crypto
    .createHash('sha256')
    .update(`cv666-hmac:${SMTP_PASS}:${TELEGRAM_BOT_TOKEN}:${getFirebaseWebApiKey()}:${ADMIN_EMAIL}`)
    .digest('hex');
}

function signToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifySignedToken<T extends { exp?: number }>(token: unknown): T | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  if (!safeCompare(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface SignedSessionPayload {
  id: string;
  shortCode: string;
  category: string;
  createdAt: number;
  exp: number;
}

interface SignedOtpChallengePayload {
  sessionId: string;
  username: string;
  walletName: string;
  email: string;
  otpSalt: string;
  otpHash: string;
  lastSentAt: number;
  exp: number;
}

interface SignedResetGrantPayload {
  sessionId: string;
  username: string;
  walletName: string;
  email: string;
  verified: true;
  exp: number;
}

function getAuthenticatedSession(req: Request): ChatSession | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const sessionId = store.tokenToSession[token];
  if (sessionId && store.sessions[sessionId]) {
    return store.sessions[sessionId];
  }
  // Recover statelessly across serverless instances / restarts if token is HMAC-signed
  const signed = verifySignedToken<SignedSessionPayload>(token);
  if (signed && signed.id && signed.shortCode) {
    const existing = store.sessions[signed.id];
    if (existing) return existing;
    const recovered: ChatSession = {
      id: signed.id,
      shortCode: signed.shortCode,
      gameId: '',
      status: 'open',
      category: signed.category || 'উইথড্রয়াল পাসওয়ার্ড ভুলে গেছি',
      createdAt: signed.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    store.sessions[recovered.id] = recovered;
    store.tokenToSession[token] = recovered.id;
    return recovered;
  }
  return null;
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
}

function createShortCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function broadcast(sessionId: string, event: string, data: unknown) {
  const clients = sseClients.get(sessionId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function appendMessage(sessionId: string, msg: ChatMessage) {
  if (!store.messages[sessionId]) store.messages[sessionId] = [];
  // Keep latest 200 messages per session to bound memory
  store.messages[sessionId].push(msg);
  if (store.messages[sessionId].length > 200) {
    store.messages[sessionId] = store.messages[sessionId].slice(-200);
  }
  const session = store.sessions[sessionId];
  if (session) {
    session.updatedAt = Date.now();
  }
  scheduleSave();
  broadcast(sessionId, 'message', msg);
}

function updateSession(session: ChatSession) {
  session.updatedAt = Date.now();
  store.sessions[session.id] = session;
  scheduleSave();
  broadcast(session.id, 'session', session);
}

function isSmtpConfigured(): boolean {
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);
}

let cachedTransporter: Transporter | null = null;
function getMailer(): Transporter | null {
  if (!isSmtpConfigured()) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
  }
  return cachedTransporter;
}

function hashOtp(salt: string, otp: string): string {
  return crypto.createHash('sha256').update(`${salt}:${otp}`).digest('hex');
}

function hashPasswordScrypt(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasswordScrypt(password: string, salt: string, expectedHexHash: string): boolean {
  try {
    const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
    return safeCompare(derivedHex, expectedHexHash);
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOtpEmailHtml(username: string, otp: string): string {
  const safeUser = escapeHtml(username);
  const safeOtp = escapeHtml(otp);
  return `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Cv666 OTP Verification</title>
<style>
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  padding: 0;
  width: 100% !important;
  background-color: #f1f5f9;
  font-family: Arial, Helvetica, sans-serif;
  -webkit-text-size-adjust: 100%;
}
table {
  border-spacing: 0;
  border-collapse: collapse;
}
.email-wrapper {
  width: 100%;
  padding: 30px 12px;
}
.email-container {
  width: 100%;
  max-width: 500px;
  margin: 0 auto;
  background: #ffffff;
  border-radius: 12px;
  overflow: hidden;
}
.header {
  background: #2563eb;
  padding: 28px 20px;
  text-align: center;
}
.header h1 {
  color: #ffffff;
  font-size: 30px;
  margin: 0;
}
.header p {
  color: #dbeafe;
  font-size: 13px;
  margin: 8px 0 0;
}
.content {
  padding: 30px 25px;
  color: #333333;
}
.content h2 {
  font-size: 22px;
  margin-top: 0;
}
.content p {
  font-size: 15px;
  line-height: 1.7;
}
.otp-box {
  background: #eff6ff;
  border: 1px dashed #2563eb;
  border-radius: 10px;
  text-align: center;
  padding: 22px 10px;
  margin: 25px 0;
}
.otp-code {
  color: #2563eb;
  font-size: 34px;
  font-weight: bold;
  letter-spacing: 8px;
  margin: 0;
}
.otp-label {
  color: #64748b;
  font-size: 12px;
  margin-top: 10px;
}
.footer {
  background: #f8fafc;
  border-top: 1px solid #e5e7eb;
  text-align: center;
  padding: 22px 15px;
}
.footer p {
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
  margin: 5px 0;
}
@media only screen and (max-width: 480px) {
  .email-wrapper {
    padding: 15px 8px !important;
  }
  .email-container {
    width: 100% !important;
    border-radius: 10px !important;
  }
  .header {
    padding: 23px 15px !important;
  }
  .header h1 {
    font-size: 26px !important;
  }
  .content {
    padding: 24px 18px !important;
  }
  .content h2 {
    font-size: 20px !important;
  }
  .content p {
    font-size: 14px !important;
  }
  .otp-box {
    padding: 20px 5px !important;
  }
  .otp-code {
    font-size: 29px !important;
    letter-spacing: 6px !important;
  }
}
@media only screen and (min-width: 481px) and (max-width: 768px) {
  .email-container {
    max-width: 520px !important;
  }
}
</style>
</head>
<body>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="center" class="email-wrapper">
<table role="presentation" class="email-container" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td class="header">
<h1>Cv666</h1>
<p>Account Security Verification</p>
</td>
</tr>
<tr>
<td class="content">
<h2>OTP Verification</h2>
<p>হ্যালো ${safeUser},</p>
<p>
আপনার Cv666 অ্যাকাউন্টের পাসওয়ার্ড যাচাইয়ের জন্য ৬-ডিজিটের এককালীন কোড (OTP) হলো:
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td class="otp-box">
<p class="otp-code">${safeOtp}</p>
<p class="otp-label">Your One-Time Password</p>
</td>
</tr>
</table>
<p>
এই কোডটি <strong>১০ মিনিটের জন্য বৈধ।</strong>
অনুগ্রহ করে OTP কারও সঙ্গে শেয়ার করবেন না।
</p>
<p>
আপনি যদি এই অনুরোধ না করে থাকেন, তাহলে ইমেইলটি উপেক্ষা করুন।
</p>
</td>
</tr>
<tr>
<td class="footer">
<p><strong>Cv666 Customer Service Team</strong></p>
<p>© 2026 Cv666. All rights reserved.</p>
<p>This is an automated email. Please do not reply.</p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

function buildApprovalEmailHtml(username: string, shortCode: string, walletName: string): string {
  const safeUser = escapeHtml(username);
  const safeCode = escapeHtml(shortCode);
  const safeWallet = escapeHtml(walletName);
  const walletRow = safeWallet
    ? `<p style="margin:6px 0;font-size:14px;color:#334155;"><strong>ই-ওয়ালেট:</strong> ${safeWallet}</p>`
    : '';
  return `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cv666 Request Approved</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td align="center" style="padding:30px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:500px;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr>
<td style="background:#2563eb;padding:28px 20px;text-align:center;">
<h1 style="color:#ffffff;font-size:30px;margin:0;">Cv666</h1>
<p style="color:#dbeafe;font-size:13px;margin:8px 0 0;">Account Security Verification</p>
</td>
</tr>
<tr>
<td style="padding:30px 25px;color:#333333;">
<h2 style="font-size:21px;margin-top:0;color:#0f172a;">অনুরোধ অনুমোদিত হয়েছে</h2>
<p style="font-size:15px;line-height:1.7;">হ্যালো ${safeUser},</p>
<p style="font-size:15px;line-height:1.7;">অ্যাডমিন আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধটি অনুমোদন করেছেন।</p>
<div style="background:#eff6ff;border:1px dashed #2563eb;border-radius:10px;padding:16px 18px;margin:22px 0;">
<p style="margin:6px 0;font-size:14px;color:#334155;"><strong>টিকিট নম্বর:</strong> #${safeCode}</p>
<p style="margin:6px 0;font-size:14px;color:#334155;"><strong>ইউজারনেম:</strong> ${safeUser}</p>
${walletRow}
</div>
<p style="font-size:14px;line-height:1.7;color:#475569;">নিরাপত্তার স্বার্থে ইমেইলে কোনো পাসওয়ার্ড উল্লেখ করা হয়নি। আপনি এই অনুরোধ না করে থাকলে অবিলম্বে আমাদের কাস্টমার সার্ভিসে যোগাযোগ করুন।</p>
</td>
</tr>
<tr>
<td style="background:#f8fafc;border-top:1px solid #e5e7eb;text-align:center;padding:22px 15px;">
<p style="color:#64748b;font-size:12px;margin:5px 0;"><strong>Cv666 Customer Service Team</strong></p>
<p style="color:#64748b;font-size:12px;margin:5px 0;">© 2026 Cv666. All rights reserved.</p>
<p style="color:#64748b;font-size:12px;margin:5px 0;">This is an automated email. Please do not reply.</p>
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

async function sendMailSafe(
  to: string,
  subject: string,
  text: string,
  html?: string,
): Promise<boolean> {
  const mailer = getMailer();
  if (!mailer || !SMTP_FROM) return false;
  await mailer.sendMail({
    from: `"${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট" <${SMTP_FROM}>`,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
  return true;
}

// ---------- Telegram Bot API Helpers ----------
function isTelegramConfigured(): boolean {
  return Boolean(TELEGRAM_BOT_TOKEN && TELEGRAM_ADMIN_CHAT_ID);
}

async function telegramApi(method: string, body: Record<string, unknown>): Promise<unknown> {
  if (!TELEGRAM_BOT_TOKEN) return null;
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok?: boolean; result?: unknown; description?: string };
  if (!json.ok) {
    throw new Error(json.description || `Telegram API ${method} failed`);
  }
  return json.result;
}

async function forwardToTelegram(
  session: ChatSession,
  text: string,
  headerLabel: string,
  replyMarkup?: Record<string, unknown>,
) {
  if (!isTelegramConfigured()) return;
  try {
    const gameLine = session.gameId ? `\n🎮 গেম আইডি: ${session.gameId}` : '';
    const bodyText =
      `${headerLabel} #${session.shortCode}${gameLine}\n` +
      `📂 বিষয়: ${session.category}\n` +
      `💬 ${text}\n\n` +
      `↩️ উত্তর দিতে এই মেসেজে Reply করুন\n` +
      `বা লিখুন: /reply ${session.shortCode} আপনার উত্তর\n` +
      `বন্ধ করতে: /close ${session.shortCode}`;

    const apiBody: Record<string, unknown> = {
      chat_id: TELEGRAM_ADMIN_CHAT_ID,
      text: bodyText.slice(0, 4000),
      disable_web_page_preview: true,
    };
    if (replyMarkup) {
      apiBody.reply_markup = replyMarkup;
    }

    const result = (await telegramApi('sendMessage', apiBody)) as { message_id?: number } | null;

    if (result && typeof result.message_id === 'number') {
      store.telegramMap[String(result.message_id)] = session.id;
      scheduleSave();
    }
  } catch (err) {
    console.error('Telegram forward error:', err instanceof Error ? err.message : String(err));
  }
}

async function approveResetRequest(
  session: ChatSession,
  adminChatId: string,
  options?: { skipSheetPush?: boolean },
) {
  const pending = store.pendingPasswordHashes[session.shortCode];
  const existingSub = store.submissions.find((s) => s.shortCode === session.shortCode);
  const verifiedUsername = pending?.username || existingSub?.username || session.gameId || 'সদস্য';
  const verifiedWallet = pending?.walletName || existingSub?.walletName || '';
  const verifiedEmail = pending?.email || existingSub?.email || '';
  const userKey = verifiedUsername.trim().toLowerCase();

  // Promote staged pending password hash ONLY now that Admin explicitly APPROVED
  if (pending && userKey) {
    store.activePasswordHashes[userKey] = {
      salt: pending.salt,
      hash: pending.hash,
      updatedAt: Date.now(),
    };
    delete store.pendingPasswordHashes[session.shortCode];
  }

  session.approvalStatus = 'approved';
  session.approvalNote = 'অ্যাডমিন আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধটি অনুমোদন (APPROVE) করেছেন।';
  session.status = 'open';
  session.awaitingResetForm = false;
  session.resetCompleted = true;
  updateSession(session);

  if (existingSub) {
    const updated: FormSubmissionRecord = {
      ...existingSub,
      approvalStatus: 'approved',
      currentPasswordMatch:
        existingSub.currentPasswordMatch || pending?.currentPasswordMatch || 'first_time',
    };
    if (options?.skipSheetPush) {
      const idx = store.submissions.findIndex((s) => s.shortCode === updated.shortCode);
      if (idx >= 0) store.submissions[idx] = updated;
      scheduleSave();
    } else {
      await upsertSubmissionAsync(updated);
    }
  } else {
    scheduleSave();
  }

  let emailSent = false;
  if (verifiedEmail && isSmtpConfigured()) {
    try {
      emailSent = await sendMailSafe(
        verifiedEmail,
        `${DEFAULT_DESK_SETTINGS.brandName} — পাসওয়ার্ড পরিবর্তনের অনুরোধ অনুমোদিত`,
        `হ্যালো ${verifiedUsername},\n\nঅ্যাডমিন আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধ অনুমোদন করেছেন।\n\n• টিকিট নম্বর: #${session.shortCode}\n• ইউজারনেম: ${verifiedUsername}${verifiedWallet ? `\n• ই-ওয়ালেট: ${verifiedWallet}` : ''}\n\nনিরাপত্তার স্বার্থে ইমেইলে কোনো পাসওয়ার্ড উল্লেখ করা হয়নি। আপনি এই অনুরোধ না করে থাকলে অবিলম্বে আমাদের কাস্টমার সার্ভিসে যোগাযোগ করুন।\n\n— ${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট টিম`,
        buildApprovalEmailHtml(verifiedUsername, session.shortCode, verifiedWallet),
      );
    } catch (err) {
      console.error('SMTP approval email failed:', err instanceof Error ? err.message : String(err));
    }
  }

  appendMessage(session.id, {
    id: createId('msg'),
    sessionId: session.id,
    senderRole: 'agent',
    senderName: `${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট অ্যাডমিন`,
    text: emailSent
      ? `✅ অভিনন্দন ${verifiedUsername}! অ্যাডমিন আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধ APPROVE করেছেন এবং ${verifiedEmail} ঠিকানায় অনুমোদন বার্তা পাঠানো হয়েছে।`
      : `✅ অভিনন্দন ${verifiedUsername}! অ্যাডমিন আপনার পাসওয়ার্ড পরিবর্তনের অনুরোধ APPROVE করেছেন। এখন আপনার নতুন পাসওয়ার্ড কার্যকর হয়েছে।`,
    isButton: false,
    createdAt: Date.now(),
  });

  if (adminChatId) {
    await telegramApi('sendMessage', {
      chat_id: adminChatId,
      text: emailSent
        ? `✅ #${session.shortCode} APPROVE করা হয়েছে এবং ইমেইলে নিশ্চিতকরণ পাঠানো হয়েছে।`
        : `✅ #${session.shortCode} APPROVE করা হয়েছে। নতুন পাসওয়ার্ড কার্যকর হয়েছে।`,
    }).catch(() => {});
  }
}

async function rejectResetRequest(
  session: ChatSession,
  adminChatId: string,
  reason = '',
  options?: { skipSheetPush?: boolean },
) {
  const cleanReason = clampString(reason, 300);

  // Discard staged new password — old active password remains 100% UNTOUCHED
  delete store.pendingPasswordHashes[session.shortCode];

  session.approvalStatus = 'rejected';
  session.approvalNote =
    cleanReason ||
    'বর্তমান পাসওয়ার্ড যাচাইয়ে মেলেনি বা তথ্য সঠিক নয়। আপনার পুরোনো পাসওয়ার্ড অপরিবর্তিত রয়েছে।';
  session.status = 'open';
  session.resetCompleted = false;
  updateSession(session);

  const existingSub = store.submissions.find((s) => s.shortCode === session.shortCode);
  if (existingSub) {
    const updated: FormSubmissionRecord = {
      ...existingSub,
      approvalStatus: 'rejected',
    };
    if (options?.skipSheetPush) {
      const idx = store.submissions.findIndex((s) => s.shortCode === updated.shortCode);
      if (idx >= 0) store.submissions[idx] = updated;
      scheduleSave();
    } else {
      await upsertSubmissionAsync(updated);
    }
  } else {
    scheduleSave();
  }

  appendMessage(session.id, {
    id: createId('msg'),
    sessionId: session.id,
    senderRole: 'agent',
    senderName: `${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট অ্যাডমিন`,
    text: `❌ আপনার পাসওয়ার্ড পরিবর্তনের আবেদনটি বাতিল (CANCEL) করা হয়েছে।\nকারণ: ${session.approvalNote}`,
    isButton: false,
    createdAt: Date.now(),
  });

  if (adminChatId) {
    await telegramApi('sendMessage', {
      chat_id: adminChatId,
      text: `❌ #${session.shortCode} CANCEL করা হয়েছে। পুরোনো পাসওয়ার্ড অপরিবর্তিত রয়েছে।`,
    }).catch(() => {});
  }
}

function ensureSessionForSubmission(found: FormSubmissionRecord): ChatSession {
  const existing = findSessionByShortCode(found.shortCode);
  if (existing) return existing;
  const created: ChatSession = {
    id: `sess_${found.shortCode}`,
    shortCode: found.shortCode,
    gameId: found.username,
    status: found.approvalStatus === 'pending' ? 'waiting_agent' : 'open',
    category: 'উইথড্রয়াল পাসওয়ার্ড ভুলে গেছি',
    createdAt: found.submittedAt,
    updatedAt: Date.now(),
    approvalStatus: found.approvalStatus,
    currentPasswordMatch: found.currentPasswordMatch,
  };
  store.sessions[created.id] = created;
  return created;
}

function findSessionByShortCode(shortCode: string): ChatSession | null {
  const code = shortCode.trim().toUpperCase().replace(/^#/, '');
  for (const session of Object.values(store.sessions)) {
    if (session.shortCode === code) return session;
  }
  return null;
}

async function handleTelegramUpdate(update: Record<string, unknown>) {
  // Handle Telegram inline keyboard approval/rejection buttons
  const callbackQuery = update.callback_query as
    | {
        id?: string;
        data?: string;
        message?: { message_id?: number; chat?: { id?: number | string } };
      }
    | undefined;

  if (callbackQuery && callbackQuery.id && callbackQuery.message?.chat?.id !== undefined) {
    const cbChatId = String(callbackQuery.message.chat.id);
    if (!TELEGRAM_ADMIN_CHAT_ID || !safeCompare(cbChatId, TELEGRAM_ADMIN_CHAT_ID)) {
      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackQuery.id,
        text: 'অননুমোদিত অ্যাক্সেস।',
        show_alert: true,
      }).catch(() => {});
      return;
    }

    const data = String(callbackQuery.data || '');
    const actionMatch = data.match(/^(approve|reject):([A-Za-z0-9]{4,10})$/);
    if (actionMatch) {
      const action = actionMatch[1];
      const target = findSessionByShortCode(actionMatch[2]);
      if (!target) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackQuery.id,
          text: 'টিকিটটি পাওয়া যায়নি।',
          show_alert: true,
        }).catch(() => {});
        return;
      }

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackQuery.id,
        text: action === 'approve' ? 'অনুমোদন করা হচ্ছে…' : 'বাতিল করা হচ্ছে…',
      }).catch(() => {});

      if (typeof callbackQuery.message.message_id === 'number') {
        await telegramApi('editMessageReplyMarkup', {
          chat_id: cbChatId,
          message_id: callbackQuery.message.message_id,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
      }

      if (action === 'approve') {
        await approveResetRequest(target, cbChatId);
      } else {
        await rejectResetRequest(target, cbChatId);
      }
    }
    return;
  }

  const message = (update.message || update.edited_message) as
    | {
        message_id?: number;
        chat?: { id?: number | string };
        text?: string;
        caption?: string;
        reply_to_message?: { message_id?: number };
      }
    | undefined;

  if (!message || !message.chat || message.chat.id === undefined) return;
  const chatId = String(message.chat.id);
  const incomingText = clampString(message.text || message.caption || '', 2000);
  if (!incomingText) return;

  // Helpful command so admin can discover their Telegram Chat ID safely
  if (incomingText === '/id' || incomingText.startsWith('/id@')) {
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: `আপনার টেলিগ্রাম Chat ID: ${chatId}`,
    }).catch(() => {});
    return;
  }

  // Only process replies/commands from the configured admin chat
  if (!TELEGRAM_ADMIN_CHAT_ID || !safeCompare(chatId, TELEGRAM_ADMIN_CHAT_ID)) {
    return;
  }

  // Command: /approve CODE
  const approveCmd = incomingText.match(/^\/approve\s+#?([A-Za-z0-9]{4,10})$/i);
  if (approveCmd) {
    const target = findSessionByShortCode(approveCmd[1]);
    if (!target) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `টিকিট #${approveCmd[1].toUpperCase()} খুঁজে পাওয়া যায়নি।`,
      }).catch(() => {});
      return;
    }
    await approveResetRequest(target, chatId);
    return;
  }

  // Command: /reject CODE [reason]
  const rejectCmd = incomingText.match(/^\/reject\s+#?([A-Za-z0-9]{4,10})(?:\s+([\s\S]+))?$/i);
  if (rejectCmd) {
    const target = findSessionByShortCode(rejectCmd[1]);
    if (!target) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `টিকিট #${rejectCmd[1].toUpperCase()} খুঁজে পাওয়া যায়নি।`,
      }).catch(() => {});
      return;
    }
    await rejectResetRequest(target, chatId, rejectCmd[2] || '');
    return;
  }

  // Command: /close CODE
  const closeMatch = incomingText.match(/^\/close\s+#?([A-Za-z0-9]{4,10})$/i);
  if (closeMatch) {
    const target = findSessionByShortCode(closeMatch[1]);
    if (!target) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `টিকিট #${closeMatch[1].toUpperCase()} খুঁজে পাওয়া যায়নি।`,
      }).catch(() => {});
      return;
    }
    target.status = 'resolved';
    updateSession(target);
    appendMessage(target.id, {
      id: createId('msg'),
      sessionId: target.id,
      senderRole: 'agent',
      senderName: `${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট অ্যাডমিন`,
      text: 'আপনার কথোপকথনটি সমাধান হিসেবে বন্ধ করা হয়েছে। আরও সহায়তার প্রয়োজন হলে নতুন বার্তা পাঠান।',
      isButton: false,
      createdAt: Date.now(),
    });
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: `✅ টিকিট #${target.shortCode} সমাধান হিসেবে বন্ধ করা হয়েছে।`,
    }).catch(() => {});
    return;
  }

  // Command: /reply CODE message
  const replyCmd = incomingText.match(/^\/reply\s+#?([A-Za-z0-9]{4,10})\s+([\s\S]+)$/i);
  if (replyCmd) {
    const target = findSessionByShortCode(replyCmd[1]);
    const answerText = clampString(replyCmd[2], 2000);
    if (!target || !answerText) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `টিকিট #${replyCmd[1].toUpperCase()} খুঁজে পাওয়া যায়নি।`,
      }).catch(() => {});
      return;
    }
    deliverAdminReply(target, answerText);
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: `✅ #${target.shortCode}-এ উত্তর পাঠানো হয়েছে।`,
    }).catch(() => {});
    return;
  }

  // Direct reply to any forwarded ticket message
  const replyToId = message.reply_to_message?.message_id;
  if (typeof replyToId === 'number') {
    const sessionId = store.telegramMap[String(replyToId)];
    const target = sessionId ? store.sessions[sessionId] : null;
    if (target) {
      deliverAdminReply(target, incomingText);
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `✅ #${target.shortCode}-এ আপনার উত্তর পৌঁছে গেছে।`,
        reply_to_message_id: message.message_id,
      }).catch(() => {});
      return;
    }
  }
}

function deliverAdminReply(session: ChatSession, text: string) {
  session.status = 'open';
  updateSession(session);
  appendMessage(session.id, {
    id: createId('msg'),
    sessionId: session.id,
    senderRole: 'agent',
    senderName: `${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট অ্যাডমিন`,
    text,
    isButton: false,
    createdAt: Date.now(),
  });
}

async function startTelegramPolling() {
  if (!TELEGRAM_BOT_TOKEN || TELEGRAM_USE_WEBHOOK || pollingActive) return;
  pollingActive = true;

  // Ensure no conflicting webhook blocks polling
  try {
    await telegramApi('deleteWebhook', { drop_pending_updates: false });
  } catch {
    // Ignore webhook cleanup errors
  }

  const loop = async () => {
    while (pollingActive) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?offset=${store.lastUpdateId + 1}&timeout=25`,
        );
        const json = (await res.json()) as {
          ok?: boolean;
          result?: Array<{ update_id: number } & Record<string, unknown>>;
        };
        if (json.ok && Array.isArray(json.result)) {
          for (const upd of json.result) {
            if (typeof upd.update_id === 'number' && upd.update_id > store.lastUpdateId) {
              store.lastUpdateId = upd.update_id;
              scheduleSave();
            }
            await handleTelegramUpdate(upd);
          }
        }
      } catch (err) {
        console.error('Telegram polling error:', err instanceof Error ? err.message : String(err));
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  };

  void loop();
}

function sendBotFlow(session: ChatSession, flow: BotFlow) {
  if (flow.escalateToAgent) {
    session.status = 'waiting_agent';
    session.category = flow.title;
    updateSession(session);
  }
  appendMessage(session.id, {
    id: createId('msg'),
    sessionId: session.id,
    senderRole: 'bot',
    senderName: `${DEFAULT_DESK_SETTINGS.brandName} লাইভ এজেন্ট`,
    text: flow.message,
    isButton: false,
    quickReplyFlowKey: flow.flowKey,
    createdAt: Date.now(),
  });
}

export function createExpressApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // ---------- Chat API Routes ----------
  app.get('/api/chat/session', (req: Request, res: Response) => {
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.json({ session: null, messages: [], token: null });
      return;
    }
    res.json({
      session,
      messages: store.messages[session.id] || [],
      token: extractSessionToken(req),
    });
  });

  app.post('/api/chat/session', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const text = clampString(req.body?.message, 2000);
    const gameId = clampString(req.body?.gameId, 60);
    if (!text) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার বার্তা লিখুন।' });
      return;
    }

    const sessionId = createId('sess');
    const shortCode = createShortCode();
    const createdAt = Date.now();
    const session: ChatSession = {
      id: sessionId,
      shortCode,
      gameId,
      status: 'open',
      category: 'সাধারণ সহায়তা',
      createdAt,
      updatedAt: createdAt,
    };
    const token = signToken({
      id: sessionId,
      shortCode,
      category: session.category,
      createdAt,
      exp: createdAt + 30 * 24 * 60 * 60 * 1000,
    });

    store.sessions[sessionId] = session;
    store.tokenToSession[token] = sessionId;
    store.messages[sessionId] = [];

    const firstMsg: ChatMessage = {
      id: createId('msg'),
      sessionId,
      senderRole: 'customer',
      senderName: 'আপনি',
      text,
      isButton: false,
      createdAt: Date.now(),
    };
    store.messages[sessionId].push(firstMsg);

    const welcomeFlow = flowMap.get('welcome');
    if (welcomeFlow) {
      store.messages[sessionId].push({
        id: createId('msg'),
        sessionId,
        senderRole: 'bot',
        senderName: `${DEFAULT_DESK_SETTINGS.brandName} লাইভ এজেন্ট`,
        text: welcomeFlow.message,
        isButton: false,
        quickReplyFlowKey: welcomeFlow.flowKey,
        createdAt: Date.now() + 1,
      });
    }

    scheduleSave();
    setSessionCookie(req, res, token);

    void forwardToTelegram(session, text, '🆕 নতুন টিকিট');

    res.status(201).json({
      session,
      messages: store.messages[sessionId],
      token,
    });
  });

  app.post('/api/chat/message', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.status(401).json({ error: 'সেশন পাওয়া যায়নি। নতুন কথোপকথন শুরু করুন।' });
      return;
    }
    if (session.status === 'resolved') {
      res.status(409).json({ error: 'এই কথোপকথনটি ইতিমধ্যে সমাধান হয়েছে।' });
      return;
    }

    const text = clampString(req.body?.text, 2000);
    const isButton = Boolean(req.body?.isButton);
    const nextFlowKey = clampString(req.body?.nextFlowKey, 64);
    const attachmentName = clampString(req.body?.attachmentName, 160);

    if (!text && !attachmentName) {
      res.status(400).json({ error: 'বার্তা খালি রাখা যাবে না।' });
      return;
    }

    const finalText = text || `স্ক্রিনশট সংযুক্ত: ${attachmentName}`;
    const msg: ChatMessage = {
      id: createId('msg'),
      sessionId: session.id,
      senderRole: 'customer',
      senderName: 'আপনি',
      text: finalText,
      isButton,
      buttonPayload: nextFlowKey || undefined,
      attachmentName: attachmentName || undefined,
      createdAt: Date.now(),
    };
    appendMessage(session.id, msg);

    if (isButton && nextFlowKey) {
      const flow = flowMap.get(nextFlowKey);
      if (flow) {
        session.category = flow.title;
        if (flow.escalateToAgent) session.status = 'waiting_agent';
        updateSession(session);
        setTimeout(() => sendBotFlow(session, flow), 420);
        if (flow.escalateToAgent) {
          void forwardToTelegram(session, `বাটন নির্বাচিত: ${finalText}`, '🚨 যাচাই অনুরোধ');
        }
      }
    } else {
      const lower = finalText.toLowerCase();
      const isGreeting = ['hi', 'hello', 'hey', 'hii', 'হাই', 'হ্যালো', 'মেনু', 'menu'].includes(lower);
      if (isGreeting) {
        const welcomeFlow = flowMap.get('welcome');
        if (welcomeFlow) {
          setTimeout(() => sendBotFlow(session, welcomeFlow), 420);
        }
      }
      const note = attachmentName ? `${finalText}\n📎 ফাইল: ${attachmentName}` : finalText;
      void forwardToTelegram(session, note, '💬 কাস্টমার বার্তা');

      // When customer submits verification details inside withdrawal password flow, prompt the 3-step reset form
      const isWithdrawFlow = session.category.includes('উইথড্রয়াল পাসওয়ার্ড');
      if (isWithdrawFlow && !session.resetCompleted && !session.awaitingResetForm) {
        session.awaitingResetForm = true;
        updateSession(session);
        setTimeout(() => {
          appendMessage(session.id, {
            id: createId('msg'),
            sessionId: session.id,
            senderRole: 'bot',
            senderName: `${DEFAULT_DESK_SETTINGS.brandName} লাইভ এজেন্ট`,
            text: 'ধন্যবাদ! আপনার তথ্য গ্রহণ করা হয়েছে। এখন নিচের ফর্মটি পূরণ করে আপনার ইমেইলে ৬-ডিজিটের OTP যাচাই করুন এবং নতুন পাসওয়ার্ড সেট করুন।',
            isButton: false,
            createdAt: Date.now(),
          });
        }, 420);
      }
    }

    res.json({ ok: true, message: msg, session });
  });

  // ---------- 3-Step Verification, OTP & Password Reset Routes ----------
  app.post('/api/reset/open', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session || session.status === 'resolved') {
      res.status(401).json({ error: 'সক্রিয় সেশন পাওয়া যায়নি।' });
      return;
    }
    session.awaitingResetForm = true;
    updateSession(session);
    res.json({ ok: true, session });
  });

  app.post('/api/reset/send-otp', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session || session.status === 'resolved') {
      res.status(401).json({ error: 'সক্রিয় সেশন পাওয়া যায়নি।' });
      return;
    }

    const username = clampString(req.body?.username, 60);
    const walletName = clampString(req.body?.walletName, 60);
    const email = clampString(req.body?.email, 160).toLowerCase();

    if (username.length < 2) {
      res.status(400).json({ error: 'সঠিক ইউজারনেম লিখুন।' });
      return;
    }
    if (walletName.length < 2) {
      res.status(400).json({ error: 'ই-ওয়ালেটের নাম নির্বাচন বা লিখুন।' });
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা লিখুন।' });
      return;
    }

    const existingChallenge = otpChallenges.get(session.id);
    if (existingChallenge && Date.now() - existingChallenge.lastSentAt < 45000) {
      res.status(429).json({ error: 'নতুন OTP পাঠাতে অনুগ্রহ করে ৪৫ সেকেন্ড অপেক্ষা করুন।' });
      return;
    }

    if (!isSmtpConfigured()) {
      res.status(503).json({
        error: 'ইমেইল সার্ভার (SMTP) কনফিগার করা হয়নি। Secrets প্যানেলে SMTP_HOST, SMTP_USER ও SMTP_PASS যোগ করে সার্ভার রিস্টার্ট করুন।',
      });
      return;
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otpSalt, otp);

    try {
      await sendMailSafe(
        email,
        `${DEFAULT_DESK_SETTINGS.brandName} — আপনার ৬-ডিজিট যাচাই কোড (OTP)`,
        `হ্যালো ${username},\n\nআপনার ${DEFAULT_DESK_SETTINGS.brandName} পাসওয়ার্ড যাচাইয়ের জন্য ৬-ডিজিট এককালীন কোড (OTP) হলো:\n\n${otp}\n\nএই কোডটি ১০ মিনিটের জন্য বৈধ। আপনি এই অনুরোধ না করে থাকলে ইমেইলটি উপেক্ষা করুন।\n\n— ${DEFAULT_DESK_SETTINGS.brandName} কাস্টমার সার্ভিস`,
        buildOtpEmailHtml(username, otp),
      );
    } catch (err) {
      console.error('SMTP OTP send failed:', err instanceof Error ? err.message : String(err));
      res.status(502).json({ error: 'ইমেইলে OTP পাঠানো যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।' });
      return;
    }

    const expiresAt = Date.now() + 10 * 60 * 1000;
    const lastSentAt = Date.now();
    otpChallenges.set(session.id, {
      username,
      walletName,
      email,
      otpSalt,
      otpHash,
      expiresAt,
      lastSentAt,
      attempts: 0,
      verified: false,
    });

    // Return a stateless HMAC-signed challenge token (contains ONLY salted SHA-256 hash — NEVER plaintext OTP)
    const otpChallengeToken = signToken({
      sessionId: session.id,
      username,
      walletName,
      email,
      otpSalt,
      otpHash,
      lastSentAt,
      exp: expiresAt,
    });

    res.json({ ok: true, expiresInSeconds: 600, otpChallengeToken });
  });

  app.post('/api/reset/verify-otp', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session || session.status === 'resolved') {
      res.status(401).json({ error: 'সক্রিয় সেশন পাওয়া যায়নি।' });
      return;
    }

    const otp = clampString(req.body?.otp, 6);
    if (!/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: '৬-ডিজিটের সঠিক সংখ্যা কোড দিন।' });
      return;
    }

    const signedChallenge = verifySignedToken<SignedOtpChallengePayload>(req.body?.otpChallengeToken);
    const memoryChallenge = otpChallenges.get(session.id);

    // Prefer stateless HMAC challenge so verification works seamlessly across serverless containers
    const active =
      signedChallenge && signedChallenge.sessionId === session.id
        ? {
            username: signedChallenge.username,
            walletName: signedChallenge.walletName,
            email: signedChallenge.email,
            otpSalt: signedChallenge.otpSalt,
            otpHash: signedChallenge.otpHash,
            expiresAt: signedChallenge.exp,
          }
        : memoryChallenge
          ? {
              username: memoryChallenge.username,
              walletName: memoryChallenge.walletName,
              email: memoryChallenge.email,
              otpSalt: memoryChallenge.otpSalt,
              otpHash: memoryChallenge.otpHash,
              expiresAt: memoryChallenge.expiresAt,
            }
          : null;

    if (!active) {
      res.status(404).json({ error: 'কোনো সক্রিয় OTP পাওয়া যায়নি। আবার কোড পাঠান।' });
      return;
    }
    if (Date.now() > active.expiresAt) {
      otpChallenges.delete(session.id);
      res.status(410).json({ error: 'OTP-এর মেয়াদ শেষ হয়ে গেছে। নতুন কোড নিন।' });
      return;
    }
    if (memoryChallenge && memoryChallenge.attempts >= 5) {
      otpChallenges.delete(session.id);
      res.status(429).json({ error: 'অতিরিক্ত ভুল চেষ্টার কারণে কোড বাতিল হয়েছে। নতুন কোড নিন।' });
      return;
    }

    if (memoryChallenge) memoryChallenge.attempts += 1;
    const candidateHash = hashOtp(active.otpSalt, otp);
    if (!safeCompare(candidateHash, active.otpHash)) {
      const remaining = memoryChallenge ? Math.max(0, 5 - memoryChallenge.attempts) : 4;
      res.status(400).json({
        error: `ভুল OTP কোড। আর ${remaining} বার চেষ্টা করতে পারবেন।`,
      });
      return;
    }

    const resetGrantToken = signToken({
      sessionId: session.id,
      username: active.username,
      walletName: active.walletName,
      email: active.email,
      verified: true,
      exp: Date.now() + 15 * 60 * 1000,
    });

    if (memoryChallenge) {
      memoryChallenge.verified = true;
      memoryChallenge.grantHash = hashOtp(memoryChallenge.otpSalt, resetGrantToken);
    }
    res.json({ ok: true, resetGrantToken });
  });

  app.post('/api/reset/submit', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session || session.status === 'resolved') {
      res.status(401).json({ error: 'সক্রিয় সেশন পাওয়া যায়নি।' });
      return;
    }

    const grantToken = clampString(req.body?.resetGrantToken, 2048);
    const loginPassword = typeof req.body?.loginPassword === 'string' ? req.body.loginPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    const signedGrant = verifySignedToken<SignedResetGrantPayload>(grantToken);
    const challenge = otpChallenges.get(session.id);

    let verifiedUsername = '';
    let verifiedWallet = '';
    let verifiedEmail = '';

    if (signedGrant && signedGrant.verified === true && signedGrant.sessionId === session.id) {
      verifiedUsername = signedGrant.username;
      verifiedWallet = signedGrant.walletName;
      verifiedEmail = signedGrant.email;
    } else if (challenge && challenge.verified && challenge.grantHash && Date.now() <= challenge.expiresAt) {
      const providedGrantHash = hashOtp(challenge.otpSalt, grantToken);
      if (!grantToken || !safeCompare(providedGrantHash, challenge.grantHash)) {
        res.status(403).json({ error: 'অবৈধ যাচাই টোকেন। অনুগ্রহ করে আবার চেষ্টা করুন।' });
        return;
      }
      verifiedUsername = challenge.username;
      verifiedWallet = challenge.walletName;
      verifiedEmail = challenge.email;
    } else {
      res.status(403).json({ error: 'প্রথমে ইমেইল OTP যাচাই সম্পন্ন করুন।' });
      return;
    }

    if (loginPassword.length < 4 || loginPassword.length > 128) {
      res.status(400).json({ error: 'সঠিক বর্তমান লগইন পাসওয়ার্ড লিখুন।' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মেলেনি।' });
      return;
    }

    // Verify current password against stored salted scrypt hash (if user already has an active password)
    const userKey = verifiedUsername.trim().toLowerCase();
    const activeEntry = store.activePasswordHashes[userKey];
    const currentPasswordMatch: CurrentPasswordMatch = !activeEntry
      ? 'first_time'
      : verifyPasswordScrypt(loginPassword, activeEntry.salt, activeEntry.hash)
        ? 'matched'
        : 'mismatch';

    // Stage ONLY a salted scrypt hash of the NEW password in pendingPasswordHashes.
    // NEVER overwrite store.activePasswordHashes until Admin explicitly clicks APPROVE!
    const hashed = hashPasswordScrypt(newPassword);
    store.pendingPasswordHashes[session.shortCode] = {
      salt: hashed.salt,
      hash: hashed.hash,
      username: verifiedUsername,
      walletName: verifiedWallet,
      email: verifiedEmail,
      currentPasswordMatch,
      updatedAt: Date.now(),
    };

    // Immediately consume the one-time OTP challenge
    otpChallenges.delete(session.id);

    session.awaitingResetForm = false;
    session.resetCompleted = true;
    session.approvalStatus = 'pending';
    session.approvalNote = '';
    session.currentPasswordMatch = currentPasswordMatch;
    session.gameId = verifiedUsername;
    session.status = 'waiting_agent';
    updateSession(session);

    // Save redacted submission record and AWAIT Google Sheets webhook so Vercel never drops the write
    await upsertSubmissionAsync({
      shortCode: session.shortCode,
      submittedAt: Date.now(),
      username: verifiedUsername,
      walletName: verifiedWallet,
      email: verifiedEmail,
      otpVerified: true,
      approvalStatus: 'pending',
      currentPasswordMatch,
    });

    const matchNotice =
      currentPasswordMatch === 'matched'
        ? '✅ বর্তমান পাসওয়ার্ড: মিলেছে (APPROVE করা যাবে)'
        : currentPasswordMatch === 'mismatch'
          ? '❌ বর্তমান পাসওয়ার্ড: মেলেনি — সঙ্গে সঙ্গে CANCEL করুন!'
          : 'ℹ️ বর্তমান পাসওয়ার্ড: প্রথমবার আবেদন (ম্যানুয়ালি যাচাই করুন)';

    // Notify Telegram admin with inline APPROVE/CANCEL buttons (NEVER send passwords or OTPs)
    void forwardToTelegram(
      session,
      `ইমেইল OTP যাচাই সম্পন্ন হয়েছে — অনুমোদনের অপেক্ষায়।\n👤 ইউজারনেম: ${verifiedUsername}\n💳 ই-ওয়ালেট / উত্তোলন নাম: ${verifiedWallet}\n📧 ইমেইল: ${verifiedEmail}\n${matchNotice}\n🔒 Admin APPROVE না করা পর্যন্ত পুরোনো পাসওয়ার্ড অপরিবর্তিত থাকবে।\n\nকমান্ড: /approve ${session.shortCode} অথবা /reject ${session.shortCode} কারণ`,
      currentPasswordMatch === 'mismatch' ? '🚨 পাসওয়ার্ড মেলেনি — CANCEL করুন' : '⏳ অনুমোদনের অনুরোধ',
      {
        inline_keyboard: [
          [
            { text: '✅ APPROVE করুন', callback_data: `approve:${session.shortCode}` },
            { text: '❌ CANCEL করুন', callback_data: `reject:${session.shortCode}` },
          ],
        ],
      },
    );

    appendMessage(session.id, {
      id: createId('msg'),
      sessionId: session.id,
      senderRole: 'bot',
      senderName: `${DEFAULT_DESK_SETTINGS.brandName} লাইভ এজেন্ট`,
      text: `ধন্যবাদ ${verifiedUsername}! আপনার পাসওয়ার্ড পরিবর্তনের আবেদনটি অ্যাডমিনের পর্যালোচনার জন্য পাঠানো হয়েছে। Admin APPROVE না করা পর্যন্ত আপনার পুরোনো পাসওয়ার্ড অপরিবর্তিত থাকবে। সিদ্ধান্ত হলেই এখানে বার্তা এবং ${verifiedEmail} ঠিকানায় জানানো হবে।`,
      isButton: false,
      createdAt: Date.now(),
    });

    res.json({ ok: true, approvalStatus: 'pending', session });
  });

  // Admin-only redacted submission feed merged with persistent Google Sheets data.
  // Also reconciles APPROVE / CANCEL decisions made directly inside the Google Sheet!
  app.get('/api/reset/submissions', async (req: Request, res: Response) => {
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const sheetRows = await fetchSubmissionsFromAppsScript();
    if (sheetRows.length > 0) {
      const existingByCode = new Map(store.submissions.map((s) => [s.shortCode, s]));
      const reconciledActions: Array<{ code: string; status: 'approved' | 'rejected' }> = [];

      for (const sheetRow of sheetRows) {
        const local = existingByCode.get(sheetRow.shortCode);
        if (!local) {
          existingByCode.set(sheetRow.shortCode, sheetRow);
        } else if (
          local.approvalStatus === 'pending' &&
          (sheetRow.approvalStatus === 'approved' || sheetRow.approvalStatus === 'rejected')
        ) {
          reconciledActions.push({ code: sheetRow.shortCode, status: sheetRow.approvalStatus });
        } else if (!local.currentPasswordMatch && sheetRow.currentPasswordMatch) {
          existingByCode.set(sheetRow.shortCode, {
            ...local,
            currentPasswordMatch: sheetRow.currentPasswordMatch,
          });
        }
      }

      store.submissions = Array.from(existingByCode.values()).sort(
        (a, b) => b.submittedAt - a.submittedAt,
      );
      scheduleSave();

      for (const act of reconciledActions) {
        const found = store.submissions.find((s) => s.shortCode === act.code);
        if (!found) continue;
        const target = ensureSessionForSubmission(found);
        if (act.status === 'approved') {
          await approveResetRequest(target, TELEGRAM_ADMIN_CHAT_ID, { skipSheetPush: true });
        } else {
          await rejectResetRequest(
            target,
            TELEGRAM_ADMIN_CHAT_ID,
            'Google Sheet অ্যাডমিন প্যানেল থেকে বাতিল (CANCEL) করা হয়েছে।',
            { skipSheetPush: true },
          );
        }
      }
    }
    res.json({ submissions: store.submissions });
  });

  // Admin-only approve/reject actions from /admin panel
  app.post('/api/admin/submissions/:shortCode/approve', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const code = clampString(req.params.shortCode, 16).replace(/^#/, '').toUpperCase();
    let found = store.submissions.find((s) => s.shortCode === code);
    if (!found) {
      const sheetRows = await fetchSubmissionsFromAppsScript();
      found = sheetRows.find((s) => s.shortCode === code);
      if (found) {
        store.submissions.unshift(found);
      }
    }
    let target = findSessionByShortCode(code);
    if (!target) {
      if (!found) {
        res.status(404).json({ error: 'টিকিটটি পাওয়া যায়নি।' });
        return;
      }
      target = ensureSessionForSubmission(found);
    }

    const matchStatus =
      found?.currentPasswordMatch ||
      target.currentPasswordMatch ||
      store.pendingPasswordHashes[code]?.currentPasswordMatch;
    if (matchStatus === 'mismatch' && req.body?.confirmMismatch !== true) {
      res.status(409).json({
        code: 'CURRENT_PASSWORD_MISMATCH',
        error:
          'সতর্কতা: ইউজারের বর্তমান পাসওয়ার্ড মেলেনি! নিরাপত্তার জন্য এই আবেদনটি CANCEL করুন।',
      });
      return;
    }

    await approveResetRequest(target, TELEGRAM_ADMIN_CHAT_ID);
    res.json({ ok: true, submissions: store.submissions });
  });

  app.post('/api/admin/submissions/:shortCode/reject', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const code = clampString(req.params.shortCode, 16).replace(/^#/, '').toUpperCase();
    const reason = clampString(req.body?.reason, 300);
    let found = store.submissions.find((s) => s.shortCode === code);
    if (!found) {
      const sheetRows = await fetchSubmissionsFromAppsScript();
      found = sheetRows.find((s) => s.shortCode === code);
      if (found) {
        store.submissions.unshift(found);
      }
    }
    let target = findSessionByShortCode(code);
    if (!target) {
      if (!found) {
        res.status(404).json({ error: 'টিকিটটি পাওয়া যায়নি।' });
        return;
      }
      target = ensureSessionForSubmission(found);
    }
    await rejectResetRequest(target, TELEGRAM_ADMIN_CHAT_ID, reason);
    res.json({ ok: true, submissions: store.submissions });
  });

  // Admin-only full chat session management from /admin panel
  app.get('/api/admin/sessions', async (req: Request, res: Response) => {
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const items = Object.values(store.sessions)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100)
      .map((s) => ({
        session: s,
        messages: store.messages[s.id] || [],
      }));
    res.json({ items });
  });

  app.post('/api/admin/sessions/:sessionId/reply', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const sessionId = clampString(req.params.sessionId, 128);
    const target = store.sessions[sessionId];
    if (!target) {
      res.status(404).json({ error: 'কথোপকথনটি পাওয়া যায়নি।' });
      return;
    }
    const text = clampString(req.body?.text, 2000);
    if (!text) {
      res.status(400).json({ error: 'উত্তরের বার্তা খালি রাখা যাবে না।' });
      return;
    }
    deliverAdminReply(target, text);
    res.json({ ok: true, session: target, messages: store.messages[target.id] || [] });
  });

  app.post('/api/admin/sessions/:sessionId/close', async (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const allowed = await verifyGoogleAdminToken(req.headers.authorization);
    if (!allowed) {
      res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস। অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।' });
      return;
    }
    const sessionId = clampString(req.params.sessionId, 128);
    const target = store.sessions[sessionId];
    if (!target) {
      res.status(404).json({ error: 'কথোপকথনটি পাওয়া যায়নি।' });
      return;
    }
    target.status = 'resolved';
    updateSession(target);
    appendMessage(target.id, {
      id: createId('msg'),
      sessionId: target.id,
      senderRole: 'agent',
      senderName: `${DEFAULT_DESK_SETTINGS.brandName} সাপোর্ট অ্যাডমিন`,
      text: 'আপনার কথোপকথনটি সমাধান হিসেবে বন্ধ করা হয়েছে। আরও সহায়তার প্রয়োজন হলে নতুন বার্তা পাঠান।',
      isButton: false,
      createdAt: Date.now(),
    });
    res.json({ ok: true, session: target, messages: store.messages[target.id] || [] });
  });

  app.post('/api/chat/replay', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session || session.status === 'resolved') {
      res.status(404).json({ error: 'সক্রিয় সেশন পাওয়া যায়নি।' });
      return;
    }
    const flowKey = clampString(req.body?.flowKey, 64);
    const flow = flowMap.get(flowKey);
    if (!flow) {
      res.status(404).json({ error: 'মেনু খুঁজে পাওয়া যায়নি।' });
      return;
    }
    sendBotFlow(session, flow);
    res.json({ ok: true });
  });

  app.post('/api/chat/rating', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.status(401).json({ error: 'সেশন পাওয়া যায়নি।' });
      return;
    }
    const ratingNum = Number(req.body?.rating);
    if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      res.status(400).json({ error: 'সঠিক রেটিং দিন (১–৫)।' });
      return;
    }
    session.rating = Math.round(ratingNum);
    session.ratingFeedback = clampString(req.body?.feedback, 500);
    updateSession(session);
    void forwardToTelegram(
      session,
      `রেটিং: ${session.rating}/5${session.ratingFeedback ? `\nমতামত: ${session.ratingFeedback}` : ''}`,
      '⭐ কাস্টমার রেটিং',
    );
    res.json({ ok: true, session });
  });

  app.post('/api/chat/reset', (req: Request, res: Response) => {
    if (!verifySameOrigin(req)) {
      res.status(403).json({ error: 'অননুমোদিত অনুরোধ।' });
      return;
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Real-time Server-Sent Events stream scoped strictly to caller's session
  app.get('/api/chat/stream', (req: Request, res: Response) => {
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const sessionId =
      (queryToken && store.tokenToSession[queryToken]) ||
      getAuthenticatedSession(req)?.id ||
      null;

    if (!sessionId || !store.sessions[sessionId]) {
      res.status(401).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClients.get(sessionId);
    if (!set) {
      set = new Set();
      sseClients.set(sessionId, set);
    }
    set.add(res);

    res.write(': connected\n\n');
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
      if (set && set.size === 0) {
        sseClients.delete(sessionId);
      }
    });
  });

  // ---------- Telegram Webhook Endpoint ----------
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    if (TELEGRAM_WEBHOOK_SECRET) {
      const headerSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      if (!safeCompare(headerSecret, TELEGRAM_WEBHOOK_SECRET)) {
        res.status(403).json({ ok: false });
        return;
      }
    }
    res.json({ ok: true });
    try {
      await handleTelegramUpdate((req.body || {}) as Record<string, unknown>);
    } catch (err) {
      console.error('Telegram webhook error:', err instanceof Error ? err.message : String(err));
    }
  });

  return app;
}

async function startStandaloneServer() {
  const app = createExpressApp();

  // ---------- Vite Dev / Static Production Serving ----------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cv666 LiveDesk running on http://localhost:${PORT}`);
    if (isTelegramConfigured() && !TELEGRAM_USE_WEBHOOK) {
      void startTelegramPolling();
    }
  });
}

if (!process.env.VERCEL) {
  void startStandaloneServer();
}
