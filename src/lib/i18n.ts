export type AppLang = 'en' | 'hi' | 'bn';

export const LANG_OPTIONS: Array<{ id: AppLang; label: string; speechLocale: string }> = [
  { id: 'en', label: 'EN', speechLocale: 'en-IN' },
  { id: 'hi', label: 'हिन्दी', speechLocale: 'hi-IN' },
  { id: 'bn', label: 'বাংলা', speechLocale: 'bn-IN' },
];

export interface UiStrings {
  navStation: string;
  navTraining: string;
  navKitchen: string;
  navNutrition: string;
  navAlerts: string;
  navAttendance: string;
  navDistrict: string;
  navDevice: string;
  signIn: string;
  installApp: string;
  offlineLabel: string;
  syncNow: string;
  pendingSync: string;
  stationTitle: string;
  engineLocal: string;
  engineParallel: string;
  engineCloud: string;
  trainModels: string;
  startAuto: string;
  stopAuto: string;
  dualCam: string;
  singleCam: string;
  voiceOn: string;
  voiceOff: string;
  scanNow: string;
  matchSensitivity: string;
  strictLabel: string;
  fastLabel: string;
  queueMode: string;
  singleStudent: string;
  footerSub: string;
}

export const UI_STRINGS: Record<AppLang, UiStrings> = {
  en: {
    navStation: 'Live Station',
    navTraining: 'Training',
    navKitchen: 'Kitchen',
    navNutrition: 'Nutrition',
    navAlerts: 'Alerts',
    navAttendance: 'Attendance',
    navDistrict: 'District',
    navDevice: 'Device',
    signIn: 'Sign In',
    installApp: 'Install App',
    offlineLabel: 'Offline Mode',
    syncNow: 'Sync Now',
    pendingSync: 'pending',
    stationTitle: 'Live Vision & IoT Inspection Station',
    engineLocal: 'Local Free',
    engineParallel: 'Parallel',
    engineCloud: 'Cloud API',
    trainModels: 'Train Models',
    startAuto: 'Start Auto-Detect',
    stopAuto: 'Stop Auto-Detect',
    dualCam: 'Dual Camera',
    singleCam: 'Single Camera',
    voiceOn: 'Voice On',
    voiceOff: 'Voice Off',
    scanNow: 'Scan Now',
    matchSensitivity: 'Face Match Cutoff',
    strictLabel: 'Strict',
    fastLabel: 'Fast',
    queueMode: 'Queue Mode (Multi)',
    singleStudent: 'Single Student',
    footerSub: 'PoshanDrishti · PM POSHAN Mid-Day Meal Monitoring Console',
  },
  hi: {
    navStation: 'लाइव केंद्र',
    navTraining: 'प्रशिक्षण',
    navKitchen: 'रसोई',
    navNutrition: 'पोषण',
    navAlerts: 'चेतावनी',
    navAttendance: 'उपस्थिति',
    navDistrict: 'ज़िला',
    navDevice: 'उपकरण',
    signIn: 'साइन इन',
    installApp: 'ऐप इंस्टॉल',
    offlineLabel: 'ऑफ़लाइन मोड',
    syncNow: 'अभी सिंक करें',
    pendingSync: 'बाकी',
    stationTitle: 'लाइव दृष्टि एवं IoT निरीक्षण केंद्र',
    engineLocal: 'स्थानीय मुफ़्त',
    engineParallel: 'दोनों साथ',
    engineCloud: 'क्लाउड API',
    trainModels: 'मॉडल प्रशिक्षित',
    startAuto: 'ऑटो-डिटेक्ट चालू',
    stopAuto: 'बंद करें',
    dualCam: 'दोहरे कैमरे',
    singleCam: 'एक कैमरा',
    voiceOn: 'आवाज़ चालू',
    voiceOff: 'आवाज़ बंद',
    scanNow: 'अभी स्कैन करें',
    matchSensitivity: 'चेहरा मिलान सीमा',
    strictLabel: 'सख्त',
    fastLabel: 'तेज़',
    queueMode: 'कतार मोड (कई छात्र)',
    singleStudent: 'एक छात्र',
    footerSub: 'पोषणदृष्टि · पीएम पोषण मध्याह्न भोजन निगरानी प्रणाली',
  },
  bn: {
    navStation: 'লাইভ কেন্দ্র',
    navTraining: 'প্রশিক্ষণ',
    navKitchen: 'রান্নাঘর',
    navNutrition: 'পুষ্টি',
    navAlerts: 'সতর্কতা',
    navAttendance: 'উপস্থিতি',
    navDistrict: 'জেলা',
    navDevice: 'ডিভাইস',
    signIn: 'সাইন ইন',
    installApp: 'অ্যাপ ইনস্টল',
    offlineLabel: 'অফলাইন মোড',
    syncNow: 'এখনই সিঙ্ক করুন',
    pendingSync: 'বাকি',
    stationTitle: 'লাইভ ভিশন ও IoT পরিদর্শন কেন্দ্র',
    engineLocal: 'স্থানীয় ফ্রি',
    engineParallel: 'একসাথে দুটি',
    engineCloud: 'ক্লাউড API',
    trainModels: 'মডেল প্রশিক্ষণ',
    startAuto: 'অটো-ডিটেক্ট চালু',
    stopAuto: 'বন্ধ করুন',
    dualCam: 'দুটি ক্যামেরা',
    singleCam: 'একটি ক্যামেরা',
    voiceOn: 'ভয়েস চালু',
    voiceOff: 'ভয়েস বন্ধ',
    scanNow: 'এখনই স্ক্যান করুন',
    matchSensitivity: 'মুখ মেলানোর সীমা',
    strictLabel: 'কঠোর',
    fastLabel: 'দ্রুত',
    queueMode: 'লাইন মোড (একাধিক)',
    singleStudent: 'একজন ছাত্র',
    footerSub: 'পোষণদৃষ্টি · পিএম পোষণ মিড-ডে মিল পর্যবেক্ষণ ব্যবস্থা',
  },
};

