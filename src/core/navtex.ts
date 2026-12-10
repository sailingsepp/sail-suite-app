import { bearingDeg, distNM } from './geo';

export type NavQuelle = 'plovput' | 'guardiacostiera' | 'ihm';
const QUELLEN: readonly NavQuelle[] = ['plovput', 'guardiacostiera', 'ihm'];

export interface NavWarnung {
  id: string;
  quelle: NavQuelle;
  nummer: string;
  kennung?: string;
  gebiet: string;
  betreff?: string;
  gesendet: string | null;
  von?: string;
  bis?: string;
  text: string;

  punkte: [number, number][];
  flaechen: [number, number][][];
}

export interface NavtexDaten {
  quellen: Record<NavQuelle, { stand: string | null; ok: boolean }>;
  warnungen: NavWarnung[];

  fehlend: string[];
}

export const HOECHSTENS_TAGE = 30;

export const UMKREIS_SM = 50;
export const KORRIDOR_SM = 10;

const istPaar = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0] as number) <= 90 && Math.abs(p[1] as number) <= 180;

export function pruefeNavtexDaten(j: unknown): NavtexDaten | null {
  const o = j as { quellen?: Record<string, { stand?: unknown; ok?: unknown }>; warnungen?: unknown; fehlend?: unknown } | null;
  if (!o || !Array.isArray(o.warnungen) || typeof o.quellen !== 'object' || o.quellen === null) return null;
  const quellen = {} as NavtexDaten['quellen'];
  for (const q of QUELLEN) {
    const s = o.quellen[q];
    quellen[q] = { stand: typeof s?.stand === 'string' && Number.isFinite(Date.parse(s.stand)) ? s.stand : null, ok: s?.ok === true };
  }
  const warnungen = (o.warnungen as Partial<NavWarnung>[]).filter((w): w is NavWarnung =>
    typeof w?.id === 'string' && QUELLEN.includes(w.quelle as NavQuelle) && typeof w.nummer === 'string'
    && typeof w.gebiet === 'string' && typeof w.text === 'string'
    && (w.gesendet === null || (typeof w.gesendet === 'string' && Number.isFinite(Date.parse(w.gesendet))))
    && (w.von === undefined || Number.isFinite(Date.parse(w.von))) && (w.bis === undefined || Number.isFinite(Date.parse(w.bis)))
    && Array.isArray(w.punkte) && w.punkte.every(istPaar)
    && Array.isArray(w.flaechen) && w.flaechen.every((r) => Array.isArray(r) && r.every(istPaar)));
  const fehlend = Array.isArray(o.fehlend) ? o.fehlend.filter((n): n is string => typeof n === 'string' && /^\d{1,4}\/\d{2}$/.test(n)) : [];
  return { quellen, warnungen, fehlend };
}

function imRing(lat: number, lon: number, ring: [number, number][]): boolean {
  let innen = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ya, xa] = ring[i]!, [yb, xb] = ring[j]!;
    if ((ya > lat) !== (yb > lat) && lon < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) innen = !innen;
  }
  return innen;
}

function abstandStrecke(lat: number, lon: number, a: [number, number], b: [number, number]): number {
  const k = Math.cos((lat * Math.PI) / 180);
  const ax = (a[1] - lon) * k * 60, ay = (a[0] - lat) * 60, bx = (b[1] - lon) * k * 60, by = (b[0] - lat) * 60;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function abstandSm(w: NavWarnung, lat: number, lon: number): number | null {
  if (!w.punkte.length) return null;
  let min = Infinity;
  for (const ring of w.flaechen) {
    if (imRing(lat, lon, ring)) return 0;
    for (let i = 0; i < ring.length; i++) min = Math.min(min, abstandStrecke(lat, lon, ring[i]!, ring[(i + 1) % ring.length]!));
  }
  for (const [la, lo] of w.punkte) min = Math.min(min, distNM(lat, lon, la, lo));
  return min;
}

function naechsterPunkt(w: NavWarnung, lat: number, lon: number): [number, number] | null {
  let best: [number, number] | null = null, d = Infinity;
  for (const p of w.punkte) { const x = distNM(lat, lon, p[0], p[1]); if (x < d) { d = x; best = p; } }
  return best;
}

export interface NavTreffer {
  warnung: NavWarnung;

  abstand: number | null;
  peilung: number | null;

  nurRoute: boolean;
}

export interface NavAuswahl {

  nah: NavTreffer[];

  ohneOrt: NavWarnung[];
}

export function navtexFuer(
  d: NavtexDaten, pos: { lat: number; lon: number } | null, route: readonly { lat: number; lon: number }[], jetzt: number,
): NavAuswahl {

  const gilt = d.warnungen.filter((w) => (!w.bis || Date.parse(w.bis) >= jetzt)
    && !(Date.parse(w.gesendet ?? '') < jetzt - HOECHSTENS_TAGE * 86_400_000));
  const nah: NavTreffer[] = [];
  for (const w of gilt) {
    if (!w.punkte.length) continue;
    const a = pos ? abstandSm(w, pos.lat, pos.lon) : null;
    let nurRoute = false;
    if (a === null || a > UMKREIS_SM) {
      const r = route.length >= 2 && route.slice(1).some((p, i) => {
        const q = route[i]!;

        return w.punkte.some(([la, lo]) => abstandStrecke(la, lo, [q.lat, q.lon], [p.lat, p.lon]) <= KORRIDOR_SM)
          || w.flaechen.some((ring) => imRing(p.lat, p.lon, ring) || imRing(q.lat, q.lon, ring));
      });
      if (!r) continue;
      nurRoute = true;
    }
    const np = pos ? naechsterPunkt(w, pos.lat, pos.lon) : null;
    nah.push({ warnung: w, abstand: a, peilung: pos && np && a ? bearingDeg(pos.lat, pos.lon, np[0], np[1]) : null, nurRoute });
  }
  nah.sort((x, y) => Number(x.nurRoute) - Number(y.nurRoute) || (x.abstand ?? Infinity) - (y.abstand ?? Infinity));
  const ohneOrt = gilt.filter((w) => !w.punkte.length).sort((a, b) => (b.gesendet ?? '').localeCompare(a.gesendet ?? ''));
  return { nah, ohneOrt };
}

export function navtexRahmen(pos: { lat: number; lon: number } | null, route: readonly { lat: number; lon: number }[]): [number, number, number, number] | null {
  const pkt = [...(pos ? [pos] : []), ...route];
  if (!pkt.length) return null;
  const rand = 3;
  let s = Math.min(...pkt.map((p) => p.lat)) - rand, n = Math.max(...pkt.map((p) => p.lat)) + rand;
  let w = Math.min(...pkt.map((p) => p.lon)) - rand * 4 / 3, o = Math.max(...pkt.map((p) => p.lon)) + rand * 4 / 3;

  if (n - s > 20) { const m = pos?.lat ?? (s + n) / 2; s = m - 10; n = m + 10; }
  if (o - w > 30) { const m = pos?.lon ?? (w + o) / 2; w = m - 15; o = m + 15; }
  const r = (x: number, f: (v: number) => number) => f(x * 2) / 2;
  return [Math.max(-90, r(s, Math.floor)), Math.max(-180, r(w, Math.floor)), Math.min(90, r(n, Math.ceil)), Math.min(180, r(o, Math.ceil))];
}

export function rahmenEnthalten(aussen: readonly number[], innen: readonly number[]): boolean {
  return aussen[0]! <= innen[0]! && aussen[1]! <= innen[1]! && aussen[2]! >= innen[2]! && aussen[3]! >= innen[3]!;
}
