export const TOERN_SCHNITT_MIN_S = 2 * 3600;

export interface FahrtTeil {
  nm: number;
  fahrzeitS: number;
}

export function toernSchnittKn(teile: readonly FahrtTeil[], minS = TOERN_SCHNITT_MIN_S): number | null {
  let nm = 0, s = 0;
  for (const t of teile) {
    if (!(t.nm > 0) || !(t.fahrzeitS > 0)) continue;
    nm += t.nm;
    s += t.fahrzeitS;
  }
  if (s < minS || nm <= 0) return null;
  return nm / (s / 3600);
}

export function ankunftNachSchnitt(restSm: number | null | undefined, kn: number | null, jetzt: number): number | null {
  if (restSm == null || !(restSm >= 0) || kn == null || !(kn > 0)) return null;
  return jetzt + (restSm / kn) * 3_600_000;
}
