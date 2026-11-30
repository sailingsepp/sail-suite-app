import { icon, type IconName } from '@/shell/icons';
import './kartenmarke.css';

export type MarkenArt = 'dunkel' | 'hell' | 'segel' | 'motor' | 'wind' | 'boeen' | 'seegang' | 'kritisch' | 'foto';

const SYMBOL: Record<MarkenArt, IconName> = {
  dunkel: 'mond', hell: 'sonne', segel: 'segel', motor: 'propeller', wind: 'wind', boeen: 'boeen', seegang: 'seegang',
  kritisch: 'warnung', foto: 'kamera',
};

export const MARKE_PX = 28;
const SCHRITT_PX = 18;

export function kartenmarke(arten: readonly MarkenArt[]): { html: string; breite: number; hoehe: number } {
  const liste = arten.length ? arten : (['wind'] as MarkenArt[]);
  const kritisch = liste.includes('kritisch');
  const groesse = kritisch ? MARKE_PX + 4 : MARKE_PX;
  const breite = groesse + (liste.length - 1) * SCHRITT_PX;
  const rolle = kritisch ? 'kritisch' : liste[0]!;
  const html = `<span class="km-plakette km-${rolle}" style="width:${breite}px;height:${groesse}px">`
    + liste.map((a) => icon(SYMBOL[a], 'km-symbol')).join('') + '</span>';
  return { html, breite, hoehe: groesse };
}
