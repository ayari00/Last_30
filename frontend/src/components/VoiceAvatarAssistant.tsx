import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  Mic,
  MicOff,
  Play,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  AIAssistantExplainResponse,
  AssistantLanguage,
  AssistantMood,
  AssistantSettings,
  Business,
} from '../types/api';
import type { PageKey } from './Layout';
import { AvatarCanvas3D } from './AvatarCanvas3D';

interface VoiceAvatarAssistantProps {
  business: Business | null;
  activePage: PageKey;
  scenarioId?: number | null;
  settings: AssistantSettings;
  onUpdateSettings: (next: AssistantSettings) => void;
  triggerNonce: number;
}

const LANG_OPTIONS: { code: AssistantLanguage; short: string; label: string; bcp47: string[] }[] = [
  { code: 'en', short: 'EN', label: 'English', bcp47: ['en-US', 'en-GB', 'en'] },
  { code: 'fr', short: 'FR', label: 'Français', bcp47: ['fr-FR', 'fr-CA', 'fr'] },
  { code: 'ar', short: 'AR', label: 'العربية', bcp47: ['ar-SA', 'ar-EG', 'ar'] },
  { code: 'tn', short: 'TN', label: 'تونسي', bcp47: ['ar-TN', 'ar-DZ', 'ar-MA', 'ar-SA', 'ar'] },
];

const PAGE_LABELS: Record<PageKey, string> = {
  dashboard: 'Resilience Radar',
  'decision-lab': 'Decision Lab',
  interventions: 'Action Comparator',
  'financial-data': 'Financial Data',
  settings: 'Settings',
};

const ONBOARDING_BY_LANG: Record<AssistantLanguage, AIAssistantExplainResponse> = {
  en: {
    language: 'en',
    headline: 'Welcome to AHEAD',
    spoken_script:
      'Welcome to AHEAD! Start in Business Settings to create your business profile with your currency and starting cash balance, then import your financial data to unlock AI forecasts and simulations.',
    key_highlights: [
      'Step 1: Create your business profile in Settings',
      'Step 2: Import CSV, Excel, or scan an invoice',
      'Step 3: Explore Resilience Radar, Decision Lab & Action Plans',
    ],
    mood: 'analytical',
    suggested_followups: [],
  },
  fr: {
    language: 'fr',
    headline: 'Bienvenue sur AHEAD',
    spoken_script:
      'Bienvenue sur AHEAD ! Commencez dans Paramètres pour créer votre profil d’entreprise avec votre devise et votre solde initial, puis importez vos données pour activer les prévisions IA.',
    key_highlights: [
      'Étape 1 : Créer votre profil dans Paramètres',
      'Étape 2 : Importer un fichier CSV, Excel ou une facture',
      'Étape 3 : Analyser les risques et plans d’action par IA',
    ],
    mood: 'analytical',
    suggested_followups: [],
  },
  ar: {
    language: 'ar',
    headline: 'مرحباً بك في AHEAD',
    spoken_script:
      'مرحباً بك في منصة AHEAD. ابدأ من إعدادات النشاط بإنشاء ملف شركتك وتحديد العملة والرصيد الافتتاحي، ثم أضف معاملاتك المالية لتفعيل التحليل والتوقعات بالذكاء الاصطناعي.',
    key_highlights: [
      'الخطوة 1: إنشاء ملف الشركة في الإعدادات',
      'الخطوة 2: استيراد البيانات المالية أو الفواتير',
      'الخطوة 3: استعراض رادار المخاطر وخطط الإنقاذ',
    ],
    mood: 'analytical',
    suggested_followups: [],
  },
  tn: {
    language: 'tn',
    headline: 'مرحبا بيك في AHEAD',
    spoken_script:
      'مرحبا بيك في منصة AHEAD. ابدأ من إعدادات الشركة، اعمل بروفايل بالعملة والرصيد اللي عندك توّا، وبعدها صبّ المعطيات المالية متاعك باش الذكاء الاصطناعي يفسّرلك المخاطر ويعطيك الحلول.',
    key_highlights: [
      'المرحلة 1: اعمل بروفايل للشركة متاعك',
      'المرحلة 2: دخّل الفواتير ولا ملف الإكسيل',
      'المرحلة 3: شوف التوقعات واختبر خطط الإنقاذ',
    ],
    mood: 'analytical',
    suggested_followups: [],
  },
};

