import { nDate } from '@/core/time';
import type { Punkt } from '@/core/types';
import { feldDeckt, wetterGitter, wetterAbschnitt, WETTER_NEU_MS, WETTER_ABRUF_STUNDEN, WETTER_BLOCK, type WetterFeld } from '@/core/wetterkarte';
import { holeOpenMeteoJson, OpenMeteoKontingent } from './openMeteoNetz';
import { RECHENMODELL, VERGLEICHSMODELL } from './openMeteo';

const DB_NAME = 'sail-suite-wetter';
const STORE = 'felder';

export const ABLAGE_NAV = 'letztes';
export const ABLAGE_TAGESPLANUNG = 'tagesplanung';
const FELDER = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'precipitation', 'weather_code', 'cape', 'lifted_index'] as const;
type Feldname = typeof FELDER[number];

let db: Promise<IDBDatabase | null> | null = null;
const imSpeicher = new Map<string, WetterFeld | null>();

function oeffne(): Promise<IDBDatabase | null> {
  if (db) return db;
  db = new Promise((res) => {
    if (typeof indexedDB === 'undefined') { res(null); return; }
    let a: IDBOpenDBRequest;
    try { a = indexedDB.open(DB_NAME, 1); } catch { res(null); return; }
    a.onupgradeneeded = () => { if (!a.result.objectStoreNames.contains(STORE)) a.result.createObjectStore(STORE); };
    a.onsuccess = () => res(a.result);
    a.onerror = () => res(null);
    a.onblocked = () => res(null);
  });
  return db;
}

export async function abgelegtesWetter(ablage = ABLAGE_NAV): Promise<WetterFeld | null> {
  if (imSpeicher.has(ablage)) return imSpeicher.get(ablage)!;
  const d = await oeffne();
  let f: WetterFeld | null = null;
  if (d) {
    try {
      f = await new Promise<WetterFeld | null>((res, rej) => {
        const q = d.transaction(STORE, 'readonly').objectStore(STORE).get(ablage);
        q.onsuccess = () => res((q.result as WetterFeld | undefined) ?? null);
        q.onerror = () => rej(q.error);
      });
    } catch { f = null; }
  }
  imSpeicher.set(ablage, f);
  return f;
}

