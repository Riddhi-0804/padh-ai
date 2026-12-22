import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  HelpCircle,
  Video,
  PenTool,
  Layers,
  CalendarDays,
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

const HERO_BRAIN_VIDEO_SRC = '/assets/aistudio/kling_20261222_VIDEO_3D_Brain_A_3201_0_1237123e.mp4';

export const LandingPage: React.FC<LandingPageProps> = ({ onStart }) => {
  const { t, language } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const brainMotionRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [showHint, setShowHint] = useState(false);

  /* Elements settle in smoothly as they scroll into view; gold highlight draws under key word. */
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
      { threshold: 0.12, rootMargin: '0px 0px -4% 0px' }
    );

    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  /* Event-driven 3D cursor tilt + shift and scroll parallax for the central brain.
     Runs requestAnimationFrame ONLY while actively moving/settling, then stops completely. */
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

    const MAX_SCROLL_SHIFT = 36; // px gentle downward/upward scroll glide
    const MAX_CURSOR_X = 16;     // px subtle horizontal cursor shift
    const MAX_CURSOR_Y = 11;     // px subtle vertical cursor shift
    const MAX_ROT_X = 5.5;       // deg subtle 3D tilt vertically
    const MAX_ROT_Y = 6.5;       // deg subtle 3D tilt horizontally
    const EASE = 0.14;           // smooth, calm settling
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
      const tx = targetCursorX;
      const ty = targetScrollY + targetCursorY;

      const dx = tx - currentX;
      const dy = ty - currentY;
      const drx = targetRotX - currentRotX;
      const dry = targetRotY - currentRotY;

      if (
        Math.abs(dx) < EPSILON &&
        Math.abs(dy) < EPSILON &&
        Math.abs(drx) < EPSILON &&
        Math.abs(dry) < EPSILON
      ) {
        currentX = tx;
        currentY = ty;
        currentRotX = targetRotX;
        currentRotY = targetRotY;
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

  const page = (n: string) => `${t.landing.pageWord} ${n}`;

  /* Floating cards represent ONLY existing PadhAI features and open their real routes */
  const floatingFeatures: {
    route: AppRoute;
    title: string;
    meta: string;
    icon: React.ReactNode;
    slot: string;
  }[] = [
    {
      route: 'notes',
      title: t.nav.notes,
      meta: language === 'hi' ? 'आपके PDF और पन्ने' : 'Your PDFs & pages',
      icon: <BookMarked className="w-5 h-5" />,
      slot: 'ln-glass-card--1',
    },
    {
      route: 'ask',
      title: t.nav.ask,
      meta: language === 'hi' ? 'नोट्स से जुड़े उत्तर' : 'Grounded answers',
      icon: <HelpCircle className="w-5 h-5" />,
      slot: 'ln-glass-card--2',
    },
    {
      route: 'lectures',
      title: t.nav.lectures,
      meta: language === 'hi' ? 'रोकें और पूछें' : 'Pause & ask',
      icon: <Video className="w-5 h-5" />,
      slot: 'ln-glass-card--3',
    },
    {
      route: 'practice',
      title: t.nav.practice,
      meta: language === 'hi' ? 'बोर्ड-स्तर अभ्यास' : 'Board-level tests',
      icon: <PenTool className="w-5 h-5" />,
      slot: 'ln-glass-card--4',
    },
    {
      route: 'flashcards',
      title: t.nav.flashcards,
      meta: language === 'hi' ? 'त्वरित रिविज़न' : 'Active recall',
      icon: <Layers className="w-5 h-5" />,
      slot: 'ln-glass-card--5',
    },
    {
      route: 'planner',
      title: t.nav.planner,
      meta: language === 'hi' ? 'परीक्षा लक्ष्य योजना' : 'Exam schedules',
      icon: <CalendarDays className="w-5 h-5" />,
      slot: 'ln-glass-card--6',
    },
  ];

  const feelings = [
    t.landing.feeling1,
    t.landing.feeling2,
    t.landing.feeling3,
    t.landing.feeling4,
  ];

  const steps = [
    { title: t.landing.step1Title, text: t.landing.step1Text },
    { title: t.landing.step2Title, text: t.landing.step2Text },
    { title: t.landing.step3Title, text: t.landing.step3Text },
  ];

  const slips = [
    { label: t.landing.slipHindiLabel, text: t.landing.slipHindiText, lang: 'hi' },
    { label: t.landing.slipTamilLabel, text: t.landing.slipTamilText, lang: 'ta' },
    { label: t.landing.slipBengaliLabel, text: t.landing.slipBengaliText, lang: 'bn' },
    { label: t.landing.slipEnglishLabel, text: t.landing.slipEnglishText, lang: 'en' },
  ];

  const promises = [
    { title: t.landing.promiseMadeTitle, text: t.landing.promiseMadeText, alt: false },
    { title: t.landing.promiseYoursTitle, text: t.landing.promiseYoursText, alt: true },
    { title: t.landing.promiseSlowTitle, text: t.landing.promiseSlowText, alt: false },
    { title: t.landing.promiseTalkTitle, text: t.landing.promiseTalkText, alt: true },
    { title: t.landing.promisePracticeTitle, text: t.landing.promisePracticeText, alt: false },
    { title: t.landing.promiseTeacherTitle, text: t.landing.promiseTeacherText, alt: true },
  ];

  return (
    <div
      id="top"
      ref={rootRef}
      className={`ln-root ${language === 'hi' ? 'ln-hi' : ''}`}
    >
      {/* Centered Interactive 3D Brain Hero */}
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

          <div className="ln-brain-stage">
            <div className="ln-brain-halo" aria-hidden="true" />

            {/* Subtle curved connectors linking floating PadhAI cards to the central brain */}
            <svg
              className="ln-connectors"
              viewBox="0 0 1480 620"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              {/* Left 3 connectors */}
              <path className="ln-connector-path" d="M240 100 C 370 100, 395 186, 506 204" />
              <circle className="ln-connector-dot" cx="506" cy="204" r="3.2" />

              <path className="ln-connector-path" d="M215 308 C 330 308, 390 310, 476 310" />
              <circle className="ln-connector-dot" cx="476" cy="310" r="3.2" />

              <path className="ln-connector-path" d="M250 518 C 375 518, 405 442, 512 422" />
              <circle className="ln-connector-dot" cx="512" cy="422" r="3.2" />

              {/* Right 3 connectors */}
              <path className="ln-connector-path" d="M1240 100 C 1110 100, 1085 186, 974 204" />
              <circle className="ln-connector-dot" cx="974" cy="204" r="3.2" />

              <path className="ln-connector-path" d="M1265 308 C 1150 308, 1090 310, 1004 310" />
              <circle className="ln-connector-dot" cx="1004" cy="310" r="3.2" />

              <path className="ln-connector-path" d="M1230 518 C 1105 518, 1075 442, 968 422" />
              <circle className="ln-connector-dot" cx="968" cy="422" r="3.2" />
            </svg>

            {/* Centered 3D animated brain video */}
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

            {/* Compact floating glassmorphism feature cards */}
            <div className="ln-feature-grid">
              {floatingFeatures.map((feature) => (
                <button
                  key={feature.route}
                  type="button"
                  onClick={() => onStart(feature.route)}
                  className={`ln-glass-card ${feature.slot}`}
                >
                  <span className="ln-glass-icon" aria-hidden="true">
                    {feature.icon}
                  </span>
                  <span className="ln-glass-text">
                    <span className="ln-glass-title">{feature.title}</span>
                    <span className="ln-glass-meta">{feature.meta}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Editorial sections retaining all existing PadhAI content */}
      <div className="ln-sections">
        {/* 01 — the feeling */}
        <section id="feeling" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('01')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.feelingHeading}</h2>
          </div>

          <div className="ln-quotes-grid">
            {feelings.map((quote, idx) => (
              <div key={idx} className="ln-quote-card">
                <span className="ln-quote-index" aria-hidden="true">
                  0{idx + 1}
                </span>
                <p className="ln-quote-text">{quote}</p>
              </div>
            ))}
          </div>

          <p className="ln-margin-caption">
            <ArrowIcon className="ln-caption-arrow" />
            <span>{t.landing.feelingMarginNote}</span>
          </p>
        </section>

        {/* 02 — how it sits next to you */}
        <section id="how" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('02')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.howHeading}</h2>
          </div>

          <div className="ln-steps">
            {steps.map((step, index) => (
              <div key={step.title} className="ln-step-card">
                <span className="ln-step-num" aria-hidden="true">
                  0{index + 1}
                </span>
                <h3 className="ln-h3 ln-serif">{step.title}</h3>
                <p className="ln-body">{step.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 03 — the pause moment */}
        <section id="pause" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('03')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.pauseHeading}</h2>
          </div>

          <div className="ln-pause-grid">
            <div className="ln-frame">
              <div className="ln-screen">
                <span className="ln-pause-label">{t.landing.pauseBadge}</span>
                <svg viewBox="0 0 200 110" aria-hidden="true" focusable="false">
                  <line x1="14" y1="86" x2="188" y2="86" strokeDasharray="4 6" />
                  <path d="M22 86c22-38 48-38 70 0" />
                  <path d="M96 86c22-38 48-38 70 0" />
                  <path d="M60 24v40" />
                  <path d="M60 34l22 10-22 10" />
                </svg>
              </div>
              <div className="ln-pause-meta">
                <span aria-hidden="true">12:40</span>
                <span aria-hidden="true">48:10</span>
              </div>
            </div>

            <div className="ln-pause-side">
              <div className="ln-pause-note">
                <p className="ln-pause-note-text">{t.landing.pauseNote}</p>
              </div>

              <p className="ln-pause-sub">{t.landing.pauseMarginNote}</p>

              <button
                type="button"
                className="ln-outline-btn"
                aria-expanded={showHint}
                aria-controls="pause-hint"
                onClick={() => setShowHint((open) => !open)}
              >
                {t.landing.pauseButton}
              </button>

              {showHint && (
                <p id="pause-hint" className="ln-hint">
                  {t.landing.pauseReveal}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 04 — one idea, four languages */}
        <section id="language" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('04')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.languageHeading}</h2>
            <p className="ln-section-lead">{t.landing.languageLine}</p>
          </div>

          <div className="ln-slips">
            {slips.map((slip) => (
              <div key={slip.label} className="ln-slip">
                <div>
                  <span className="ln-slip__label">{slip.label}</span>
                  <p className="ln-slip__line" lang={slip.lang}>
                    {slip.text}
                  </p>
                </div>
                <p className="ln-slip__word">
                  <span className="ln-exam-word">{t.landing.examWord}</span>{' '}
                  — {t.landing.examWordLabel}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 05 — small promises */}
        <section id="promises" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('05')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.promisesHeading}</h2>
          </div>

          <div className="ln-promises">
            {promises.map((promise) => (
              <div
                key={promise.title}
                className={`ln-promise-card ${promise.alt ? 'ln-promise-card--sand' : ''}`}
              >
                <h3 className="ln-h3 ln-serif">{promise.title}</h3>
                <p>{promise.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 06 — a student's note */}
        <section id="note" className="ln-section" data-reveal>
          <div className="ln-section-head">
            <span className="ln-eyebrow">{page('06')}</span>
            <h2 className="ln-h2 ln-serif">{t.landing.studentNoteLabel}</h2>
          </div>

          <div className="ln-letter">
            <p className="ln-letter__quote">{t.landing.studentNoteQuote}</p>
            <p className="ln-letter__sign">{t.landing.studentNoteSign}</p>
            <p className="ln-letter__note">{t.landing.studentNoteDisclaimer}</p>
          </div>
        </section>

        {/* Closing CTA & quiet footer */}
        <section id="closing" className="ln-closing" data-reveal>
          <h2 className="ln-h2 ln-serif">{t.landing.closingTitle}</h2>

          <div className="ln-actions">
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
                <a href="#feeling">{t.landing.footerFeeling}</a>
              </li>
              <li>
                <a href="#how">{t.landing.footerHow}</a>
              </li>
              <li>
                <a href="#promises">{t.landing.footerPromises}</a>
              </li>
              <li>
                <a href="#top">{t.landing.footerTop}</a>
              </li>
            </ul>
          </footer>
        </section>
      </div>
    </div>
  );
};
