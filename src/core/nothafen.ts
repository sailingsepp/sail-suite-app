import { bearingDeg, distNM } from './geo';
import { landStreckeSm, umfahreLand } from './landumfahrung';
import type { Punkt } from './types';

export const NOTHAFEN_MAX_SM = 30;
export const NOTHAFEN_ANZAHL = 3;

const DOPPELT_SM = 0.3;

export interface Nothafen { name: string; lat: number; lon: number; sm: number; peilung: number }

export function naechsteHaefen(
  boot: Punkt, namen: readonly { lat: number; lon: number; art: string; name: string }[],
  n = NOTHAFEN_ANZAHL, maxSm = NOTHAFEN_MAX_SM,
): Nothafen[] {
  const alle: Nothafen[] = [];
  for (const x of namen) {
    if ((x.art !== 'hafen' && x.art !== 'marina') || !x.name.trim()) continue;
    const sm = distNM(boot.lat, boot.lon, x.lat, x.lon);
    if (sm > maxSm) continue;
    alle.push({ name: x.name.trim(), lat: x.lat, lon: x.lon, sm, peilung: bearingDeg(boot.lat, boot.lon, x.lat, x.lon) });
  }
  alle.sort((a, b) => a.sm - b.sm);
  const aus: Nothafen[] = [];
  for (const h of alle) {
    if (aus.some((g) => g.name === h.name && distNM(g.lat, g.lon, h.lat, h.lon) < DOPPELT_SM)) continue;
    aus.push(h);
    if (aus.length >= n) break;
  }
  return aus;
}

export const ORTSSUCHE_ROUTE_MAX_SM = 60;

const KAI_SM = 0.1;

export function abstandVonYacht(
  boot: Punkt, ziel: Punkt, kueste: readonly [Punkt, Punkt][] | null,
): { sm: number; art: 'luft' | 'route' } | null {
  if (!kueste) return null;
  const luft = distNM(boot.lat, boot.lon, ziel.lat, ziel.lon);
  const frei = Math.min(landStreckeSm(boot, ziel, kueste), landStreckeSm(ziel, boot, kueste)) <= KAI_SM;
  if (frei) return { sm: luft, art: 'luft' };
  if (luft > ORTSSUCHE_ROUTE_MAX_SM) return null;
  const u = umfahreLand(boot, ziel, kueste);
  if (!u) return null;
  return { sm: u.sm, art: u.umfahren ? 'route' : 'luft' };
}

export const KUESTENORT_M = 500;

export const KUESTENORT_HAFEN_SM = 0.5;

export function kuestenorteOhneHafen(
  um: Punkt, namen: readonly { lat: number; lon: number; art: string; name: string }[],
  kuesteM: (lat: number, lon: number) => number, maxSm: number,
): Nothafen[] {
  const haefen = namen.filter((x) => x.art === 'hafen' || x.art === 'marina');
  const aus: Nothafen[] = [];
  for (const x of namen) {
    if ((x.art !== 'stadt' && x.art !== 'ort' && x.art !== 'dorf') || !x.name.trim()) continue;
    const sm = distNM(um.lat, um.lon, x.lat, x.lon);
    if (sm > maxSm) continue;
    if (haefen.some((h) => distNM(h.lat, h.lon, x.lat, x.lon) < KUESTENORT_HAFEN_SM)) continue;
    if (!(kuesteM(x.lat, x.lon) <= KUESTENORT_M)) continue;
    if (aus.some((g) => g.name === x.name.trim() && distNM(g.lat, g.lon, x.lat, x.lon) < DOPPELT_SM)) continue;
    aus.push({ name: x.name.trim(), lat: x.lat, lon: x.lon, sm, peilung: bearingDeg(um.lat, um.lon, x.lat, x.lon) });
  }
  return aus.sort((a, b) => a.sm - b.sm);
}
