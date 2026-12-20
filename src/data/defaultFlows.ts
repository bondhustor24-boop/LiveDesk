import type { BotFlow, DeskSettings } from '../types';

export const DEFAULT_DESK_SETTINGS: DeskSettings = {
  brandName: 'Cv666',
  welcomeTitle: '✨ Cv666 -এ আপনাকে স্বাগতম ✨',
  welcomeSubtitle: '🌟 CV666-এ শুরু হলো পুরস্কারের ঝড়! 🌟',
  cardGreeting: 'হ্যালো, আমি আপনাকে সেবা করতে খুব খুশি। আমি কীভাবে আপনাকে সাহায্য করতে পারি?',
  replyEstimate: 'সাধারণত কয়েক ঘণ্টার মধ্যে উত্তর দেওয়া হয়',
  onlineAgentCount: 29,
};

export const DEFAULT_BOT_FLOWS: BotFlow[] = [
  {
    id: 'welcome',
    flowKey: 'welcome',
    title: 'মূল মেনু',
    message:
      '🎰 -Cv666- অনলাইন কাস্টমার সার্ভিসে আপনাকে স্বাগতম!\nআমরা আপনাকে কীভাবে সহায়তা করতে পারি?',
    buttons: [
      { label: 'কীভাবে অ্যাকাউন্ট খুলবেন', nextFlowKey: 'open_acc' },
      { label: 'কীভাবে ই-ওয়ালেট যোগ করবেন', nextFlowKey: 'add_wallet' },
      { label: 'অ্যাকাউন্টের তথ্য পূরণ করুন', nextFlowKey: 'acc_info' },
      { label: '🎁 প্রচারমূলক কর্মসূচি 🎁', nextFlowKey: 'promotion' },
      { label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', nextFlowKey: 'online_service' },
    ],
    escalateToAgent: false,
    order: 1,
  },
  {
    id: 'online_service',
    flowKey: 'online_service',
    title: 'অনলাইন পরিষেবা',
    message: 'দয়া করে আপনার প্রয়োজনীয় সহায়তার বিষয়টি নির্বাচন করুন।',
    buttons: [
      { label: 'পাসওয়ার্ড ভুলে গেছি', nextFlowKey: 'password_forgot' },
      { label: 'ডিপোজিট সংক্রান্ত সমস্যা', nextFlowKey: 'deposit_issue' },
      { label: 'উত্তোলন সম্পর্কিত সমস্যা', nextFlowKey: 'withdraw_issue' },
      { label: 'গেম রক্ষণাবেক্ষণ', nextFlowKey: 'maintenance' },
      { label: 'ইভেন্ট সংক্রান্ত সমস্যা', nextFlowKey: 'promo_issue' },
      { label: 'অ্যাকাউন্ট নিবন্ধন ও যাচাইকরণ', nextFlowKey: 'acc_verify' },
      { label: 'অন্যান্য বিষয়', nextFlowKey: 'others' },
    ],
    escalateToAgent: false,
    order: 2,
  },
  {
    id: 'password_forgot',
    flowKey: 'password_forgot',
    title: 'পাসওয়ার্ড ভুলে গেছি',
    message:
      'হ্যালো, আপনাকে দ্রুত সহায়তা করতে, অনুগ্রহ করে আপনার গেম অ্যাকাউন্টটি দিন।\nআপনি কি [লগইন পাসওয়ার্ড] ভুলে গেছেন নাকি [উইথড্রয়াল পাসওয়ার্ড]?\nযদি সুবিধা হয়, তাহলে আমাদের জানান, আমি এখনই আপনাকে সহায়তা করব।',
    buttons: [
      { label: 'লগইন পাসওয়ার্ড', nextFlowKey: 'password_login' },
      { label: 'উইথড্রয়াল পাসওয়ার্ড', nextFlowKey: 'password_withdraw' },
    ],
    escalateToAgent: false,
    order: 3,
  },
  {
    id: 'password_withdraw',
    flowKey: 'password_withdraw',
    title: 'উইথড্রয়াল পাসওয়ার্ড যাচাই',
    message:
      'হ্যালো, আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করার জন্য, অনুগ্রহ করে যাচাইয়ের উদ্দেশ্যে নিচের তথ্যগুলো প্রদান করুন:\n\n1. লিঙ্ক করা মোবাইল নম্বর / লিঙ্ক করা ইমেইল ঠিকানা\n2. অ্যাকাউন্টের সাথে লিঙ্ক করা নাম\n3. সর্বশেষ ডিপোজিটের স্ক্রিনশট\n4. সর্বশেষ লিঙ্ক করা ওয়ালেট নম্বরের APP স্ক্রিনশট (স্ক্রিনশটে সম্পূর্ণ ওয়ালেট নম্বর স্পষ্টভাবে দেখা যেতে হবে)\n\nআপনার তথ্য আমাদের সাপোর্ট অ্যাডমিনের কাছে টেলিগ্রামে পাঠানো হয়েছে।',
    buttons: [{ label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' }],
    escalateToAgent: true,
    order: 4,
  },
  {
    id: 'password_login',
    flowKey: 'password_login',
    title: 'লগইন পাসওয়ার্ড রিসেট',
    message:
      'লগইন পাসওয়ার্ড রিসেট করার জন্য অনুগ্রহ করে নিচের তথ্যগুলো পাঠান:\n\n1. আপনার গেম ইউজারনেম / অ্যাকাউন্ট আইডি\n2. নিবন্ধিত মোবাইল নম্বর অথবা ইমেইল ঠিকানা\n3. সর্বশেষ ডিপোজিট লেনদেনের তারিখ ও পরিমাণ\n\nতথ্য যাচাই শেষে আমাদের লাইভ অ্যাডমিন আপনাকে নতুন পাসওয়ার্ড সেট করতে সহায়তা করবেন।',
    buttons: [
      { label: 'উইথড্রয়াল পাসওয়ার্ড', nextFlowKey: 'password_withdraw' },
      { label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' },
    ],
    escalateToAgent: true,
    order: 5,
  },
  {
    id: 'open_acc',
    flowKey: 'open_acc',
    title: 'অ্যাকাউন্ট খোলার নিয়ম',
    message:
      'Cv666-এ নতুন অ্যাকাউন্ট খোলার নিয়মাবলী:\n\n1. হোম পেজ থেকে "রেজিস্টার" বাটনে ক্লিক করুন।\n2. আপনার ইউজারনেম, শক্তিশালী পাসওয়ার্ড ও সক্রিয় মোবাইল নম্বর দিন।\n3. রেফারেল কোড থাকলে সেটি লিখুন এবং শর্তাবলী মেনে জমা দিন।\n4. নিবন্ধন সম্পন্ন হলে প্রোফাইল থেকে আপনার ই-ওয়ালেট যুক্ত করুন।',
    buttons: [
      { label: 'কীভাবে ই-ওয়ালেট যোগ করবেন', nextFlowKey: 'add_wallet' },
      { label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', nextFlowKey: 'online_service' },
    ],
    escalateToAgent: false,
    order: 6,
  },
  {
    id: 'add_wallet',
    flowKey: 'add_wallet',
    title: 'ই-ওয়ালেট যোগ করার নিয়ম',
    message:
      'ই-ওয়ালেট (বিকাশ / নগদ / রকেট) যুক্ত করার নিয়ম:\n\n1. লগইন করে "মেম্বার সেন্টার" -> "উত্তোলন" -> "ই-ওয়ালেট যোগ করুন" অপশনে যান।\n2. আপনার আসল নাম ও সম্পূর্ণ ওয়ালেট নম্বর সঠিকভাবে লিখুন।\n3. নিরাপত্তার জন্য একটি ৬-ডিজিটের উইথড্রয়াল পাসওয়ার্ড সেট করুন।\n4. মনে রাখবেন: অ্যাকাউন্টের নামের সাথে ওয়ালেট হোল্ডারের তথ্য মিল থাকতে হবে।',
    buttons: [
      { label: 'অ্যাকাউন্টের তথ্য পূরণ করুন', nextFlowKey: 'acc_info' },
      { label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', nextFlowKey: 'online_service' },
    ],
    escalateToAgent: false,
    order: 7,
  },
  {
    id: 'acc_info',
    flowKey: 'acc_info',
    title: 'অ্যাকাউন্টের তথ্য',
    message:
      'আপনার অ্যাকাউন্ট নিরাপদ রাখতে প্রোফাইলের এই তথ্যগুলো পূরণ করুন:\n\n• সম্পূর্ণ নাম (জাতীয় পরিচয়পত্র অনুযায়ী)\n• সক্রিয় মোবাইল নম্বর (ওটিপি যাচাইসহ)\n• ইমেইল ঠিকানা\n• জন্মতারিখ\n\nতথ্য পরিবর্তনে সমস্যা হলে নিচে "অনলাইন পরিষেবা" নির্বাচন করুন।',
    buttons: [
      { label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', nextFlowKey: 'online_service' },
      { label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' },
    ],
    escalateToAgent: false,
    order: 8,
  },
  {
    id: 'promotion',
    flowKey: 'promotion',
    title: 'প্রচারমূলক কর্মসূচি',
    message:
      '🎁 Cv666 চলমান প্রচারমূলক কর্মসূচি:\n\n• প্রথম ডিপোজিটে আকর্ষণীয় ওয়েলকাম বোনাস\n• দৈনিক ক্যাশব্যাক ও রিবেট অফার\n• ভিআইপি লেভেল আপগ্রেড রিওয়ার্ড ও ফ্রি স্পিন\n\nকোনো প্রমোশন বা বোনাস ক্লেইমে সমস্যা হলে আমাদের অ্যাডমিনের সাথে কথা বলুন।',
    buttons: [
      { label: 'ইভেন্ট সংক্রান্ত সমস্যা', nextFlowKey: 'promo_issue' },
      { label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' },
    ],
    escalateToAgent: false,
    order: 9,
  },
  {
    id: 'deposit_issue',
    flowKey: 'deposit_issue',
    title: 'ডিপোজিট সংক্রান্ত সমস্যা',
    message:
      'ডিপোজিট সংক্রান্ত সমস্যা দ্রুত সমাধানের জন্য অনুগ্রহ করে নিচের তথ্যগুলো প্রদান করুন:\n\n1. আপনার গেম অ্যাকাউন্ট আইডি\n2. ডিপোজিটের পরিমাণ ও সময়\n3. ট্রানজেকশন আইডি\n4. পেমেন্ট সফল হওয়ার স্পষ্ট স্ক্রিনশট\n\nআমাদের সাপোর্ট অ্যাডমিন শীঘ্রই টেলিগ্রাম থেকে আপনার উত্তর দেবেন।',
    buttons: [{ label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' }],
    escalateToAgent: true,
    order: 10,
  },
  {
    id: 'withdraw_issue',
    flowKey: 'withdraw_issue',
    title: 'উত্তোলন সম্পর্কিত সমস্যা',
    message:
      'উত্তোলন সংক্রান্ত সহায়তার জন্য অনুগ্রহ করে জানান:\n\n1. আপনার গেম অ্যাকাউন্ট আইডি\n2. উত্তোলনের পরিমাণ ও অর্ডার নম্বর\n3. লিঙ্ক করা ওয়ালেট নম্বর (শেষ ৪ ডিজিট)\n4. আপনার কোনো বোনাস টার্নওভার বাকি আছে কিনা\n\nআমাদের লাইভ অ্যাডমিন বিষয়টি পর্যালোচনা করছেন।',
    buttons: [
      { label: 'উইথড্রয়াল পাসওয়ার্ড', nextFlowKey: 'password_withdraw' },
      { label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' },
    ],
    escalateToAgent: true,
    order: 11,
  },
  {
    id: 'maintenance',
    flowKey: 'maintenance',
    title: 'গেম রক্ষণাবেক্ষণ',
    message:
      'কোনো গেম রক্ষণাবেক্ষণের অধীনে থাকলে সাময়িকভাবে প্রবেশ করা যায় না। সাধারণত ১–৩ ঘণ্টার মধ্যে সার্ভার স্বাভাবিক হয়ে যায়।\n\nরক্ষণাবেক্ষণ শেষেও সমস্যা হলে গেমের নাম ও বিবরণ লিখে পাঠান।',
    buttons: [
      { label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', nextFlowKey: 'online_service' },
      { label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' },
    ],
    escalateToAgent: false,
    order: 12,
  },
  {
    id: 'promo_issue',
    flowKey: 'promo_issue',
    title: 'ইভেন্ট সংক্রান্ত সমস্যা',
    message:
      'ইভেন্ট বা বোনাস সংক্রান্ত সহায়তার জন্য অনুগ্রহ করে আপনার:\n\n1. গেম অ্যাকাউন্ট আইডি\n2. প্রমোশন বা ইভেন্টের নাম\n3. আপনি যে সমস্যার সম্মুখীন হচ্ছেন তার সংক্ষিপ্ত বিবরণ লিখুন।\n\nআমাদের অ্যাডমিন দ্রুত আপনার সাথে যোগাযোগ করবেন।',
    buttons: [{ label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' }],
    escalateToAgent: true,
    order: 13,
  },
  {
    id: 'acc_verify',
    flowKey: 'acc_verify',
    title: 'অ্যাকাউন্ট নিবন্ধন ও যাচাইকরণ',
    message:
      'অ্যাকাউন্ট নিবন্ধন বা যাচাইকরণ সহায়তার জন্য অনুগ্রহ করে প্রদান করুন:\n\n1. আপনার গেম অ্যাকাউন্ট আইডি\n2. নিবন্ধিত মোবাইল নম্বর / ইমেইল\n3. যাচাইকরণে কী ধরনের সমস্যা হচ্ছে\n\nএকজন লাইভ অ্যাডমিন আপনার বার্তায় যুক্ত হচ্ছেন।',
    buttons: [{ label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' }],
    escalateToAgent: true,
    order: 14,
  },
  {
    id: 'others',
    flowKey: 'others',
    title: 'অন্যান্য বিষয়',
    message:
      'অনুগ্রহ করে আপনার সমস্যাটি বিস্তারিতভাবে লিখুন। আমাদের লাইভ কাস্টমার সার্ভিস অ্যাডমিন খুব শীঘ্রই টেলিগ্রাম থেকে আপনাকে সহায়তা করবেন।',
    buttons: [{ label: 'মূল মেনুতে ফিরে যান', nextFlowKey: 'welcome' }],
    escalateToAgent: true,
    order: 15,
  },
];