const UI_COPY: Record<
  AssistantLanguage,
  {
    explainBtn: string;
    thinking: string;
    placeholder: string;
    orbHint: string;
    readyPrompt: string;
  }
> = {
  en: {
    explainBtn: 'Explain This Page',
    thinking: 'Thinking...',
    placeholder: 'Ask me anything about this page...',
    orbHint: 'AHEAD 3D Voice',
    readyPrompt: 'Click "Explain This Page" and I will walk you through everything on screen.',
  },
  fr: {
    explainBtn: 'Expliquer cette page',
    thinking: 'Analyse en cours...',
    placeholder: 'Posez-moi une question sur cette page...',
    orbHint: 'AHEAD Voix 3D',
    readyPrompt: 'Cliquez sur « Expliquer cette page » pour une explication vocale complète.',
  },
  ar: {
    explainBtn: 'اشرح هذه الصفحة',
    thinking: 'جارٍ التحليل...',
    placeholder: 'اسألني أي سؤال حول هذه الصفحة...',
    orbHint: 'مساعد AHEAD ثلاثي الأبعاد',
    readyPrompt: 'اضغط على "اشرح هذه الصفحة" وسأشرح لك كل التفاصيل بالصوت.',
  },
  tn: {
    explainBtn: 'فسّرلي الصفحة هاذي',
    thinking: 'نحلّل في المعطيات...',
    placeholder: 'اسألني أي حاجة على الصفحة هاذي...',
    orbHint: 'مساعد AHEAD بالصوت',
    readyPrompt: 'انزل على "فسّرلي الصفحة هاذي" وتو نفسّرلك كل شي بالصوت خطوة بخطوة.',
  },
};

