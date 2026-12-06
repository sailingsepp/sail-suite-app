import { liesSitzungsToken, liesEigeneNutzerId } from '@/shell/session';
import { SCHLUESSEL } from '@/shell/speicherschluessel';
import { holeToern, aendereToern } from '@/data/toernApi';
import { bisNachStopp } from '@/core/toernbilanz';
import { tagInZone } from '@/core/revierZeitzone';
import { istOnline } from './netz';

interface Offen { toern: string; tag: string }

function liesOffen(): Offen | null {
  try {
    const roh = localStorage.getItem(SCHLUESSEL.bisOffen);
    if (!roh) return null;
    const o = JSON.parse(roh) as Partial<Offen>;
    return typeof o.toern === 'string' && typeof o.tag === 'string' ? { toern: o.toern, tag: o.tag } : null;
  } catch { return null; }
}

function loescheOffen(): void {
  try { localStorage.removeItem(SCHLUESSEL.bisOffen); } catch {  }
}

export function merkeBisAusStopp(toern: string, t = Date.now()): void {
  try { localStorage.setItem(SCHLUESSEL.bisOffen, JSON.stringify({ toern, tag: tagInZone(t, null) })); } catch {  }
}

let laeuft = false;

export async function sendeBisDatum(): Promise<void> {
  const offen = liesOffen();
  const token = liesSitzungsToken();
  if (!offen || laeuft || !token || !istOnline()) return;
  laeuft = true;
  try {
    const toern = await holeToern(token, offen.toern).catch(() => null);
    if (!toern) return;
    const ich = liesEigeneNutzerId();
    if (ich && toern.besitzer !== ich) { loescheOffen(); return; }
    const bis = bisNachStopp(toern.von, toern.bis, offen.tag);
    if (bis === null) { loescheOffen(); return; }
    const ok = await aendereToern(token, toern.id, { bis }).catch(() => null);
    if (ok) loescheOffen();
  } finally {
    laeuft = false;
  }
}

export function initBisDatum(): void {
  setTimeout(() => void sendeBisDatum(), 15_000);
  window.addEventListener('online', () => void sendeBisDatum());
}
