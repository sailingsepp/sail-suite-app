export type LogpunktArt = 'hand' | 'foto' | 'auto';

export interface Logpunkt {
  id: number;
  t: number;
  lat: number;
  lon: number;
  art: LogpunktArt;
}

export interface LogpunktQuelle {
  id?: number;
  t: number;
  art: string;
  lat: number | null;
  lon: number | null;
}

export const VORRANG_PX = 6;

export function logpunktArt(art: string): LogpunktArt {
  return art === 'hand' ? 'hand' : art === 'foto' ? 'foto' : 'auto';
}

const gueltig = (lat: number | null, lon: number | null): boolean =>
  lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)
  && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export function logpunkteAus(eintraege: readonly LogpunktQuelle[]): Logpunkt[] {
  const out: Logpunkt[] = [];
  for (const e of eintraege) {
    if (typeof e.id !== 'number' || !gueltig(e.lat, e.lon)) continue;
    if (e.lat === 0 && e.lon === 0) continue;
    out.push({ id: e.id, t: e.t, lat: e.lat!, lon: e.lon!, art: logpunktArt(e.art) });
  }
  return out.sort((a, b) => a.t - b.t || a.id - b.id);
}

export function logpunktAmTipp(
  punkte: readonly Logpunkt[],
  tipp: { x: number; y: number },
  aufBildschirm: (p: Logpunkt) => { x: number; y: number },
  maxPx: number,
): Logpunkt | null {
  let best: Logpunkt | null = null;
  let bestWert = Infinity;
  for (const p of punkte) {
    const b = aufBildschirm(p);
    const d = Math.hypot(b.x - tipp.x, b.y - tipp.y);
    if (!(d <= maxPx)) continue;
    const wert = p.art === 'auto' ? d : d - VORRANG_PX;
    if (wert < bestWert || (wert === bestWert && best && p.t > best.t)) { best = p; bestWert = wert; }
  }
  return best;
}

export function logpunkteSignatur(punkte: readonly Logpunkt[]): string {
  let h = 0;
  for (const p of punkte) {
    h = (h * 31 + p.id) | 0;
    h = (h * 31 + Math.round(p.lat * 1e5)) | 0;
    h = (h * 31 + Math.round(p.lon * 1e5)) | 0;
    h = (h * 31 + (p.art === 'hand' ? 1 : p.art === 'foto' ? 2 : 3)) | 0;
  }
  return `${punkte.length}:${h}`;
}
