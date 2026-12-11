const balanced = {
  impactIntensity: 1,
  impactDuration: 42,
  glowIntensity: 0.62,
  glowDuration: 140,
  glowRadius: 1,
  particleCount: 5,
  particleLifetime: 120,
  particleVelocity: 1,
  receptorCompression: 0.06,
  receptorRebound: 90,
  sustainIntensity: 0.42,
  adaptiveDensity: true,
  hitSoundVolume: 0,
  decorativeEffects: true,
  impulseDepth: 0.05,
  impulseDuration: 90,
  pressTravel: 0.075,
  releaseDuration: 85,
  sustainParticleInterval: 180,
  missDuration: 115,
  interruptionDuration: 45,
  densityParticles: [5, 3, 2, 1] as const,
  densityGlowMs: [140, 110, 85, 60] as const,
  densityStrength: [1, 0.85, 0.7, 0.55] as const,
};
type Curve = readonly [number, number, number, number];
export type FeedbackConfig = Omit<
  typeof balanced,
  "densityParticles" | "densityGlowMs" | "densityStrength"
> & {
  densityParticles: Curve;
  densityGlowMs: Curve;
  densityStrength: Curve;
};
export const FEEDBACK_PRESETS = {
  Minimal: {
    ...balanced,
    impactIntensity: 0.9,
    glowIntensity: 0.42,
    glowDuration: 90,
    glowRadius: 0.95,
    particleCount: 2,
    particleLifetime: 100,
    particleVelocity: 0.8,
    receptorRebound: 100,
    sustainIntensity: 0.3,
  },
  Balanced: balanced,
  Energetic: {
    ...balanced,
    impactIntensity: 1.1,
    impactDuration: 48,
    glowIntensity: 0.82,
    glowRadius: 1.08,
    particleCount: 6,
    particleLifetime: 140,
    particleVelocity: 1.1,
    receptorRebound: 80,
    sustainIntensity: 0.55,
  },
} satisfies Record<string, FeedbackConfig>;

export type FeedbackPreset = keyof typeof FEEDBACK_PRESETS;
export const feedbackConfig: FeedbackConfig = { ...FEEDBACK_PRESETS.Balanced };

export function applyFeedbackPreset(preset: FeedbackPreset): FeedbackConfig {
  Object.assign(feedbackConfig, FEEDBACK_PRESETS[preset]);
  return feedbackConfig;
}
