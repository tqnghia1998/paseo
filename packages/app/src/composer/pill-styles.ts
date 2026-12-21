import { PILL_HEIGHT, pillStyles } from "@/components/ui/pill";
import { isWeb } from "@/constants/platform";
import { SPACING } from "@/styles/theme";

export const COMPOSER_PILL_CLEARANCE = {
  compact: SPACING[2],
  wide: 10,
} as const;
export const COMPOSER_PILL_MIN_HEIGHT = PILL_HEIGHT;
export const COMPOSER_PILL_DATASET: Record<string, string> | undefined = isWeb
  ? Object.freeze({ composerPill: "true" })
  : undefined;

export function resolveComposerPillClearance(isCompact: boolean): number {
  return isCompact ? COMPOSER_PILL_CLEARANCE.compact : COMPOSER_PILL_CLEARANCE.wide;
}

export function resolveComposerTrackTailClearance(isCompact: boolean): number {
  const composerClearance = resolveComposerPillClearance(isCompact);
  const transcriptClearance = isCompact ? SPACING[6] : 20;
  return transcriptClearance + PILL_HEIGHT + composerClearance;
}

export function resolveComposerTrackControlClearance(isCompact: boolean): number {
  const clearance = resolveComposerPillClearance(isCompact);
  return clearance + PILL_HEIGHT + clearance;
}
export const composerPillStyles = pillStyles;
