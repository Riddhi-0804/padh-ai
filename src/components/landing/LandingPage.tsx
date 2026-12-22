import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  HelpCircle,
  Video,
  PenTool,
  Layers,
  CalendarDays,
  ArrowUpRight,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { AppRoute } from '../../types';
import './landing.css';

interface LandingPageProps {
  onStart: (route: AppRoute) => void;
}

const ArrowIcon: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    className={className}
    viewBox="0 0 24 12"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M1 6h20" />
    <path d="M16 1.5L21.5 6 16 10.5" />
  </svg>
);

const Tick: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    className={className}
    viewBox="0 0 20 20"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M3 11l5 5 9-12" />
  </svg>
);

const HERO_BRAIN_VIDEO_SRC =
  '/assets/aistudio/kling_20261222_VIDEO_3D_Brain_A_3201_0_1237123e.mp4';

interface FeatureConnection {
  route: AppRoute;
  d: string;
  cx: number;
  cy: number;
  side: 'left' | 'right';
  dx: number;
  dy: number;
  rotX: number;
  rotY: number;
  haloX: string;
  haloY: string;
}

const FEATURE_CONNECTIONS: FeatureConnection[] = [
  {
    route: 'notes',
    d: 'M240 100 C 370 100, 395 186, 506 204',
    cx: 506,
    cy: 204,
    side: 'left',
    dx: -12,
    dy: -8,
    rotX: 3.4,
    rotY: -4.8,
    haloX: '-14%',
    haloY: '-12%',
  },
  {
    route: 'ask',
    d: 'M215 308 C 330 308, 390 310, 476 310',
    cx: 476,
    cy: 310,
    side: 'left',
    dx: -16,
    dy: 0,
    rotX: 0,
    rotY: -6.2,
    haloX: '-18%',
    haloY: '0%',
  },
  {
    route: 'lectures',
    d: 'M250 518 C 375 518, 405 442, 512 422',
    cx: 512,
    cy: 422,
    side: 'left',
    dx: -12,
    dy: 8,
    rotX: -3.4,
    rotY: -4.8,
    haloX: '-14%',
    haloY: '12%',
  },
  {
    route: 'practice',
    d: 'M1240 100 C 1110 100, 1085 186, 974 204',
    cx: 974,
    cy: 204,
    side: 'right',
    dx: 12,
    dy: -8,
    rotX: 3.4,
    rotY: 4.8,
    haloX: '14%',
    haloY: '-12%',
  },
  {
    route: 'flashcards',
    d: 'M1265 308 C 1150 308, 1090 310, 1004 310',
    cx: 1004,
    cy: 310,
    side: 'right',
    dx: 16,
    dy: 0,
    rotX: 0,
    rotY: 6.2,
    haloX: '18%',
    haloY: '0%',
  },
  {
    route: 'planner',
    d: 'M1230 518 C 1105 518, 1075 442, 968 422',
    cx: 968,
    cy: 422,
    side: 'right',
    dx: 12,
    dy: 8,
    rotX: -3.4,
    rotY: 4.8,
    haloX: '14%',
    haloY: '12%',
  },
];

const CONNECTION_MAP = new Map<AppRoute, FeatureConnection>(
  FEATURE_CONNECTIONS.map((conn) => [conn.route, conn])
);

