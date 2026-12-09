import type { Punkt } from '@/core/types';
import { naechsterWasserpunkt, kreuzungsZahl, istLandSeite } from '@/core/geo';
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

  const kueste = await kuestenlinienUmPunkt(punkt, undefined, BUDGET_INTERAKTIV);
  if (karte === true) {

    const k = kueste.length ? naechsterWasserpunkt(punkt, kueste) : null;
    const ok = k && (await landNachKarte(k).catch(() => null)) === false;
    return { aufLand: true, korrektur: ok ? k : null, geprueft: true };
  }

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
