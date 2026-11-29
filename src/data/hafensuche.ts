import { boxUm } from '@/core/landumfahrung';
import { naechsteHaefen } from '@/core/nothafen';
import { sucheOrtsvorschlaege, type OrtsVorschlag } from './ortssuche';
import { ladeSeekartenObjekte, namenJetzt } from './seekartenObjekte';

export const UMKREIS_SM = 6;
export const ANZAHL = 10;
const KANDIDATEN = 5;

export interface Hafentreffer { name: string; lat: number; lon: number; sm: number }

export async function haefenZumOrt(
  text: string, signal: AbortSignal, sprache: 'de' | 'en', netz: boolean,
): Promise<{ um: OrtsVorschlag | null; haefen: Hafentreffer[] } | null> {
  const orte = await sucheOrtsvorschlaege(text, signal, KANDIDATEN, sprache);
  for (const um of orte) {

    const box = boxUm([um], UMKREIS_SM);
    await ladeSeekartenObjekte(box, netz).catch(() => false);
    if (signal.aborted) return null;
    const haefen = naechsteHaefen(um, namenJetzt(box).map((x) => ({ lat: x[0], lon: x[1], art: x[2], name: x[3] })), ANZAHL, UMKREIS_SM)
      .map((h) => ({ name: h.name, lat: h.lat, lon: h.lon, sm: h.sm }));
    if (haefen.length) return { um, haefen };
  }
  return { um: orte[0] ?? null, haefen: [] };
}
