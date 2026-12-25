import React from 'react';

interface VoiceWaveIconProps {
  /** Real smoothed microphone amplitude in 0..1 (0 = silence -> calm flat baseline). */
  level?: number;
  className?: string;
}

const BAR_WEIGHTS = [0.52, 0.86, 1.0, 0.82, 0.48];
const BASE_HEIGHT = 0.18;

/**
 * Calm, genuine 5-bar voice waveform icon:
 * - Strictly still at a clean resting baseline during silence (ZERO fake idle bobbing).
 * - Smoothly expands proportionally to real noise-gated speech level.
 */
export const VoiceWaveIcon: React.FC<VoiceWaveIconProps> = ({
  level = 0,
  className = 'w-5 h-5',
}) => {
  const clamped = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  const isActiveVoice = clamped > 0.02;

  return (
    <span
      data-testid="voice-wave-icon"
      data-voice-active={isActiveVoice ? 'true' : 'false'}
      aria-hidden="true"
      className={`inline-flex items-center justify-center gap-[2.5px] ${className}`}
    >
      {BAR_WEIGHTS.map((weight, idx) => {
        const scale = isActiveVoice
          ? Math.min(1, BASE_HEIGHT + clamped * weight * 0.82)
          : BASE_HEIGHT;
        return (
          <span
            key={idx}
            className="w-[2.5px] h-full rounded-full bg-current transition-transform duration-100 ease-out will-change-transform"
            style={{
              transform: `scaleY(${scale.toFixed(3)})`,
              opacity: isActiveVoice ? 0.96 : 0.56,
            }}
          />
        );
      })}
    </span>
  );
};