async function lege(f: WetterFeld, ablage: string): Promise<void> {
  imSpeicher.set(ablage, f);
  const d = await oeffne();
  if (!d) return;
  try {
    await new Promise<void>((res, rej) => {
      const tx = d.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(f, ablage);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {  }
}

type Roh = { hourly?: Record<string, unknown> };
const hatWerte = (a: unknown): a is (number | null)[] => Array.isArray(a) && a.some((v) => v != null);

export function feldAusAntwort(roh: unknown, lats: number[], lons: number[], geholt: number): WetterFeld | null {
  const arr = (Array.isArray(roh) ? roh : [roh]) as Roh[];
  if (arr.length !== lats.length * lons.length) return null;
  const zeitText = arr[0]?.hourly?.['time'];
  if (!Array.isArray(zeitText) || !zeitText.length) return null;
  if (arr.some((a) => !Array.isArray(a.hourly?.['time']) || (a.hourly!['time'] as string[])[0] !== zeitText[0])) return null;
  const ueberall = (name: Feldname, modell: string) => arr.every((a) => hatWerte(a.hourly?.[`${name}_${modell}`]));
  const windModell = ueberall('wind_speed_10m', RECHENMODELL) && ueberall('wind_direction_10m', RECHENMODELL) ? RECHENMODELL : VERGLEICHSMODELL;
  const reihe = (name: Feldname): (number | null)[][] => {
    const modell = name.startsWith('wind_') ? windModell : (ueberall(name, RECHENMODELL) ? RECHENMODELL : VERGLEICHSMODELL);
    return arr.map((a) => {
      const r = a.hourly?.[`${name}_${modell}`] ?? a.hourly?.[name];
      return Array.isArray(r) ? r.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : [];
    });
  };
  const f: WetterFeld = {
    geholt, modell: windModell, lats, lons,
    zeiten: (zeitText as string[]).map((t) => nDate(t).getTime()),
    reihen: {
      wind: reihe('wind_speed_10m'), richtung: reihe('wind_direction_10m'), boeen: reihe('wind_gusts_10m'),
      regen: reihe('precipitation'), code: reihe('weather_code'), cape: reihe('cape'), li: reihe('lifted_index'),
    },
  };
  return f.reihen.wind.some((r) => r.some((v) => v !== null)) ? f : null;
}

export interface Anfrage { url: string; body: string }

function bloecke(lats: readonly number[], lons: readonly number[]): { la: string; lo: string }[] {
  const la: string[] = [], lo: string[] = [];
  for (const a of lats) for (const b of lons) { la.push(a.toFixed(2)); lo.push(b.toFixed(2)); }
  const aus: { la: string; lo: string }[] = [];
  for (let i = 0; i < la.length; i += WETTER_BLOCK) aus.push({ la: la.slice(i, i + WETTER_BLOCK).join(','), lo: lo.slice(i, i + WETTER_BLOCK).join(',') });
  return aus;
}

export function zeitfenster(ab?: number): string {
  if (ab === undefined) return `forecast_hours=${WETTER_ABRUF_STUNDEN}`;
  const h = (t: number) => `${new Date(t).toISOString().slice(0, 13)}:00`;
  const start = Math.floor(ab / 3600_000) * 3600_000;
  return `start_hour=${h(start)}&end_hour=${h(start + (WETTER_ABRUF_STUNDEN - 1) * 3600_000)}`;
}

export function wetterAnfragen(lats: readonly number[], lons: readonly number[], ab?: number): Anfrage[] {
  return bloecke(lats, lons).map((b) => ({
    url: 'https://api.open-meteo.com/v1/forecast',
    body: `latitude=${b.la}&longitude=${b.lo}&models=${RECHENMODELL},${VERGLEICHSMODELL}&hourly=${FELDER.join(',')}`
      + `&wind_speed_unit=kn&timezone=UTC&${zeitfenster(ab)}&cell_selection=sea`,
  }));
}

async function holeBloecke(anfragen: readonly Anfrage[]): Promise<unknown[]> {
  const aus: unknown[] = [];
  for (const a of anfragen) {
    const r = await holeOpenMeteoJson(a.url, 30_000, 2, 3000, a.body);
    aus.push(...(Array.isArray(r) ? r : [r]));
  }
  return aus;
}

export function stromAnfragen(lats: readonly number[], lons: readonly number[], ab?: number): Anfrage[] {
  return bloecke(lats, lons).map((b) => ({
    url: 'https://marine-api.open-meteo.com/v1/marine',
    body: `latitude=${b.la}&longitude=${b.lo}&hourly=ocean_current_velocity,ocean_current_direction`
      + `&timezone=UTC&${zeitfenster(ab)}&cell_selection=sea`,
  }));
}

const KMH_KN = 1 / 1.852;

export function stromAusAntwort(roh: unknown, f: Pick<WetterFeld, 'lats' | 'lons' | 'zeiten'>): { strom: (number | null)[][]; stromNach: (number | null)[][] } | null {
  const arr = (Array.isArray(roh) ? roh : [roh]) as (Roh & { latitude?: number; longitude?: number; elevation?: number })[];
  if (arr.length !== f.lats.length * f.lons.length) return null;
  const schritt = f.lats.length > 1 ? f.lats[1]! - f.lats[0]! : f.lons.length > 1 ? f.lons[1]! - f.lons[0]! : 0.25;
  const idx = new Map(f.zeiten.map((t, i) => [t, i]));
  const strom: (number | null)[][] = [], stromNach: (number | null)[][] = [];
  let irgendwo = false;
  arr.forEach((a, k) => {
    const v = new Array<number | null>(f.zeiten.length).fill(null), d = new Array<number | null>(f.zeiten.length).fill(null);
    strom.push(v); stromNach.push(d);
    const lat = f.lats[Math.floor(k / f.lons.length)]!, lon = f.lons[k % f.lons.length]!;

    if (typeof a?.elevation === 'number' && a.elevation > 0) return;
    if (typeof a?.latitude === 'number' && typeof a.longitude === 'number'
      && (Math.abs(a.latitude - lat) > schritt * 0.4 || Math.abs(a.longitude - lon) > schritt * 0.4)) return;
    const h = a?.hourly;
    const zeit = h?.['time'], vel = h?.['ocean_current_velocity'], dir = h?.['ocean_current_direction'];
    if (!Array.isArray(zeit) || !Array.isArray(vel) || !Array.isArray(dir)) return;
    zeit.forEach((z, q) => {
      const i = typeof z === 'string' ? idx.get(nDate(z).getTime()) : undefined;
      const x = vel[q], y = dir[q];
      if (i === undefined || typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) return;
      v[i] = x * KMH_KN; d[i] = y; irgendwo = true;
    });
  });
  return irgendwo ? { strom, stromNach } : null;
}

const stromVersucht = new Set<number>();

async function ergaenzeStrom(f: WetterFeld): Promise<boolean> {
  stromVersucht.add(f.geholt);
  try {

    const erste = f.zeiten[0];
    const ab = erste !== undefined && erste > f.geholt + 3600_000 ? erste : undefined;
    const s = stromAusAntwort(await holeBloecke(stromAnfragen(f.lats, f.lons, ab)), f);
    if (!s) return false;
    f.reihen.strom = s.strom; f.reihen.stromNach = s.stromNach;
    return true;
  } catch { return false; }
}

export type WetterLaden = { feld: WetterFeld | null; neu: boolean; fehler?: 'kontingent' | 'netz' | 'ohneOrt' };

export interface WetterWahl { ablage?: string | undefined; ab?: number | undefined }

export function zeitDeckt(f: Pick<WetterFeld, 'zeiten'>, ab: number): boolean {
  const start = Math.floor(ab / 3600_000) * 3600_000;
  const erste = f.zeiten[0], letzte = f.zeiten.at(-1);
  return erste !== undefined && letzte !== undefined && erste <= start && letzte >= start + (WETTER_ABRUF_STUNDEN - 3) * 3600_000;
}

export async function ladeWetterkarte(route: readonly Punkt[], netz: boolean, jetzt = Date.now(), wahl: WetterWahl = {}): Promise<WetterLaden> {
  const ablage = wahl.ablage ?? ABLAGE_NAV;
  const ab = wahl.ab !== undefined && wahl.ab > jetzt + 3600_000 ? wahl.ab : undefined;
  const alt = await abgelegtesWetter(ablage);

  const punkte = wetterAbschnitt(route);
  if (!punkte.length) return alt ? { feld: alt, neu: false } : { feld: null, neu: false, fehler: 'ohneOrt' };

  const altesRaster = !!alt && alt.lats.length > 1 && alt.lats[1]! - alt.lats[0]! > wetterGitter(punkte).schritt + 1e-6;
  const zeitPasst = !alt || wahl.ab === undefined || zeitDeckt(alt, ab ?? jetzt);
  if (alt && !altesRaster && zeitPasst && feldDeckt(alt, punkte) && jetzt - alt.geholt < WETTER_NEU_MS) {

    if (netz && !alt.reihen.strom && !stromVersucht.has(alt.geholt) && await ergaenzeStrom(alt)) await lege(alt, ablage);
    return { feld: alt, neu: false };
  }
  if (!netz) return { feld: alt, neu: false, fehler: 'netz' };
  const { lats, lons } = wetterGitter(punkte);
  try {
    const roh = await holeBloecke(wetterAnfragen(lats, lons, ab));
    const f = feldAusAntwort(roh, lats, lons, jetzt);
    if (!f) return { feld: alt, neu: false, fehler: 'netz' };
    await ergaenzeStrom(f);
    await lege(f, ablage);
    return { feld: f, neu: true };
  } catch (e) {
    return { feld: alt, neu: false, fehler: e instanceof OpenMeteoKontingent ? 'kontingent' : 'netz' };
  }
}

export function _vergessen(): void { db = null; imSpeicher.clear(); stromVersucht.clear(); }
