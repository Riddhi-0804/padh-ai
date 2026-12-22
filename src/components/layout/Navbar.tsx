import React from 'react';
import { Moon, Sun, ArrowLeft, Bookmark, UserCircle, LogOut, Zap } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useBandwidth } from '../../context/BandwidthContext';
import { LanguageSwitcher } from './LanguageSwitcher';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { AppRoute, Theme } from '../../types';
import { Tag } from '../ui/Tag';

interface NavbarProps {
  currentRoute: AppRoute;
  onRouteChange: (route: AppRoute) => void;
  theme: Theme;
  onThemeToggle: () => void;
  onOpenAuth: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentRoute,
  onRouteChange,
  theme,
  onThemeToggle,
  onOpenAuth,
}) => {
  const { t, language } = useLanguage();
  const { user, isAuthenticated, logout } = useAuth();
  const { isLowBandwidth, toggleLowBandwidth } = useBandwidth();

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--paper-border)]/75 bg-[var(--paper-bg)]/92 backdrop-blur-md">
      <div className="max-w-[1600px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand / Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => onRouteChange('landing')}
            className="flex items-center gap-2.5 text-left group cursor-pointer whitespace-nowrap shrink-0"
          >
            <div className="w-9 h-9 rounded-lg bg-[var(--ink-primary)] text-[var(--paper-bg)] flex items-center justify-center font-serif-title font-medium text-[1.15rem] shadow-[var(--paper-shadow-sm)] transition-colors group-hover:bg-[var(--marigold-accent)]">
              {language === 'hi' ? 'प' : 'P'}
            </div>
            <div>
              <span className="font-serif-title text-[1.28rem] font-semibold tracking-tight text-[var(--ink-primary)] block leading-none">
                {t.app.name}
              </span>
              <span className="text-[10px] font-mono-time text-[var(--ink-muted)] block mt-0.5 tracking-widest">
                CBSE · JEE · NEET
              </span>
            </div>
          </button>
        </div>

        {/* Right side controls */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* User profile & Role switcher */}
          {isAuthenticated && user ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenAuth}
                className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-full border border-[var(--paper-border)] bg-[var(--paper-card)] text-left hover:border-[var(--marigold-accent)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Click to switch persona or role"
              >
                <div className="w-6 h-6 rounded-full bg-[var(--marigold-light)] flex items-center justify-center text-[var(--marigold-accent)] text-[11px] font-mono-time font-bold">
                  {user.name.charAt(0)}
                </div>
                <div className="leading-tight">
                  <span className="text-[13px] font-semibold text-[var(--ink-primary)] block truncate max-w-[120px]">
                    {user.name}
                  </span>
                </div>
                <Tag
                  variant={
                    user.role === 'teacher'
                      ? 'marigold'
                      : user.role === 'admin'
                      ? 'brick'
                      : user.role === 'parent'
                      ? 'ink'
                      : 'neutral'
                  }
                  size="sm"
                >
                  {user.role}
                </Tag>
              </button>

              <button
                type="button"
                onClick={() => logout('manual')}
                className="p-2 rounded-full border border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-muted)] hover:text-[var(--brick-red)] hover:border-[var(--brick-red-border)] transition-colors cursor-pointer shrink-0"
                title={t.auth.signOut}
                aria-label={t.auth.signOut}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold rounded-full border border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-primary)] hover:border-[var(--marigold-accent)] hover:bg-[var(--paper-elevated)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserCircle className="w-4 h-4 text-[var(--marigold-accent)]" />
              <span>{t.auth.signIn}</span>
            </button>
          )}

          {/* PWA In-App Install Button */}
          <PWAInstallButton />

          {/* Low Bandwidth 2G Mode Toggle */}
          <button
            type="button"
            onClick={toggleLowBandwidth}
            className={`px-3 py-2 rounded-full border transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-mono-time whitespace-nowrap shrink-0 ${
              isLowBandwidth
                ? 'border-[var(--marigold-accent)] bg-[var(--marigold-light)] text-[var(--marigold-accent)] font-bold'
                : 'border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--marigold-border)]'
            }`}
            title={
              isLowBandwidth
                ? 'Low-Bandwidth (2G Text-First) Mode Active - Click to disable'
                : 'Enable Low-Bandwidth Mode (disables heavy embeds, text-first for 2G/3G connectivity)'
            }
          >
            <Zap className={`w-3.5 h-3.5 ${isLowBandwidth ? 'fill-current' : ''}`} />
            <span className="hidden lg:inline text-[11px]">
              {isLowBandwidth ? '2G Mode' : 'Low Data'}
            </span>
          </button>

          {/* Always-visible Language switcher */}
          <LanguageSwitcher />

          {/* Theme toggle */}
          <button
            type="button"
            onClick={onThemeToggle}
            className="p-2 rounded-full border border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--marigold-border)] transition-colors cursor-pointer shrink-0"
            aria-label={theme === 'dark' ? t.app.lightMode : t.app.darkMode}
            title={theme === 'dark' ? t.app.lightMode : t.app.darkMode}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[var(--marigold-accent)]" />
            ) : (
              <Moon className="w-4 h-4 text-[var(--ink-secondary)]" />
            )}
          </button>

          {/* Route toggle */}
          {currentRoute === 'landing' ? (
            <button
              onClick={() => onRouteChange('dashboard')}
              className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium rounded-full bg-[var(--ink-primary)] text-[var(--paper-bg)] hover:bg-[var(--marigold-accent)] hover:text-[#FFFBF5] cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-[var(--paper-shadow-sm)]"
            >
              <Bookmark className="w-4 h-4" />
              <span>{t.app.openApp}</span>
            </button>
          ) : (
            <button
              onClick={() => onRouteChange('landing')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium rounded-full border border-[var(--paper-border)] bg-[var(--paper-card)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--marigold-border)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.app.backToHome}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
