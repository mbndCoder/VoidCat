import React, { useState } from 'react';
import { Clock, Compass, Eye, FlaskConical, Sparkles, Trash2, Wifi, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { pingAIProvider, type AIErrorKind } from '../services/aiAdapter';
import { parseLocalizedInt, sanitizeLocalizedNumericInput } from '../core/logic';
import { ALL_CAT_AVATAR_STATES, VoidCatAvatar } from './VoidCatAvatar';

const STATION_JUMPERS: Array<{ id: string; label: string }> = [
  { id: 'boot_dump', label: 'Boot Dump' },
  { id: 'boot_battery', label: 'Battery' },
  { id: 'zen_tunnel', label: 'Zen Tunnel' },
  { id: 'timer_check', label: 'Timer Stop' },
  { id: 'rest_prompt', label: 'Rest Prompt' },
  { id: 'rest_active', label: 'Rest Active' },
  { id: 'rest_overtime', label: 'Rest Overtime' },
  { id: 'urge_surfing', label: 'Urge Pause' },
  { id: 'return_gate', label: 'Return Gate' },
  { id: 're_entry_recalibration', label: 'Re-Entry' },
  { id: 'shutdown_validation', label: 'Shutdown' },
  { id: 'socratic_autopsy', label: 'Autopsy' },
  { id: 'weekly_autopsy', label: 'Weekly (D7)' },
  { id: 'catch_up_autopsy', label: 'Catch-Up' },
  { id: 'queue_clear', label: 'Queue Clear' },
  { id: 'survival_sky', label: 'My Sky' },
  { id: 'hibernation', label: 'Hibernation' },
  { id: 'privacy_lock', label: 'App Lock' },
  { id: 'interactive_tutorial', label: 'Tutorial' },
  { id: 'dumb_mode', label: 'Dumb Mode' },
];

/**
 * Full QA Testing Workbench strictly mounted ONLY when `?qa=1` is present in the URL.
 * Zero footprint in standard user sessions.
 */
export const QaTimeTravelDrawer: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [simError, setSimError] = useState<AIErrorKind | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [starCountInput, setStarCountInput] = useState('1100');

  const settings = useVoidCatStore((s) => s.settings);
  const qaFastForwardInteraction = useVoidCatStore((s) => s.qaFastForwardInteraction);
  const qaSimulateZombieTimer = useVoidCatStore((s) => s.qaSimulateZombieTimer);
  const qaSeedAutopsyLogsForCompaction = useVoidCatStore((s) => s.qaSeedAutopsyLogsForCompaction);
  const qaRunWeeklyCompactionNow = useVoidCatStore((s) => s.qaRunWeeklyCompactionNow);
  const qaSeedStars = useVoidCatStore((s) => s.qaSeedStars);
  const qaClearStars = useVoidCatStore((s) => s.qaClearStars);
  const qaSeedSampleTasks = useVoidCatStore((s) => s.qaSeedSampleTasks);
  const qaJumpToStation = useVoidCatStore((s) => s.qaJumpToStation);
  const qaSetSimulatedFailure = useVoidCatStore((s) => s.qaSetSimulatedFailure);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);

  const runAction = async (label: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      setStatusMsg(label);
    } catch (err) {
      setStatusMsg(`Err: ${err instanceof Error ? err.message : String(err)}`);
    }
    setTimeout(() => setStatusMsg(null), 3200);
  };

  const handleSeedStars = () => {
    const parsed = parseLocalizedInt(starCountInput);
    const count = parsed !== null && parsed > 0 ? Math.min(5000, parsed) : 1100;
    void runAction(`Seeded ${count} stars`, async () => {
      await qaSeedStars(count);
      setSkyOverlayOpen(true);
    });
  };

  return (
    <>
      {!open ? (
        <button
          type="button"
          data-testid="qa-drawer-toggle"
          onClick={() => setOpen(true)}
          className="fixed bottom-4 left-4 z-40 min-h-[40px] px-3 rounded-xl border border-[var(--vc-amber)]/50 bg-[var(--vc-surface)] text-xs font-timer text-[var(--vc-amber)] flex items-center gap-1.5"
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span>QA</span>
        </button>
      ) : (
        <aside
          dir="ltr"
          data-testid="qa-drawer-panel"
          className="fixed bottom-4 left-4 z-50 w-80 max-w-[92vw] max-h-[84dvh] overflow-y-auto rounded-2xl border border-[var(--vc-amber)]/50 bg-[var(--vc-surface)] p-4 space-y-3.5 text-xs text-[var(--vc-text)] shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-timer text-[var(--vc-amber)] font-medium">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>QA Workbench (?qa=1)</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close QA Drawer"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Time-Travel & State Triggers */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="qa-ff-3h"
              onClick={() => void runAction('+3h ReturnGate', () => qaFastForwardInteraction(3))}
              className="vc-btn min-h-[34px] px-2 rounded-lg flex items-center justify-center gap-1"
            >
              <Clock className="w-3 h-3" />
              <span>+3h Gate</span>
            </button>
            <button
              type="button"
              data-testid="qa-ff-24h"
              onClick={() => void runAction('+24h Catch-Up', () => qaFastForwardInteraction(24))}
              className="vc-btn min-h-[34px] px-2 rounded-lg flex items-center justify-center gap-1"
            >
              <Clock className="w-3 h-3" />
              <span>+24h Catch-Up</span>
            </button>
            <button
              type="button"
              data-testid="qa-zombie-timer"
              onClick={() => void runAction('Zombie >180m', () => qaSimulateZombieTimer())}
              className="vc-btn min-h-[34px] px-2 rounded-lg"
            >
              Zombie &gt;180m
            </button>
            <button
              type="button"
              data-testid="qa-seed-tasks"
              onClick={() => void runAction('Seeded Crit+Norm', () => qaSeedSampleTasks())}
              className="vc-btn min-h-[34px] px-2 rounded-lg"
            >
              Seed Crit+Norm
            </button>
            <button
              type="button"
              data-testid="qa-seed-compaction"
              onClick={() => void runAction('Seeded 7d logs', () => qaSeedAutopsyLogsForCompaction())}
              className="vc-btn min-h-[34px] px-2 rounded-lg"
            >
              7-Day Seed
            </button>
            <button
              type="button"
              data-testid="qa-run-compaction"
              onClick={() => void runAction('Compacted 7d -> Core', () => qaRunWeeklyCompactionNow())}
              className="vc-btn min-h-[34px] px-2 rounded-lg"
            >
              Run Compact
            </button>
          </div>

          {/* Cat Assets Visual Inspector */}
          <button
            type="button"
            data-testid="qa-open-cat-gallery"
            onClick={() => setGalleryOpen(true)}
            className="vc-btn w-full min-h-[36px] px-3 rounded-lg flex items-center justify-center gap-1.5 border-[var(--vc-amber)]/45 text-[var(--vc-amber)]"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Inspect Cat Assets ({ALL_CAT_AVATAR_STATES.length})</span>
          </button>

          {/* Custom Count Sky Star Seeder */}
          <div className="pt-2 border-t border-[var(--vc-border)] space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                data-testid="qa-star-count-input"
                value={starCountInput}
                onChange={(e) => setStarCountInput(sanitizeLocalizedNumericInput(e.target.value, 4))}
                className="w-20 min-h-[36px] px-2 rounded-lg border border-[var(--vc-border)] bg-[var(--vc-bg)] text-center font-timer text-xs"
              />
              <button
                type="button"
                data-testid="qa-seed-stars-btn"
                onClick={handleSeedStars}
                className="vc-btn vc-btn-primary flex-1 min-h-[36px] px-2.5 rounded-lg flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--vc-amber)]" />
                <span>Seed & Open Sky</span>
              </button>
              <button
                type="button"
                data-testid="qa-clear-stars-btn"
                onClick={() => void runAction('Cleared stars', () => qaClearStars())}
                aria-label="Clear Stars"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[var(--vc-border)] text-[var(--vc-text-muted)] hover:text-[var(--vc-redline)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Direct Station & Panel Jumper */}
          <div className="pt-2 border-t border-[var(--vc-border)] space-y-1.5">
            <div className="flex items-center gap-1 text-[11px] text-[var(--vc-text-faint)] font-timer">
              <Compass className="w-3 h-3" />
              <span>Jump to Station / Modal</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {STATION_JUMPERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`qa-jump-${item.id}`}
                  onClick={() => void runAction(`Opened ${item.label}`, () => qaJumpToStation(item.id))}
                  className="min-h-[30px] px-1.5 rounded-md border border-[var(--vc-border)] bg-[var(--vc-bg)] text-[10px] font-timer text-[var(--vc-text-muted)] hover:border-[var(--vc-amber)] hover:text-[var(--vc-text)] truncate"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live AI Ping & Failure Simulation */}
          <div className="pt-2 border-t border-[var(--vc-border)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--vc-text-faint)] font-timer">AI Connectivity</span>
              <button
                type="button"
                data-testid="qa-live-ai-ping"
                onClick={() =>
                  void runAction('Pinging AI...', async () => {
                    const res = await pingAIProvider(settings);
                    setStatusMsg(
                      res.ok
                        ? `AI OK: ${res.detail} (${res.latencyMs ?? 0}ms)`
                        : `AI Fail: ${res.detail}`
                    );
                  })
                }
                className="min-h-[28px] px-2 rounded-md border border-[var(--vc-border)] bg-[var(--vc-bg)] text-[10px] font-timer flex items-center gap-1 hover:border-[var(--vc-amber)]"
              >
                <Wifi className="w-3 h-3" />
                <span>Live AI Ping</span>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {([null, 'network_timeout', 'auth_or_quota', 'offline'] as Array<AIErrorKind | null>).map(
                (kind) => (
                  <button
                    key={kind ?? 'none'}
                    type="button"
                    data-testid={`qa-sim-err-${kind ?? 'none'}`}
                    onClick={() => {
                      setSimError(kind);
                      qaSetSimulatedFailure(kind);
                      setStatusMsg(`AI sim: ${kind ?? 'none'}`);
                    }}
                    className={`min-h-[30px] px-1.5 rounded-md border text-[10px] font-timer ${
                      simError === kind
                        ? 'border-[var(--vc-amber)] text-[var(--vc-amber)] bg-[var(--vc-bg)]'
                        : 'border-[var(--vc-border)] text-[var(--vc-text-muted)]'
                    }`}
                  >
                    {kind === null
                      ? 'None'
                      : kind === 'auth_or_quota'
                        ? '401'
                        : kind === 'network_timeout'
                          ? 'Net'
                          : kind}
                  </button>
                )
              )}
            </div>
          </div>

          {statusMsg && (
            <p data-testid="qa-status-msg" className="text-[11px] font-timer text-[var(--vc-done)] break-words">
              {statusMsg}
            </p>
          )}
        </aside>
      )}

      {/* Visual QA Modal for All 10 VoidCat Character States */}
      {galleryOpen && (
        <div
          dir="ltr"
          role="dialog"
          aria-modal="true"
          data-testid="qa-cat-gallery-modal"
          onClick={() => setGalleryOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85dvh] overflow-y-auto rounded-2xl border border-[var(--vc-border)] bg-[var(--vc-surface)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold font-timer text-[var(--vc-amber)]">
                VoidCat Assets Gallery ({ALL_CAT_AVATAR_STATES.length} States)
              </h2>
              <button
                type="button"
                data-testid="qa-close-cat-gallery"
                onClick={() => setGalleryOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--vc-text-muted)] hover:text-[var(--vc-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {ALL_CAT_AVATAR_STATES.map((item) => (
                <div
                  key={item.state}
                  data-testid={`qa-cat-card-${item.state}`}
                  className="rounded-xl border border-[var(--vc-border)] bg-[var(--vc-bg)] p-3 flex flex-col items-center gap-2 text-center"
                >
                  <VoidCatAvatar state={item.state} size={84} />
                  <span className="text-[11px] font-timer text-[var(--vc-text-muted)]">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
