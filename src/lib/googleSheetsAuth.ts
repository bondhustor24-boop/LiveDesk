import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { FormSubmissionRecord } from '../types';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope('email');
provider.addScope('profile');
for (const scope of SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Keep OAuth access token strictly in JS memory — NEVER localStorage or sessionStorage
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initSheetsAuth(
  onAuthSuccess: (user: User, token: string) => void,
  onAuthFailure: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthFailure();
    }
  });
}

export function initAdminAuth(
  onAuthSuccess: (user: User, idToken: string, accessToken: string | null) => void,
  onAuthFailure: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      void user
        .getIdToken()
        .then((idToken) => onAuthSuccess(user, idToken, cachedAccessToken))
        .catch(() => {
          if (!isSigningIn) onAuthFailure();
        });
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthFailure();
    }
  });
}

export async function signInForAdmin(): Promise<{
  user: User;
  idToken: string;
  accessToken: string | null;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    const idToken = await result.user.getIdToken(true);
    return { user: result.user, idToken, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signInForSheets(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google Sheets অ্যাক্সেস টোকেন পাওয়া যায়নি।');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutSheets(): Promise<void> {
  await signOut(auth);
  cachedAccessToken = null;
}

export function getCachedSheetsToken(): string | null {
  return cachedAccessToken;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export async function createSupportSpreadsheet(
  accessToken: string,
  title: string,
): Promise<{ spreadsheetId: string; sheetTitle: string; url: string }> {
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: 'ফর্ম ডেটা' } }],
    }),
  });
  if (res.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || 'নতুন Google Sheet তৈরি করা যায়নি।');
  }
  const data = (await res.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const sheetTitle = data.sheets?.[0]?.properties?.title || 'ফর্ম ডেটা';

  // Write Bengali header row (never includes password or OTP columns)
  const headerRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(data.spreadsheetId)}/values/${encodeURIComponent(`'${sheetTitle}'!A1:H1`)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [
          [
            'টিকিট নম্বর',
            'জমা দেওয়ার সময়',
            'ইউজারনেম',
            'ই-ওয়ালেট নাম / উত্তোলন নাম',
            'ইমেইল',
            'OTP যাচাই',
            'অনুমোদন স্ট্যাটাস',
            'বর্তমান পাসওয়ার্ড যাচাই',
          ],
        ],
      }),
    },
  );
  if (headerRes.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!headerRes.ok) {
    throw new Error('Google Sheet হেডার লেখা যায়নি।');
  }

  return {
    spreadsheetId: data.spreadsheetId,
    sheetTitle,
    url: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`,
  };
}

export async function fetchSpreadsheetInfo(
  accessToken: string,
  spreadsheetId: string,
): Promise<{ title: string; sheetTitles: string[] }> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (res.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error('Spreadsheet খুঁজে পাওয়া যায়নি অথবা অ্যাক্সেস নেই।');
  }
  const data = (await res.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  return {
    title: data.properties?.title || 'Google Sheet',
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title || '')
      .filter(Boolean),
  };
}

export async function syncSubmissionsToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  records: FormSubmissionRecord[],
): Promise<number> {
  const safeSheet = sheetTitle.replace(/'/g, "''");
  const range = `'${safeSheet}'!A:H`;

  // Ensure header exists on empty sheet
  const existingRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (existingRes.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!existingRes.ok) {
    throw new Error('Google Sheet ডেটা পড়া যায়নি।');
  }
  const existingJson = (await existingRes.json()) as { values?: string[][] };
  const existingRows = existingJson.values || [];

  const statusLabel = (st: FormSubmissionRecord['approvalStatus']) => {
    if (st === 'approved') return 'অনুমোদিত';
    if (st === 'rejected') return 'বাতিল';
    return 'অপেক্ষমাণ';
  };

  const matchLabel = (m?: FormSubmissionRecord['currentPasswordMatch']) => {
    if (m === 'matched') return 'মিলেছে';
    if (m === 'mismatch') return 'মেলেনি';
    return 'প্রথমবার';
  };

  const formatRow = (r: FormSubmissionRecord): string[] => [
    `#${r.shortCode}`,
    new Date(r.submittedAt).toLocaleString('bn-BD'),
    r.username,
    r.walletName,
    r.email,
    r.otpVerified ? 'যাচাইকৃত' : 'অযাচাইকৃত',
    statusLabel(r.approvalStatus),
    matchLabel(r.currentPasswordMatch),
  ];

  // Replace entire structured range (header + all records) cleanly so approval statuses stay synced
  const allRows: string[][] = [
    [
      'টিকিট নম্বর',
      'জমা দেওয়ার সময়',
      'ইউজারনেম',
      'ই-ওয়ালেট নাম / উত্তোলন নাম',
      'ইমেইল',
      'OTP যাচাই',
      'অনুমোদন স্ট্যাটাস',
      'বর্তমান পাসওয়ার্ড যাচাই',
    ],
    ...records.map(formatRow),
  ];

  // Keep any manually added extra rows whose ticket code is not in server records
  const serverCodes = new Set(records.map((r) => `#${r.shortCode}`));
  for (let i = 1; i < existingRows.length; i++) {
    const row = existingRows[i];
    if (row && row[0] && !serverCodes.has(row[0])) {
      allRows.push(row);
    }
  }

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${safeSheet}'!A1:H${allRows.length}`)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: allRows }),
    },
  );
  if (updateRes.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!updateRes.ok) {
    throw new Error('Google Sheet-এ ডেটা লেখা যায়নি।');
  }

  return records.length;
}