/* Delicate minimal line-art motif representing each tool's concept (no fake UI/screenshots) */
const ToolMotif: React.FC<{ route: AppRoute }> = ({ route }) => {
  switch (route) {
    case 'notes':
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <rect x="28" y="18" width="84" height="84" rx="8" />
          <path d="M46 42h48M46 58h36M46 74h44" />
          <rect x="68" y="10" width="84" height="84" rx="8" className="ln-motif-accent" />
          <path d="M86 34h48M86 50h30M86 66h40" className="ln-motif-accent" />
          <circle cx="152" cy="94" r="3.5" className="ln-motif-node" />
        </svg>
      );
    case 'ask':
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <circle cx="54" cy="60" r="24" />
          <path d="M78 60 C 102 60, 106 38, 134 38" className="ln-motif-accent" />
          <path d="M78 60 C 102 60, 106 82, 134 82" />
          <circle cx="138" cy="38" r="5" className="ln-motif-node" />
          <circle cx="138" cy="82" r="4" />
          <circle cx="54" cy="60" r="4" className="ln-motif-node" />
        </svg>
      );
    case 'lectures':
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <line x1="22" y1="84" x2="158" y2="84" strokeDasharray="3 5" />
          <path d="M26 84 C 46 38, 66 38, 86 84" />
          <path d="M94 84 C 114 38, 134 38, 154 84" />
          <line x1="90" y1="22" x2="90" y2="96" className="ln-motif-accent" />
          <circle cx="90" cy="22" r="4.5" className="ln-motif-node" />
          <path d="M80 38h20" className="ln-motif-accent" />
        </svg>
      );
    case 'practice':
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <path d="M30 88h120" />
          <path d="M36 74 L 66 56 L 94 64 L 126 36 L 148 28" className="ln-motif-accent" />
          <circle cx="66" cy="56" r="3.5" />
          <circle cx="94" cy="64" r="3.5" />
          <circle cx="126" cy="36" r="3.5" />
          <circle cx="148" cy="28" r="4.5" className="ln-motif-node" />
        </svg>
      );
    case 'flashcards':
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <rect x="36" y="34" width="90" height="58" rx="9" />
          <rect x="52" y="22" width="90" height="58" rx="9" className="ln-motif-accent" />
          <path d="M72 48h50M72 62h30" className="ln-motif-accent" />
          <circle cx="142" cy="22" r="3.5" className="ln-motif-node" />
        </svg>
      );
    case 'planner':
    default:
      return (
        <svg viewBox="0 0 180 120" className="ln-motif-svg" aria-hidden="true">
          <path d="M24 62 Q 90 14, 156 62" className="ln-motif-accent" />
          <line x1="24" y1="86" x2="156" y2="86" />
          <circle cx="42" cy="50" r="3.5" />
          <circle cx="90" cy="38" r="5" className="ln-motif-node" />
          <circle cx="138" cy="50" r="3.5" />
          <path d="M90 38v48" strokeDasharray="3 4" />
        </svg>
      );
  }
};

