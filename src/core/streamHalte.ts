import { tagInZone } from './time';

export const GLEICHER_PLATZ_M = 200;

export const LUECKE_MS = 60 * 60_000;

export type HaltArt = 'pause' | 'nacht' | 'ankunft' | 'liege';

export interface HaltQuelle {
  lat: number;
  lon: number;

  t: number;

  bis: number;
  art: HaltArt;
  zone?: string | undefined;
  name?: string;

  liegeText?: string | undefined;

  lageText?: string | undefined;
}

export interface Halt {
  lat: number;
  lon: number;
  von: number;
  bis: number;
  art: HaltArt;
  zone?: string | undefined;
  name: string;
  liegeText?: string | undefined;
  lageText?: string | undefined;
}

export function abstandM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 60 * 1852;
}

export function pausenEnde(punkte: ReadonlyArray<readonly [number, number, number]>, von: number, platz: { lat: number; lon: number }, sonst: number): number {
  let letzter = Math.max(von, sonst);
  for (const [t, lat, lon] of punkte) {
    if (t <= von) continue;
    if (abstandM(platz, { lat, lon }) > GLEICHER_PLATZ_M) return t;
    letzter = Math.max(letzter, t);
  }
  return letzter;
}

const RANG: Record<HaltArt, number> = { pause: 0, liege: 1, nacht: 2, ankunft: 3 };

export function halte(quellen: readonly HaltQuelle[]): Halt[] {
  const plaetze: { lat: number; lon: number; quellen: HaltQuelle[] }[] = [];
  for (const q of quellen) {
    const da = plaetze.find((p) => abstandM(p, q) < GLEICHER_PLATZ_M);
    if (da) da.quellen.push(q);
    else plaetze.push({ lat: q.lat, lon: q.lon, quellen: [q] });
  }
  const raus: Halt[] = [];
  for (const p of plaetze) {
    const sortiert = [...p.quellen].sort((a, b) => a.t - b.t);
    let h: Halt | null = null;
    for (const q of sortiert) {
      if (h && q.t <= h.bis + LUECKE_MS) {
        h.bis = Math.max(h.bis, q.bis);
        if (RANG[q.art] > RANG[h.art]) h.art = q.art;
        h.name ||= q.name ?? '';
        h.liegeText ??= q.liegeText;
        if (q.lageText) h.lageText = q.lageText;
        continue;
      }
      if (h) raus.push(h);
      h = { lat: p.lat, lon: p.lon, von: q.t, bis: Math.max(q.t, q.bis), art: q.art, zone: q.zone, name: q.name ?? '',
        liegeText: q.liegeText, lageText: q.lageText };
    }
    if (h) raus.push(h);
  }

  for (const h of raus) {
    if (h.art !== 'ankunft' && tagInZone(h.von, h.zone) !== tagInZone(h.bis, h.zone)) h.art = 'nacht';
  }
  return raus.sort((a, b) => a.von - b.von);
}

export function naechte(h: Pick<Halt, 'von' | 'bis' | 'zone'>): number {
  const a = Date.parse(`${tagInZone(h.von, h.zone)}T00:00:00Z`);
  const b = Date.parse(`${tagInZone(h.bis, h.zone)}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