const MOOD_LABEL: Record<AssistantMood, { text: string; badgeClass: string }> = {
  calm: { text: 'Healthy', badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30' },
  analytical: { text: 'Advisor', badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/30' },
  caution: { text: 'Watch Out', badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/30' },
  critical: { text: 'Urgent Risk', badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/30' },
};

function pickVoiceForLanguage(lang: AssistantLanguage): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const prefixes = LANG_OPTIONS.find((l) => l.code === lang)?.bcp47 ?? ['en'];
  for (const prefix of prefixes) {
    const exact = voices.find((v) => v.lang.toLowerCase() === prefix.toLowerCase());
    if (exact) return exact;
    const partial = voices.find((v) =>
      v.lang.toLowerCase().startsWith(prefix.toLowerCase().slice(0, 2)),
    );
    if (partial) return partial;
  }
  return voices[0] ?? null;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function VoiceAvatarAssistant({
  business,
  activePage,
  scenarioId = null,
  settings,
  onUpdateSettings,
  triggerNonce,
}: VoiceAvatarAssistantProps) {
  const [expanded, setExpanded] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [question, setQuestion] = useState('');
  const [listening, setListening] = useState(false);
  const [briefing, setBriefing] = useState<AIAssistantExplainResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const lastAutoKeyRef = useRef<string | null>(null);
  const lastTriggerRef = useRef<number>(triggerNonce);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const speakText = useCallback(
    (text: string, lang: AssistantLanguage) => {
      if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setSpeaking(false);
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickVoiceForLanguage(lang);
      const fallbackLocale = LANG_OPTIONS.find((l) => l.code === lang)?.bcp47[0] ?? 'en-US';
      utterance.lang = voice?.lang || fallbackLocale;
      if (voice) {
        utterance.voice = voice;
        setVoiceNote(null);
      } else if (lang === 'ar' || lang === 'tn') {
        setVoiceNote('No Arabic system voice detected in this browser; displaying live script.');
      }
      utterance.rate = speechRate;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [muted, speechRate],
  );

  const requestBriefing = useCallback(
    async (opts?: { customQuestion?: string; overrideLang?: AssistantLanguage; autoOpen?: boolean }) => {
      const targetLang = opts?.overrideLang ?? settings.language;
      if (opts?.autoOpen) {
        setExpanded(true);
      }
      if (!business) {
        const welcome = ONBOARDING_BY_LANG[targetLang];
        setBriefing(welcome);
        speakText(welcome.spoken_script, targetLang);
        return;
      }
      setThinking(true);
      setError(null);
      try {
        const res = await api.explainWithAssistant(business.id, {
          page: activePage,
          language: targetLang,
          scenarioId:
            activePage === 'decision-lab' || activePage === 'interventions' ? scenarioId : null,
          question: opts?.customQuestion,
        });
        setBriefing(res);
        if (opts?.customQuestion) {
          setQuestion('');
        }
        speakText(res.spoken_script, targetLang);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach AI assistant.');
      } finally {
        setThinking(false);
      }
    },
    [activePage, business, scenarioId, settings.language, speakText],
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (triggerNonce !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerNonce;
      if (settings.enabled) {
        void Promise.resolve().then(() => requestBriefing({ autoOpen: true }));
      }
    }
  }, [triggerNonce, settings.enabled, requestBriefing]);

  useEffect(() => {
    if (!settings.enabled || !settings.autoSpeak || !business) return;
    if ((activePage === 'decision-lab' || activePage === 'interventions') && scenarioId) {
      const key = `${activePage}:${scenarioId}`;
      if (key !== lastAutoKeyRef.current) {
        lastAutoKeyRef.current = key;
        void Promise.resolve().then(() => requestBriefing({ autoOpen: true }));
      }
    }
  }, [activePage, business, scenarioId, settings.autoSpeak, settings.enabled, requestBriefing]);

  if (!settings.enabled) {
    return null;
  }

  const activeMood: AssistantMood = briefing?.mood ?? 'analytical';
  const moodStyle = MOOD_LABEL[activeMood];
  const copy = UI_COPY[settings.language];
  const isRtl = settings.language === 'ar' || settings.language === 'tn';

  function handleLanguageSwitch(nextLang: AssistantLanguage) {
    stopSpeech();
    onUpdateSettings({ ...settings, language: nextLang });
    if (briefing) {
      void requestBriefing({ overrideLang: nextLang });
    }
  }

  function handleAskSubmit(e: FormEvent) {
    e.preventDefault();
    if (!question.trim() || thinking) return;
    void requestBriefing({ customQuestion: question.trim() });
  }

  function handleVoiceInput() {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Rec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Rec) {
      setVoiceNote('Voice microphone input is supported in Chrome or Edge.');
      return;
    }
    if (listening) return;

    const rec = new Rec();
    rec.lang = LANG_OPTIONS.find((l) => l.code === settings.language)?.bcp47[0] ?? 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    setVoiceNote(null);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      if (transcript.trim()) {
        setQuestion(transcript.trim());
        void requestBriefing({ customQuestion: transcript.trim() });
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  if (!expanded) {
    return (
      <div className="no-print fixed bottom-5 right-5 z-40">
        <button
          type="button"
          onClick={() => {
            setExpanded(true);
            if (!briefing) {
              void requestBriefing();
            }
          }}
          className="group flex items-center gap-3 rounded-full bg-[#14243A] text-white pl-2 pr-4 py-1.5 shadow-xl border border-white/15 hover:border-[#148A83] transition-all cursor-pointer"
        >
          <div className="h-14 w-14 rounded-full overflow-hidden bg-[#0B1628] border border-white/10 shrink-0">
            <AvatarCanvas3D mood={activeMood} speaking={speaking} thinking={thinking} compact />
          </div>
          <div className="text-left">
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <Sparkles className="h-3.5 w-3.5 text-[#148A83]" />
              <span>{copy.orbHint}</span>
            </div>
            <p className="text-[11px] text-slate-300">
              {speaking ? 'Speaking...' : thinking ? copy.thinking : copy.explainBtn}
            </p>
          </div>
        </button>
      </div>
    );
  }

  return (
    <div className="no-print fixed bottom-5 right-5 z-40 w-[23.5rem] max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0E1A2B] text-white shadow-2xl border border-white/15 overflow-hidden flex flex-col">
      {/* 3D Hologram Stage Header */}
      <div className="relative bg-gradient-to-b from-[#14243A] to-[#0B1524] border-b border-white/10">
        <div className="flex items-center justify-between px-4 pt-3 pb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold tracking-wide text-white truncate">
              AHEAD 3D Advisor
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-medium text-slate-200 truncate">
              {PAGE_LABELS[activePage]}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 ${moodStyle.badgeClass}`}
            >
              {moodStyle.text}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const nextMuted = !muted;
                setMuted(nextMuted);
                if (nextMuted) stopSpeech();
              }}
              title={muted ? 'Unmute voice' : 'Mute voice'}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                setExpanded(false);
              }}
              title="Minimize assistant"
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Interactive Three.js 3D Avatar Stage */}
        <div className="relative h-44 w-full">
          <AvatarCanvas3D mood={activeMood} speaking={speaking} thinking={thinking} />
          {speaking && (
            <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 flex items-end gap-1 h-4">
              <span className="w-1 bg-[#148A83] rounded-full animate-pulse h-2" />
              <span className="w-1 bg-sky-400 rounded-full animate-pulse h-4" />
              <span className="w-1 bg-[#148A83] rounded-full animate-pulse h-3" />
              <span className="w-1 bg-sky-400 rounded-full animate-pulse h-4" />
              <span className="w-1 bg-[#148A83] rounded-full animate-pulse h-2" />
            </div>
          )}
        </div>

        {/* Multilingual Switcher */}
        <div className="px-4 pb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-white/5 p-1 rounded-lg border border-white/10">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => handleLanguageSwitch(opt.code)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                  settings.language === opt.code
                    ? 'bg-[#148A83] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
                title={opt.label}
              >
                {opt.short}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={thinking}
            onClick={() => void requestBriefing()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2463A6] hover:bg-[#1d548f] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {thinking ? copy.thinking : copy.explainBtn}
          </button>
        </div>
      </div>

      {/* Natural Language Subtitles & Voice Controls */}
      <div className="p-4 space-y-3 bg-white text-[#14243A] max-h-80 overflow-y-auto">
        {error && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {voiceNote && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] text-amber-800">
            {voiceNote}
          </div>
        )}

        {briefing ? (
          <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold text-[#14243A]">{briefing.headline}</p>
              <div className="flex items-center gap-1 shrink-0" dir="ltr">
                {speaking ? (
                  <button
                    type="button"
                    onClick={stopSpeech}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => speakText(briefing.spoken_script, settings.language)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#EEF4F8] text-[#2463A6] text-[11px] font-semibold cursor-pointer"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    Listen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setSpeechRate((r) => (r === 1.0 ? 1.15 : r === 1.15 ? 0.9 : 1.0))
                  }
                  className="px-1.5 py-1 rounded border border-slate-200 text-[10px] font-semibold text-[#5C6B7A] cursor-pointer"
                  title="Voice speed"
                >
                  {speechRate}x
                </button>
              </div>
            </div>

            <p className="text-xs text-[#14243A] bg-[#F7F9FB] border border-slate-200 rounded-lg p-3 leading-relaxed">
              {briefing.spoken_script}
            </p>

            {briefing.key_highlights.length > 0 && (
              <ul className="list-disc ps-4 space-y-1 text-[11px] text-[#5C6B7A]">
                {briefing.key_highlights.map((hl, idx) => (
                  <li key={idx}>{hl}</li>
                ))}
              </ul>
            )}

            {briefing.suggested_followups.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {briefing.suggested_followups.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={thinking}
                    onClick={() => void requestBriefing({ customQuestion: q })}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-[#EEF4F8] text-[#2463A6] hover:bg-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p dir={isRtl ? 'rtl' : 'ltr'} className="text-xs text-[#5C6B7A] leading-relaxed">
            {copy.readyPrompt}
          </p>
        )}

        <form onSubmit={handleAskSubmit} className="flex items-center gap-1.5 pt-1">
          <input
            type="text"
            dir={isRtl ? 'rtl' : 'ltr'}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={copy.placeholder}
            className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#2463A6]"
          />
          <button
            type="button"
            onClick={handleVoiceInput}
            title="Speak question"
            className={`p-2 rounded-lg border text-xs cursor-pointer ${
              listening
                ? 'bg-rose-50 border-rose-300 text-rose-600'
                : 'border-slate-200 text-[#5C6B7A] hover:text-[#14243A]'
            }`}
          >
            {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </button>
          <button
            type="submit"
            disabled={!question.trim() || thinking}
            className="p-2 rounded-lg bg-[#148A83] text-white hover:bg-[#0f706a] disabled:opacity-50 cursor-pointer"
            title="Send question"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
