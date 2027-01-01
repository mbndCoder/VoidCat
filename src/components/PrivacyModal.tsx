import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import { VOIDCAT_GITHUB_URL } from '../core/logic';
import { openExternalUrlIfNative } from '../services/platformBridge';
import { isEitaaMode } from '../services/eitaaBridge';
import { useModalLayer } from '../hooks/useModalLayer';

export const PrivacyModal: React.FC = () => {
  const open = useVoidCatStore((s) => s.privacyModalOpen);
  const setOpen = useVoidCatStore((s) => s.setPrivacyModalOpen);
  const lang = useVoidCatStore((s) => s.settings.uiLanguage);

  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalLayer(open, dialogRef, () => setOpen(false));

  useEffect(() => {
    if (!open) {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="privacy-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="vc-modal-viewport fixed inset-x-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-[3px] p-3 sm:p-4"
          onClick={() => setOpen(false)}
        >
          <motion.div
            ref={dialogRef}
            key="privacy-sheet"
            initial={{ opacity: 0, y: 18, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-xl max-h-full overflow-y-auto rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 sm:p-6 text-[var(--vc-text)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[var(--vc-border)]">
          <h2 id="privacy-modal-title" className="text-lg font-semibold">
            {translate(lang, 'privacy.title')}
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={translate(lang, 'hud.close')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--vc-text-muted)] hover:text-[var(--vc-text)] hover:bg-[var(--vc-surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm leading-7 text-[var(--vc-text-muted)]">
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s1.title')}
            </h3>
            <p>{translate(lang, 'privacy.s1.body')}</p>
          </section>
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s2.title')}
            </h3>
            <p>{translate(lang, 'privacy.s2.body')}</p>
          </section>
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s3.title')}
            </h3>
            <p>{translate(lang, 'privacy.s3.body')}</p>
          </section>
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s4.title')}
            </h3>
            <p>{translate(lang, 'privacy.s4.body')}</p>
          </section>
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s5.title')}
            </h3>
            <p>{translate(lang, 'privacy.s5.body')}</p>
          </section>
          <section>
            <h3 className="font-semibold text-[var(--vc-text)] mb-1">
              {translate(lang, 'privacy.s6.title')}
            </h3>
            <p>{translate(lang, 'privacy.s6.body')}</p>
          </section>
          {isEitaaMode() && (
            <section
              data-testid="eitaa-compliance-notice"
              className="rounded-xl border border-[var(--vc-amber)]/35 bg-[var(--vc-bg)] p-3.5 text-xs leading-6 text-[var(--vc-text-muted)] space-y-1"
            >
              <h3 className="font-semibold text-[var(--vc-text)]">
                شفافیت و حدود هوش مصنوعی (نسخه برنامک ایتا)
              </h3>
              <p>
                وُیدکت جایگزین پزشک، روان‌پزشک، وکیل یا مشاور متخصص نیست. در شرایط بحران یا نیاز به راهنمایی فوری از مسیرهای رسمی استفاده کنید: اورژانس <strong>۱۱۵</strong>، اورژانس اجتماعی <strong>۱۲۳</strong>، صدای مشاور بهزیستی <strong>۱۴۸۰</strong>، پلیس <strong>۱۱۰</strong>.
              </p>
              <p>
                پاسخ‌های هوش مصنوعی ممکن است خطا داشته باشند و صرفاً جهت کمک به شروع و مدیریت کارهای روزمره ارائه می‌شوند.
              </p>
            </section>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-[var(--vc-border)] flex flex-wrap items-center justify-between gap-2.5">
          {!isEitaaMode() && (
            <a
              href={VOIDCAT_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (openExternalUrlIfNative(VOIDCAT_GITHUB_URL)) e.preventDefault();
              }}
              data-testid="privacy-github-link"
              className="vc-btn px-4 py-2.5 rounded-xl text-xs sm:text-sm inline-flex items-center gap-2 min-h-[44px]"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current text-[var(--vc-text)]" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-2.13c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.13v3.16c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <span>{translate(lang, 'privacy.githubBtn')}</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="vc-btn px-5 py-2.5 rounded-xl text-sm font-medium min-h-[44px]"
          >
            {translate(lang, 'hud.close')}
          </button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