export const LandingPage: React.FC<LandingPageProps> = ({ onStart }) => {
  const { t, language, setLanguage } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const brainMotionRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const activeFeatureRef = useRef<AppRoute | null>(null);
  const wakeBrainRef = useRef<(() => void) | null>(null);

  const [showHint, setShowHint] = useState(false);
  const [activeFeature, setActiveFeature] = useState<AppRoute | null>(null);
  const [selectedTool, setSelectedTool] = useState<AppRoute>('notes');
  const [activePromise, setActivePromise] = useState<number>(0);

  const activeConnection = activeFeature
    ? CONNECTION_MAP.get(activeFeature) ?? null
    : null;

  useEffect(() => {
    activeFeatureRef.current = activeFeature;
    wakeBrainRef.current?.();
  }, [activeFeature]);

  /* Progressive, zero-latency scroll reveals respecting prefers-reduced-motion */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced && videoRef.current) {
      videoRef.current.pause();
    }

    if (reduced || typeof IntersectionObserver === 'undefined') {
      items.forEach((el) => el.classList.add('is-revealed'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -4% 0px' }
    );

    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  /* Event-driven 3D cursor tilt + shift, feature pull, and gentle scroll depth for the central brain */
  useEffect(() => {
    const motionEl = brainMotionRef.current;
    const heroEl = heroRef.current;
    if (!motionEl || !heroEl) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotion.matches) {
      motionEl.style.transform = '';
      return;
    }

    const supportsFinePointer = window.matchMedia('(pointer: fine)').matches;

    let currentX = 0;
    let currentY = 0;
    let currentRotX = 0;
    let currentRotY = 0;

    let targetScrollY = 0;
    let targetCursorX = 0;
    let targetCursorY = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let rafId: number | null = null;

    const MAX_SCROLL_SHIFT = 34;
    const MAX_CURSOR_X = 14;
    const MAX_CURSOR_Y = 10;
    const MAX_ROT_X = 5;
    const MAX_ROT_Y = 6;
    const EASE = 0.14;
    const EPSILON = 0.04;

    const computeScrollTarget = () => {
      const rect = heroEl.getBoundingClientRect();
      const range = Math.max(rect.height, 1);
      const progress = Math.min(Math.max(-rect.top / range, 0), 1);
      targetScrollY = progress * MAX_SCROLL_SHIFT;
    };

    const applyTransform = () => {
      motionEl.style.transform =
        `perspective(1100px) translate3d(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px, 0) ` +
        `rotateX(${currentRotX.toFixed(2)}deg) rotateY(${currentRotY.toFixed(2)}deg)`;
    };

    const tick = () => {
      const focused = activeFeatureRef.current
        ? CONNECTION_MAP.get(activeFeatureRef.current)
        : null;

      const tx = focused ? focused.dx + targetCursorX * 0.25 : targetCursorX;
      const ty =
        targetScrollY + (focused ? focused.dy + targetCursorY * 0.25 : targetCursorY);
      const tRotX = focused ? focused.rotX + targetRotX * 0.2 : targetRotX;
      const tRotY = focused ? focused.rotY + targetRotY * 0.2 : targetRotY;

      const dx = tx - currentX;
      const dy = ty - currentY;
      const drx = tRotX - currentRotX;
      const dry = tRotY - currentRotY;

      if (
        Math.abs(dx) < EPSILON &&
        Math.abs(dy) < EPSILON &&
        Math.abs(drx) < EPSILON &&
        Math.abs(dry) < EPSILON
      ) {
        currentX = tx;
        currentY = ty;
        currentRotX = tRotX;
        currentRotY = tRotY;
        applyTransform();
        rafId = null;
        return;
      }

      currentX += dx * EASE;
      currentY += dy * EASE;
      currentRotX += drx * EASE;
      currentRotY += dry * EASE;
      applyTransform();
      rafId = window.requestAnimationFrame(tick);
    };

    const scheduleFrame = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    wakeBrainRef.current = scheduleFrame;

    const onScroll = () => {
      computeScrollTarget();
      scheduleFrame();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!supportsFinePointer || e.pointerType === 'touch') return;
      const rect = heroEl.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) return;

      const nx = Math.min(Math.max(((e.clientX - rect.left) / rect.width) * 2 - 1, -1), 1);
      const ny = Math.min(Math.max(((e.clientY - rect.top) / rect.height) * 2 - 1, -1), 1);

      targetCursorX = nx * MAX_CURSOR_X;
      targetCursorY = ny * MAX_CURSOR_Y;
      targetRotY = nx * MAX_ROT_Y;
      targetRotX = -ny * MAX_ROT_X;
      scheduleFrame();
    };

    const onPointerLeave = () => {
      if (!supportsFinePointer) return;
      targetCursorX = 0;
      targetCursorY = 0;
      targetRotX = 0;
      targetRotY = 0;
      scheduleFrame();
    };

    const onResize = () => {
      computeScrollTarget();
      scheduleFrame();
    };

    computeScrollTarget();
    currentY = targetScrollY;
    applyTransform();

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    if (supportsFinePointer) {
      heroEl.addEventListener('pointermove', onPointerMove, { passive: true });
      heroEl.addEventListener('pointerleave', onPointerLeave, { passive: true });
    }

    return () => {
      wakeBrainRef.current = null;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (supportsFinePointer) {
        heroEl.removeEventListener('pointermove', onPointerMove);
        heroEl.removeEventListener('pointerleave', onPointerLeave);
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  /* All 6 real study tools — used across both the hero constellation and the interactive explorer */
  const studyTools: {
    route: AppRoute;
    title: string;
    meta: string;
    headline: string;
    description: string;
    flow: string[];
    icon: React.ReactNode;
    slot: string;
  }[] = [
    {
      route: 'notes',
      title: t.nav.notes,
      meta: language === 'hi' ? 'आपके PDF और पन्ने' : 'Your PDFs & pages',
      headline: t.landing.step1Title,
      description: t.emptyStates.notes.description,
      flow:
        language === 'hi'
          ? ['हस्तलिखित फ़ोटो', 'NCERT PDF', 'अध्याय इंडेक्स']
          : ['Handwritten photo', 'NCERT PDF', 'Chapter index'],
      icon: <BookMarked className="w-5 h-5" />,
      slot: 'ln-glass-card--1',
    },
    {
      route: 'ask',
      title: t.nav.ask,
      meta: language === 'hi' ? 'नोट्स से जुड़े उत्तर' : 'Grounded answers',
      headline: t.landing.step3Title,
      description: t.emptyStates.ask.description,
      flow:
        language === 'hi'
          ? ['सवाल लिखें', 'स्रोत से जुड़ा उत्तर', 'अपनी भाषा में']
          : ['Ask a doubt', 'Cited from notes', 'In your language'],
      icon: <HelpCircle className="w-5 h-5" />,
      slot: 'ln-glass-card--2',
    },
    {
      route: 'lectures',
      title: t.nav.lectures,
      meta: language === 'hi' ? 'रोकें और पूछें' : 'Pause & ask',
      headline: t.landing.step2Title,
      description: t.emptyStates.lectures.description,
      flow:
        language === 'hi'
          ? ['वीडियो रोकें', 'सही सेकंड पर पूछें', 'बिना स्पॉइलर']
          : ['Pause video', 'Ask at exact second', 'Zero spoilers'],
      icon: <Video className="w-5 h-5" />,
      slot: 'ln-glass-card--3',
    },
    {
      route: 'practice',
      title: t.nav.practice,
      meta: language === 'hi' ? 'बोर्ड-स्तर अभ्यास' : 'Board-level tests',
      headline: t.landing.promisePracticeTitle,
      description: t.emptyStates.practice.description,
      flow:
        language === 'hi'
          ? ['3 व 5 अंक के प्रश्न', 'बोर्ड मार्किंग स्कीम', 'अध्याय-वार सेट']
          : ['3 & 5 mark sets', 'Board marking scheme', 'Chapter-specific'],
      icon: <PenTool className="w-5 h-5" />,
      slot: 'ln-glass-card--4',
    },
    {
      route: 'flashcards',
      title: t.nav.flashcards,
      meta: language === 'hi' ? 'त्वरित रिविज़न' : 'Active recall',
      headline:
        language === 'hi'
          ? '5 मिनट में मुख्य बातें दोहराएं'
          : 'Recall that actually stays',
      description: t.emptyStates.flashcards.description,
      flow:
        language === 'hi'
          ? ['मुख्य सूत्र', 'परिभाषाएं', 'त्वरित अभ्यास']
          : ['Core formulas', 'Key definitions', 'Quick recall'],
      icon: <Layers className="w-5 h-5" />,
      slot: 'ln-glass-card--5',
    },
    {
      route: 'planner',
      title: t.nav.planner,
      meta: language === 'hi' ? 'परीक्षा लक्ष्य योजना' : 'Exam schedules',
      headline:
        language === 'hi'
          ? 'परीक्षा के हिसाब से शांत योजना'
          : 'Calm exam-day pacing',
      description: t.emptyStates.planner.description,
      flow:
        language === 'hi'
          ? ['परीक्षा तिथियां', 'साप्ताहिक लक्ष्य', 'बचे अध्याय']
          : ['Board dates', 'Weekly targets', 'Pending chapters'],
      icon: <CalendarDays className="w-5 h-5" />,
      slot: 'ln-glass-card--6',
    },
  ];

  const activeTool =
    studyTools.find((item) => item.route === selectedTool) ?? studyTools[0];

  const feelings = [
    t.landing.feeling1,
    t.landing.feeling2,
    t.landing.feeling3,
    t.landing.feeling4,
  ];

  const vernacularSamples = [
    { label: t.landing.slipEnglishLabel, text: t.landing.slipEnglishText, lang: 'en' as const },
    { label: t.landing.slipHindiLabel, text: t.landing.slipHindiText, lang: 'hi' as const },
  ];

  const promises = [
    { title: t.landing.promiseMadeTitle, text: t.landing.promiseMadeText },
    { title: t.landing.promiseYoursTitle, text: t.landing.promiseYoursText },
    { title: t.landing.promiseSlowTitle, text: t.landing.promiseSlowText },
    { title: t.landing.promiseTalkTitle, text: t.landing.promiseTalkText },
    { title: t.landing.promisePracticeTitle, text: t.landing.promisePracticeText },
    { title: t.landing.promiseTeacherTitle, text: t.landing.promiseTeacherText },
  ];

  return (
    <div
      id="top"
      ref={rootRef}
      className={`ln-root ${language === 'hi' ? 'ln-hi' : ''}`}
    >
      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 1 — HERO: THE INTELLIGENCE BEHIND PADHAI
          ════════════════════════════════════════════════════════════════ */}
      <div className="ln-hero-shell">
        <section ref={heroRef} className="ln-hero is-revealed" data-reveal>
          <div className="ln-hero-header">
            <h1 className="ln-serif ln-hero-title">
              {language === 'hi' ? (
                <>
                  {t.landing.heroTitleA}
                  <span className="ln-hl">{t.landing.heroTitleMark}</span>
                  {t.landing.heroTitleB}
                </>
              ) : (
                <>
                  A <span className="ln-hl">Smarter</span> Way to Learn.
                </>
              )}
            </h1>
            <p className="ln-hero-sub">
              {language === 'hi'
                ? t.landing.heroSubline
                : 'Your AI-powered companion for smarter studying.'}
            </p>

            <div className="ln-hero-actions">
              <button
                type="button"
                className="ln-btn"
                onClick={() => onStart('dashboard')}
              >
                {t.landing.heroPrimary}
                <ArrowIcon className="ln-btn__arrow" />
              </button>
            </div>
          </div>

          <div
            className={`ln-brain-stage ${activeFeature ? 'has-active' : ''}`}
            data-active={activeFeature ?? undefined}
            style={
              activeConnection
                ? ({
                    '--ln-halo-x': activeConnection.haloX,
                    '--ln-halo-y': activeConnection.haloY,
                  } as React.CSSProperties)
                : undefined
            }
          >
            <div className="ln-brain-halo" aria-hidden="true" />
            <div className="ln-brain-illumination" aria-hidden="true" />
            <div className="ln-brain-pulse-ring" aria-hidden="true" />

            <svg
              className="ln-connectors"
              viewBox="0 0 1480 620"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <defs>
                <linearGradient
                  id="ln-gold-grad-left"
                  gradientUnits="userSpaceOnUse"
                  x1="215"
                  y1="0"
                  x2="515"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#C98A32" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#F1C365" stopOpacity="1" />
                  <stop offset="100%" stopColor="#E4A23C" stopOpacity="0.95" />
                </linearGradient>

                <linearGradient
                  id="ln-gold-grad-right"
                  gradientUnits="userSpaceOnUse"
                  x1="1265"
                  y1="0"
                  x2="965"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#C98A32" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#F1C365" stopOpacity="1" />
                  <stop offset="100%" stopColor="#E4A23C" stopOpacity="0.95" />
                </linearGradient>

                <filter id="ln-gold-glow" x="-20%" y="-40%" width="140%" height="180%">
                  <feGaussianBlur stdDeviation="4.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {FEATURE_CONNECTIONS.map((conn) => {
                const isSelected = activeFeature === conn.route;
                const gradId =
                  conn.side === 'left'
                    ? 'url(#ln-gold-grad-left)'
                    : 'url(#ln-gold-grad-right)';

                return (
                  <g
                    key={conn.route}
                    className={`ln-connector-group ${isSelected ? 'is-active' : ''}`}
                  >
                    <path className="ln-connector-path" d={conn.d} />
                    <path
                      className="ln-connector-glow"
                      d={conn.d}
                      stroke={gradId}
                      filter="url(#ln-gold-glow)"
                    />
                    <path
                      className="ln-connector-active"
                      d={conn.d}
                      stroke={gradId}
                    />
                    <path
                      className="ln-connector-pulse"
                      d={conn.d}
                      pathLength={100}
                    />
                    <circle
                      className="ln-connector-ring"
                      cx={conn.cx}
                      cy={conn.cy}
                      r="9"
                    />
                    <circle
                      className="ln-connector-dot"
                      cx={conn.cx}
                      cy={conn.cy}
                      r={isSelected ? '4.2' : '3.2'}
                    />
                  </g>
                );
              })}
            </svg>

            <div className="ln-brain-frame" aria-hidden="true">
              <div ref={brainMotionRef} className="ln-hero-video-motion">
                <div className="ln-brain-mask">
                  <video
                    ref={videoRef}
                    className="ln-hero-video"
                    src={HERO_BRAIN_VIDEO_SRC}
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="auto"
                  />
                </div>
              </div>
            </div>

            <div className="ln-feature-grid">
              {studyTools.map((feature) => {
                const isActive = activeFeature === feature.route;
                return (
                  <button
                    key={feature.route}
                    type="button"
                    onClick={() => onStart(feature.route)}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') {
                        setActiveFeature(feature.route);
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== 'touch') {
                        setActiveFeature((curr) =>
                          curr === feature.route ? null : curr
                        );
                      }
                    }}
                    onFocus={() => setActiveFeature(feature.route)}
                    onBlur={() =>
                      setActiveFeature((curr) =>
                        curr === feature.route ? null : curr
                      )
                    }
                    className={`ln-glass-card ${feature.slot} ${isActive ? 'is-active' : ''}`}
                    aria-pressed={isActive}
                  >
                    <span className="ln-glass-icon" aria-hidden="true">
                      {feature.icon}
                    </span>
                    <span className="ln-glass-text">
                      <span className="ln-glass-title">{feature.title}</span>
                      <span className="ln-glass-meta">{feature.meta}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Delicate vertical neural thread leading directly out of the hero brain */}
        <div className="ln-thread ln-thread--hero" aria-hidden="true">
          <span className="ln-thread__line" />
          <span className="ln-thread__node" />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 2 — LANGUAGE: MAKE THE EXPERIENCE PERSONAL
          ════════════════════════════════════════════════════════════════ */}
      <section id="language" className="ln-band ln-band--cream" data-reveal>
        <div className="ln-container">
          <div className="ln-lang-editorial">
            <div className="ln-lang-lead">
              <span className="ln-kicker">
                {language === 'hi' ? 'अपनी पसंद' : 'Personalize'}
              </span>
              <h2 className="ln-h2 ln-serif">{t.landing.languageHeading}</h2>
              <p className="ln-lead-text">{t.landing.languageLine}</p>
            </div>

            {/* Expressive typographic language selector wired to real LanguageContext */}
            <div
              className="ln-lang-choices"
              role="group"
              aria-label={t.app.language}
            >
              <button
                type="button"
                onClick={() => setLanguage('en')}
                aria-pressed={language === 'en'}
                className={`ln-lang-word ${language === 'en' ? 'is-selected' : ''}`}
              >
                <span className="ln-lang-word__main">English</span>
                <span className="ln-lang-word__sub">Think clearly</span>
                <span className="ln-lang-word__rule" aria-hidden="true" />
              </button>

              <span className="ln-lang-divider" aria-hidden="true" />

              <button
                type="button"
                onClick={() => setLanguage('hi')}
                aria-pressed={language === 'hi'}
                className={`ln-lang-word ${language === 'hi' ? 'is-selected' : ''}`}
                lang="hi"
              >
                <span className="ln-lang-word__main">हिंदी</span>
                <span className="ln-lang-word__sub">अपनी भाषा में समझें</span>
                <span className="ln-lang-word__rule" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Balanced two-language strip matching English & हिंदी only */}
          <div className="ln-vernacular-strip">
            <div className="ln-vernacular-row">
              {vernacularSamples.map((sample) => (
                <div
                  key={sample.label}
                  className={`ln-vernacular-item ${language === sample.lang ? 'is-active' : ''}`}
                >
                  <span className="ln-vernacular-label">{sample.label}</span>
                  <span className="ln-vernacular-text" lang={sample.lang}>
                    {sample.text}
                  </span>
                </div>
              ))}
            </div>
            <p className="ln-vernacular-anchor">
              <span className="ln-vernacular-term">{t.landing.examWord}</span>
              <span aria-hidden="true"> — </span>
              <span>{t.landing.examWordLabel}</span>
            </p>
          </div>
        </div>
      </section>

      <div className="ln-thread-wrap ln-band--cream-to-sand" aria-hidden="true">
        <div className="ln-thread">
          <span className="ln-thread__line" />
          <span className="ln-thread__node" />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 3 — SPOIL THE STORY: EDITORIAL STORYTELLING
          ════════════════════════════════════════════════════════════════ */}
      <section id="story" className="ln-band ln-band--sand" data-reveal>
        <div className="ln-container">
          {/* Asymmetric magazine spread: dominant headline + interactive hint reveal */}
          <div className="ln-story-spread">
            <div className="ln-story-copy">
              <span className="ln-kicker">
                {language === 'hi' ? 'समझने का तरीका' : 'Understand'}
              </span>
              <h2 className="ln-serif ln-story-title">
                {language === 'hi' ? (
                  <>
                    कहानी का मज़ा <span className="ln-italic-accent">खराब</span>{' '}
                    नहीं करेंगे।
                  </>
                ) : (
                  <>
                    We will not <span className="ln-italic-accent">spoil</span>{' '}
                    the story.
                  </>
                )}
              </h2>
              <p className="ln-story-note">{t.landing.pauseNote}</p>

              <div className="ln-story-action">
                <button
                  type="button"
                  className="ln-outline-btn"
                  aria-expanded={showHint}
                  aria-controls="pause-hint"
                  onClick={() => setShowHint((open) => !open)}
                >
                  {t.landing.pauseButton}
                </button>
                <span className="ln-story-margin">{t.landing.pauseMarginNote}</span>
              </div>

              {showHint && (
                <p id="pause-hint" className="ln-hint">
                  {t.landing.pauseReveal}
                </p>
              )}
            </div>

            {/* Minimal hairline pause frame — purely illustrative editorial diagram */}
            <div className="ln-pause-plate">
              <div className="ln-pause-plate__inner">
                <span className="ln-pause-plate__label">
                  {t.landing.pauseBadge}
                </span>
                <svg
                  viewBox="0 0 260 130"
                  className="ln-pause-plate__svg"
                  aria-hidden="true"
                  focusable="false"
                >
                  <line x1="18" y1="100" x2="242" y2="100" strokeDasharray="4 6" />
                  <path d="M28 100c28-46 60-46 88 0" />
                  <path d="M126 100c28-46 60-46 88 0" />
                  <line x1="78" y1="24" x2="78" y2="74" className="ln-pause-accent" />
                  <path d="M78 36l28 13-28 13" className="ln-pause-accent" />
                  <circle cx="78" cy="24" r="4" className="ln-pause-node" />
                </svg>
                <div className="ln-pause-plate__time">
                  <span aria-hidden="true">12:40</span>
                  <span aria-hidden="true">48:10</span>
                </div>
              </div>
            </div>
          </div>

          {/* Staggered unboxed pull-lines replacing repetitive feeling cards */}
          <div className="ln-story-moments">
            <p className="ln-moments-heading">{t.landing.feelingHeading}</p>
            <div className="ln-moments-stream">
              {feelings.map((quote, idx) => (
                <p
                  key={idx}
                  className={`ln-moment-line ${idx % 2 === 1 ? 'is-offset' : ''}`}
                >
                  {quote}
                </p>
              ))}
            </div>

            <div className="ln-story-coda">
              <p className="ln-coda-main">
                <ArrowIcon className="ln-caption-arrow" />
                <span>{t.landing.feelingMarginNote}</span>
              </p>

              <figure className="ln-coda-quote">
                <blockquote>“{t.landing.studentNoteQuote}”</blockquote>
                <figcaption>
                  <span>{t.landing.studentNoteSign}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="ln-coda-disclaimer">
                    {t.landing.studentNoteDisclaimer}
                  </span>
                </figcaption>
              </figure>
            </div>
          </div>
        </div>
      </section>

      <div className="ln-thread-wrap ln-band--sand-to-ivory" aria-hidden="true">
        <div className="ln-thread">
          <span className="ln-thread__line" />
          <span className="ln-thread__node" />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 4 — OUR PROMISE: STRONG TYPOGRAPHIC STATEMENT
          ════════════════════════════════════════════════════════════════ */}
      <section id="promises" className="ln-band ln-band--ivory" data-reveal>
        <div className="ln-container">
          <div className="ln-promise-statement">
            <span className="ln-kicker">{t.landing.promisesHeading}</span>
            <h2 className="ln-serif ln-promise-headline">
              {language === 'hi' ? (
                <>
                  आपके अपने नोट्स से बना —{' '}
                  <span className="ln-italic-accent">शांत</span>, निजी, और बिना
                  जल्दबाज़ी के।
                </>
              ) : (
                <>
                  Built from{' '}
                  <span className="ln-italic-accent">your own</span> notes —
                  quiet, private, and never rushed.
                </>
              )}
            </h2>
          </div>

          {/* Unboxed hairline ledger: hover, click, or focus highlights a principle */}
          <div className="ln-promise-ledger">
            {promises.map((promise, idx) => {
              const isCurrent = activePromise === idx;
              return (
                <button
                  key={promise.title}
                  type="button"
                  onMouseEnter={() => setActivePromise(idx)}
                  onFocus={() => setActivePromise(idx)}
                  onClick={() => setActivePromise(idx)}
                  aria-pressed={isCurrent}
                  className={`ln-promise-row ${isCurrent ? 'is-current' : ''}`}
                >
                  <span className="ln-promise-row__title">
                    <span className="ln-promise-row__dot" aria-hidden="true" />
                    <span className="ln-serif">{promise.title}</span>
                  </span>
                  <span className="ln-promise-row__text">{promise.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <div className="ln-thread-wrap ln-band--ivory-to-parchment" aria-hidden="true">
        <div className="ln-thread">
          <span className="ln-thread__line" />
          <span className="ln-thread__node" />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 5 — STUDY TOOLS: INTERACTIVE FEATURE EXPLORER
          ════════════════════════════════════════════════════════════════ */}
      <section id="tools" className="ln-band ln-band--parchment" data-reveal>
        <div className="ln-container">
          <div className="ln-explorer">
            {/* Left column: intro + vertical interactive navigation */}
            <div className="ln-explorer-nav">
              <span className="ln-kicker">
                {language === 'hi' ? 'अध्ययन डेस्क' : 'Explore'}
              </span>
              <h2 className="ln-h2 ln-serif">{t.landing.howHeading}</h2>
              <p className="ln-lead-text">
                {language === 'hi'
                  ? 'हर उपकरण एक ही बुद्धिमान केंद्र से जुड़ा है — अपने नोट्स से लेकर परीक्षा की तैयारी तक।'
                  : 'Six calm tools linked around your own syllabus, ready when you get stuck.'}
              </p>

              <div
                className="ln-tool-list no-scrollbar"
                role="tablist"
                aria-label={language === 'hi' ? 'अध्ययन उपकरण' : 'Study tools'}
              >
                {studyTools.map((tool) => {
                  const isSelected = selectedTool === tool.route;
                  return (
                    <button
                      key={tool.route}
                      id={`tab-${tool.route}`}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      aria-controls={`panel-${tool.route}`}
                      onClick={() => setSelectedTool(tool.route)}
                      onMouseEnter={() => setSelectedTool(tool.route)}
                      className={`ln-tool-item ${isSelected ? 'is-selected' : ''}`}
                    >
                      <span className="ln-tool-item__icon" aria-hidden="true">
                        {tool.icon}
                      </span>
                      <span className="ln-tool-item__label">
                        <span className="ln-tool-item__title">{tool.title}</span>
                        <span className="ln-tool-item__meta">{tool.meta}</span>
                      </span>
                      <ArrowIcon className="ln-tool-item__arrow" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right column: live typographic & geometric showcase canvas */}
            <div
              id={`panel-${activeTool.route}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTool.route}`}
              key={activeTool.route}
              className="ln-explorer-stage"
            >
              <div className="ln-stage-motif" aria-hidden="true">
                <ToolMotif route={activeTool.route} />
              </div>

              <div className="ln-stage-body">
                <div className="ln-stage-head">
                  <span className="ln-stage-icon" aria-hidden="true">
                    {activeTool.icon}
                  </span>
                  <span className="ln-stage-eyebrow">{activeTool.title}</span>
                </div>

                <h3 className="ln-serif ln-stage-title">{activeTool.headline}</h3>
                <p className="ln-stage-desc">{activeTool.description}</p>

                <p className="ln-stage-flow">
                  {activeTool.flow.map((step, i) => (
                    <React.Fragment key={step}>
                      {i > 0 && (
                        <span className="ln-stage-sep" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <span>{step}</span>
                    </React.Fragment>
                  ))}
                </p>

                <button
                  type="button"
                  className="ln-btn ln-btn--theme ln-stage-cta"
                  onClick={() => onStart(activeTool.route)}
                >
                  <span>
                    {language === 'hi'
                      ? `${activeTool.title} खोलें`
                      : `Open ${activeTool.title}`}
                  </span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ════════════════════════════════════════════════════════════════
          CHAPTER 6 — FINAL CTA: COMPLETE THE STORY
          ════════════════════════════════════════════════════════════════ */}
      <section id="closing" className="ln-closing-shell" data-reveal>
        <div className="ln-container ln-closing">
          {/* Minimal converging neural arc echoing the hero centerpiece */}
          <svg
            className="ln-closing-arcs"
            viewBox="0 0 600 90"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M40 82 C 160 82, 230 34, 300 34" />
            <path d="M560 82 C 440 82, 370 34, 300 34" />
            <circle cx="300" cy="34" r="14" className="ln-closing-halo" />
            <circle cx="300" cy="34" r="4.5" className="ln-closing-node" />
          </svg>

          <h2 className="ln-serif ln-closing-title">{t.landing.closingTitle}</h2>

          <div className="ln-closing-actions">
            <button
              type="button"
              className="ln-btn ln-btn--theme"
              onClick={() => onStart('dashboard')}
            >
              {t.landing.closingButton}
              <ArrowIcon className="ln-btn__arrow" />
            </button>
          </div>

          <p className="ln-closing-note">
            <Tick className="ln-tick" />
            <span>{t.landing.footerNote}</span>
          </p>

          <footer className="ln-footer">
            <p className="ln-footer-sig">{t.landing.footerSignature}</p>
            <ul className="ln-footer__links">
              <li>
                <a href="#language">{t.app.language}</a>
              </li>
              <li>
                <a href="#story">{t.landing.footerFeeling}</a>
              </li>
              <li>
                <a href="#promises">{t.landing.footerPromises}</a>
              </li>
              <li>
                <a href="#tools">{t.landing.footerHow}</a>
              </li>
              <li>
                <a href="#top">{t.landing.footerTop}</a>
              </li>
            </ul>
          </footer>
        </div>
      </section>
    </div>
  );
};
