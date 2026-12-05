export function getCloneSampleBounds(
  inspection?: { cutsSec: number[]; scannedSec: number },
  fallbackDurationSec?: number
): number[] {
  const duration = inspection?.scannedSec ?? fallbackDurationSec;
  if (duration === undefined || !Number.isFinite(duration) || duration <= 0) return [];
  const cuts = [...new Set(inspection?.cutsSec || [])]
    .filter((cut) => Number.isFinite(cut) && cut > 0 && cut < duration)
    .sort((left, right) => left - right)
    .slice(0, 19);
  return [0, ...cuts, duration];
}
