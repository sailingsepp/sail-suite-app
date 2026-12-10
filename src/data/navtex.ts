import { API_BASIS } from '@/shell/api';
import { SCHLUESSEL } from '@/shell/speicherschluessel';
import { pruefeNavtexDaten, rahmenEnthalten, type NavtexDaten } from '@/core/navtex';

export interface NavtexAblage {
  daten: NavtexDaten;

  zeit: number;
  rahmen: [number, number, number, number];
}

export interface NavtexErgebnis extends NavtexAblage {

  ausAblage: boolean;

  teilweise: boolean;
}

function lies(): NavtexAblage | null {
  try {
    const roh = JSON.parse(localStorage.getItem(SCHLUESSEL.navtex) ?? 'null') as { daten?: unknown; zeit?: unknown; rahmen?: unknown } | null;
    const daten = pruefeNavtexDaten(roh?.daten);
    if (!daten || typeof roh?.zeit !== 'number' || !Number.isFinite(roh.zeit) || !Array.isArray(roh.rahmen) || roh.rahmen.length !== 4
      || !roh.rahmen.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
    return { daten, zeit: roh.zeit, rahmen: roh.rahmen as NavtexAblage['rahmen'] };
  } catch { return null; }
}

function schreibe(a: NavtexAblage): void {
  try { localStorage.setItem(SCHLUESSEL.navtex, JSON.stringify(a)); } catch {  }
}

export async function holeNavtex(rahmen: [number, number, number, number], basis = API_BASIS): Promise<NavtexErgebnis | null> {
  try {
    const r = await fetch(`${basis}/api/navtex?bbox=${rahmen.join(',')}`, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
    if (r.ok) {
      const daten = pruefeNavtexDaten(await r.json());
      if (daten) {
        const a: NavtexAblage = { daten, zeit: Date.now(), rahmen };
        schreibe(a);
        return { ...a, ausAblage: false, teilweise: false };
      }
    }
  } catch {  }
  const a = lies();
  return a ? { ...a, ausAblage: true, teilweise: !rahmenEnthalten(a.rahmen, rahmen) } : null;
}

export function navtexAusAblage(): NavtexAblage | null { return lies(); }
