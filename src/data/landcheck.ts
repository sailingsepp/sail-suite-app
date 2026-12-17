import type { Punkt } from '@/core/types';
import { naechsterWasserpunkt, kreuzungsZahl, istLandSeite, destPoint } from '@/core/geo';
import { kuestenlinienUmPunkt, kuestenlinienUmStrecke, BUDGET_INTERAKTIV } from './overpass';
import { kartenIndex, holeLandRinge } from './landKacheln';
import { karteGedeckt, landKachelAn, anLand } from '@/core/kartenKacheln';

export interface WegpunktPruefung {
  aufLand: boolean;

  korrektur: Punkt | null;

  geprueft: boolean;
}

export async function pruefeWegpunkt(punkt: Punkt): Promise<WegpunktPruefung> {

  const karte = await landNachKarte(punkt).catch(() => null);
  if (karte === false) return { aufLand: false, korrektur: null, geprueft: true };

  if (karte === true) return { aufLand: true, korrektur: await wasserNachKarte(punkt).catch(() => null), geprueft: true };

  const kueste = await kuestenlinienUmPunkt(punkt, undefined, BUDGET_INTERAKTIV);

  if (kueste.length === 0) return { aufLand: false, korrektur: null, geprueft: false };
  const aufLand = istLandSeite(punkt, kueste);
  if (aufLand !== true) return { aufLand: false, korrektur: null, geprueft: true };
  return { aufLand: true, korrektur: naechsterWasserpunkt(punkt, kueste), geprueft: true };
}

export async function landNachKarte(p: Punkt, netz = typeof navigator === 'undefined' || navigator.onLine): Promise<boolean | null> {
  const idx = await kartenIndex(netz);
  if (!idx || !karteGedeckt(idx, p.lat, p.lon)) return null;
  const k = landKachelAn(p.lat, p.lon);
  if (!idx.kacheln.includes(k.name)) return false;
  const r = await holeLandRinge(k.name, idx, netz);
  return r ? anLand(r.fein, p.lat, p.lon) : null;
}

export async function karteDeckt(p: Punkt, netz = typeof navigator === 'undefined' || navigator.onLine): Promise<boolean | null> {
  const idx = await kartenIndex(netz).catch(() => null);
  return idx ? karteGedeckt(idx, p.lat, p.lon) : null;
}

const WASSER_RINGE_SM = [0.03, 0.06, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5];

export async function wasserNachKarte(p: Punkt): Promise<Punkt | null> {
  for (const r of WASSER_RINGE_SM) {
    for (let i = 0; i < 16; i++) {
      const [lat, lon] = destPoint(p.lat, p.lon, i * 22.5, r);
      if ((await landNachKarte({ lat, lon })) === false) return { lat, lon };
    }
  }
  return null;
}

export type PunktLage = 'wasser' | 'ufer' | 'land' | 'unbekannt';
export async function punktLage(p: Punkt): Promise<PunktLage> {
  const pr = await pruefeWegpunkt(p).catch((): WegpunktPruefung => ({ aufLand: false, korrektur: null, geprueft: false }));
  if (!pr.geprueft) return 'unbekannt';
  if (!pr.aufLand) return 'wasser';
  return pr.korrektur ? 'ufer' : 'land';
}

export async function landDerPunkte(punkte: readonly Punkt[]): Promise<{ anLand: number[]; ungeprueft: number[] }> {
  const lagen = await Promise.all(punkte.map((p) => punktLage(p)));
  return {
    anLand: lagen.flatMap((l, i) => (l === 'land' ? [i] : [])),
    ungeprueft: lagen.flatMap((l, i) => (l === 'unbekannt' ? [i] : [])),
  };
}

export async function pruefeStrecke(a: Punkt, b: Punkt): Promise<boolean> {
  const kueste = await kuestenlinienUmStrecke(a, b, undefined, BUDGET_INTERAKTIV);
  if (!kueste.length) return false;
  return kreuzungsZahl(a, b, kueste) > 0;
}

export async function liegtImWasser(punkt: Punkt): Promise<boolean> {
  const karte = await landNachKarte(punkt).catch(() => null);
  if (karte !== null) return !karte;
  const kueste = await kuestenlinienUmPunkt(punkt, [1.5, 4, 10, 25], BUDGET_INTERAKTIV);
  return kueste.length > 0 && istLandSeite(punkt, kueste) === false;
}
