import { boxUm } from '@/core/landumfahrung';
import { naechsteHaefen, kuestenorteOhneHafen, KUESTENORT_M } from '@/core/nothafen';
import { kuestenAbstandM } from '@/core/seekartenObjekte';
import { ladeLandImGebiet, landRingeJetzt } from './landKacheln';
import { sucheOrtsvorschlaege, type OrtsVorschlag } from './ortssuche';
import { ladeSeekartenObjekte, namenJetzt } from './seekartenObjekte';

export const UMKREIS_SM = 6;
export const ANZAHL = 10;
const KANDIDATEN = 5;

export interface Hafentreffer { name: string; lat: number; lon: number; sm: number; ort?: true }

export async function haefenZumOrt(
  text: string, signal: AbortSignal, sprache: 'de' | 'en', netz: boolean,
): Promise<{ um: OrtsVorschlag | null; haefen: Hafentreffer[] } | null> {
  const orte = await sucheOrtsvorschlaege(text, signal, KANDIDATEN, sprache);
  for (const um of orte) {

    const box = boxUm([um], UMKREIS_SM);
    await ladeSeekartenObjekte(box, netz).catch(() => false);
    if (signal.aborted) return null;
    const namen = namenJetzt(box).map((x) => ({ lat: x[0], lon: x[1], art: x[2], name: x[3] }));
    const haefen: Hafentreffer[] = naechsteHaefen(um, namen, ANZAHL, UMKREIS_SM)
      .map((h) => ({ name: h.name, lat: h.lat, lon: h.lon, sm: h.sm }));

    await ladeLandImGebiet(box, netz).catch(() => false);
    if (signal.aborted) return null;
    const kuesteM = (lat: number, lon: number) => kuestenAbstandM(lat, lon, (n) => landRingeJetzt(n)?.fein ?? null, KUESTENORT_M);
    const orte: Hafentreffer[] = kuestenorteOhneHafen(um, namen, kuesteM, UMKREIS_SM)
      .map((h) => ({ name: h.name, lat: h.lat, lon: h.lon, sm: h.sm, ort: true as const }));
    const alle = [...haefen, ...orte].sort((a, b) => a.sm - b.sm).slice(0, ANZAHL);
    if (alle.length) return { um, haefen: alle };
  }
  return { um: orte[0] ?? null, haefen: [] };
}
