export type AppLang = 'en' | 'hi' | 'bn';

export const LANG_OPTIONS: Array<{ id: AppLang; label: string; speechLocale: string }> = [
  { id: 'en', label: 'EN', speechLocale: 'en-IN' },
  { id: 'hi', label: 'हिन्दी', speechLocale: 'hi-IN' },
  { id: 'bn', label: 'বাংলা', speechLocale: 'bn-IN' },
];

export interface UiStrings {
  navStation: string;
  navTraining: string;
  navNutrition: string;
  navAlerts: string;
  navAttendance: string;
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
  footerSub: string;
}

export const UI_STRINGS: Record<AppLang, UiStrings> = {
  en: {
    navStation: 'Live Station',
    navTraining: 'Training',
    navNutrition: 'Nutrition',
    navAlerts: 'Alerts',
    navAttendance: 'Attendance',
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
    footerSub: 'PoshanDrishti · PM POSHAN Mid-Day Meal Monitoring Console',
  },
  hi: {
    navStation: 'लाइव केंद्र',
    navTraining: 'प्रशिक्षण',
    navNutrition: 'पोषण',
    navAlerts: 'चेतावनी',
    navAttendance: 'उपस्थिति',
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
    footerSub: 'पोषणदृष्टि · पीएम पोषण मध्याह्न भोजन निगरानी प्रणाली',
  },
  bn: {
    navStation: 'লাইভ কেন্দ্র',
    navTraining: 'প্রশিক্ষণ',
    navNutrition: 'পুষ্টি',
    navAlerts: 'সতর্কতা',
    navAttendance: 'উপস্থিতি',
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
