import { LANG_OPTIONS, type AppLang } from './i18n';

const lastSpokenAt = new Map<string, number>();

export function speakMessage(
  text: string,
  lang: AppLang,
  dedupeKey: string,
  cooldownMs = 12000
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;

  const now = Date.now();
  const prev = lastSpokenAt.get(dedupeKey) ?? 0;
  if (now - prev < cooldownMs) return;
  lastSpokenAt.set(dedupeKey, now);

  try {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    const locale = LANG_OPTIONS.find((l) => l.id === lang)?.speechLocale || 'en-IN';
    utterance.lang = locale;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;

    const voices = synth.getVoices();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(lang));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    synth.cancel();
    synth.speak(utterance);
  } catch {
    // Ignore speech synthesis errors on unsupported headless environments
  }
}
