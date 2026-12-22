import React from 'react';
import { Lock, LogIn, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';

interface AuthGateProps {
  sectionLabel: string;
  children: React.ReactNode;
  onOpenAuth: () => void;
}

/**
 * Prevents protected views from mounting or firing API calls until auth has
 * finished initializing and a valid authenticated session is present.
 */
export const AuthGate: React.FC<AuthGateProps> = ({
  sectionLabel,
  children,
  onOpenAuth,
}) => {
  const { isAuthenticated, isLoading, sessionExpired } = useAuth();
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  if (isLoading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-2.5 text-xs text-[var(--ink-muted)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--marigold-accent)]" />
        <span>{isHindi ? 'आपका सत्र जाँचा जा रहा है...' : 'Checking your session...'}</span>
      </div>
    );
  }

  if (isAuthenticated) {
    return <>{children}</>;
  }

  return (
    <Card withMarginRule elevation="lift" className="max-w-lg mx-auto my-12 text-left">
      <div className="flex flex-col items-start gap-3">
        <div className="w-11 h-11 rounded-sm bg-[var(--marigold-light)] border border-[var(--marigold-border)] flex items-center justify-center text-[var(--marigold-accent)]">
          <Lock className="w-5 h-5" />
        </div>

        <h3 className="font-serif-title text-2xl font-bold text-[var(--ink-primary)]">
          {sessionExpired
            ? isHindi
              ? 'आपका सत्र समाप्त हो गया है'
              : 'Your session has expired'
            : isHindi
              ? `${sectionLabel} खोलने के लिए साइन इन करें`
              : `Sign in to open ${sectionLabel}`}
        </h3>

        <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
          {sessionExpired
            ? isHindi
              ? 'कृपया अपनी पढ़ाई, चैट इतिहास और अपलोड किए गए लेक्चर सुरक्षित रूप से जारी रखने के लिए पुनः साइन इन करें।'
              : 'Please sign in again to securely continue your study conversations, notes, and uploaded lectures.'
            : isHindi
              ? 'आपके नोट्स, व्यक्तिगत लेक्चर और AI बातचीत केवल आपके खाते से सुरक्षित रहती हैं।'
              : 'Your conversations, personal lecture library, notes, and progress are kept private to your account.'}
        </p>

        <div className="pt-2">
          <Button variant="marigold" onClick={onOpenAuth} className="gap-2">
            <LogIn className="w-4 h-4" />
            <span>{isHindi ? 'साइन इन / खाता बनाएँ' : 'Sign In / Create Account'}</span>
          </Button>
        </div>
      </div>
    </Card>
  );
};