export function formatSpokenStudentRecorded(
  lang: AppLang,
  studentName: string,
  rollNumber: string,
  hasFilledPlate: boolean,
  mealLabel?: string
): string {
  const dish = mealLabel ? ` (${mealLabel})` : '';
  if (lang === 'hi') {
    return hasFilledPlate
      ? `रोल नंबर ${rollNumber}, ${studentName}, भरी हुई थाली दर्ज हो गई${dish}।`
      : `रोल नंबर ${rollNumber}, ${studentName}, खाली थाली मिली।`;
  }
  if (lang === 'bn') {
    return hasFilledPlate
      ? `রোল নম্বর ${rollNumber}, ${studentName}, ভরা থালা নথিভুক্ত হয়েছে${dish}।`
      : `রোল নম্বর ${rollNumber}, ${studentName}, খালি থালা পাওয়া গেছে।`;
  }
  return hasFilledPlate
    ? `Roll ${rollNumber}, ${studentName}, filled plate recorded${dish}.`
    : `Roll ${rollNumber}, ${studentName}, empty plate detected.`;
}

export function formatSpokenAlert(lang: AppLang, status: 'WARNING' | 'CRITICAL', title?: string): string {
  if (lang === 'hi') {
    return status === 'CRITICAL'
      ? `गंभीर चेतावनी: ${title || 'भोजन या स्वच्छता की तुरंत जांच करें।'}`
      : `सूचना: ${title || 'भोजन गुणवत्ता की जांच करें।'}`;
  }
  if (lang === 'bn') {
    return status === 'CRITICAL'
      ? `জরুরি সতর্কতা: ${title || 'খাবার বা পরিচ্ছন্নতা অবিলম্বে পরীক্ষা করুন।'}`
      : `সতর্কতা: ${title || 'খাবারের মান পরীক্ষা করুন।'}`;
  }
  return status === 'CRITICAL'
    ? `Critical alert: ${title || 'Check meal hygiene or safety immediately.'}`
    : `Warning: ${title || 'Review meal quality reading.'}`;
}

export function formatSpokenDuplicate(lang: AppLang, studentName: string): string {
  if (lang === 'hi') {
    return `${studentName} की आज की हाज़िरी पहले ही दर्ज है।`;
  }
  if (lang === 'bn') {
    return `${studentName}-এর আজকের উপস্থিতি আগেই নথিভুক্ত হয়েছে।`;
  }
  return `${studentName} is already recorded for today's meal.`;
}

export function formatSpokenQualityCue(
  lang: AppLang,
  issue: 'TOO_DARK' | 'OVEREXPOSED' | 'BLURRY' | 'FACE_TOO_SMALL' | 'FACE_CLIPPED'
): string {
  if (lang === 'hi') {
    if (issue === 'TOO_DARK') return 'रोशनी कम है, कृपया लाइट बढ़ाएं।';
    if (issue === 'OVEREXPOSED') return 'रोशनी बहुत तेज है, कैमरा थोड़ा घुमाएं।';
    if (issue === 'BLURRY') return 'छवि धुंधली है, कृपया कैमरा स्थिर रखें।';
    if (issue === 'FACE_TOO_SMALL') return 'चेहरा बहुत दूर है, कृपया थोड़ा पास आएं।';
    return 'चेहरा फ्रेम से बाहर जा रहा है, बीच में खड़े हों।';
  }
  if (lang === 'bn') {
    if (issue === 'TOO_DARK') return 'আলো কম, অনুগ্রহ করে আলো বাড়ান।';
    if (issue === 'OVEREXPOSED') return 'আলো বেশি, ক্যামেরা একটু ঘোরান।';
    if (issue === 'BLURRY') return 'ছবি ঝাপসা, ক্যামেরা স্থির রাখুন।';
    if (issue === 'FACE_TOO_SMALL') return 'মুখ অনেক দূরে, একটু কাছে আসুন।';
    return 'মুখ ফ্রেমের বাইরে যাচ্ছে, মাঝখানে দাঁড়ান।';
  }
  if (issue === 'TOO_DARK') return 'Scene is too dark. Please improve lighting.';
  if (issue === 'OVEREXPOSED') return 'Scene is too bright. Adjust camera angle.';
  if (issue === 'BLURRY') return 'Image is blurry. Please hold the camera steady.';
  if (issue === 'FACE_TOO_SMALL') return 'Face is too far. Please step closer to the camera.';
  return 'Face is near the edge. Center inside the camera frame.';
}

export function formatSpokenSpoofWarning(lang: AppLang): string {
  if (lang === 'hi') return 'सावधान: कृपया असली व्यक्ति कैमरे के सामने आएं, फ़ोटो नहीं।';
  if (lang === 'bn') return 'সতর্কতা: ছবি নয়, অনুগ্রহ করে আসল ছাত্র ক্যামেরার সামনে আসুন।';
  return 'Liveness warning: please present a live person, not a photo or screen.';
}

