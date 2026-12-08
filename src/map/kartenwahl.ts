import L from 'leaflet';
import { aktuelleSprache, aufSprachwechsel } from '@/shell/sprache';
import { icon } from '@/shell/icons';
import type { KartenStil } from './seekarte';
import type { Luftbild } from './luftbild';
import './kartenwahl.css';

const TEXT = {
  de: { karte: 'Karte wählen', basis: 'Basiskarte', topo1: 'Topographische Karte 1', topo2: 'Topographische Karte 2', luftbild: 'Luftbild', fehlt: 'Luftbild nicht verfügbar' },
  en: { karte: 'Choose map', basis: 'Base map', topo1: 'Topographic map 1', topo2: 'Topographic map 2', luftbild: 'Aerial imagery', fehlt: 'Aerial imagery unavailable' },
} as const;
const t = () => TEXT[aktuelleSprache() === 'en' ? 'en' : 'de'];

export function kartenStilAus(wert: string | null): KartenStil {
  return wert === 'basis' || wert === 'topo2' ? wert : 'topo1';
}

export interface KartenStilWahl {
  stil(): KartenStil;
  setze(neu: KartenStil): void;
  beiWechsel(f: () => void): void;
}

export function kartenStilWahl(speicher: string): KartenStilWahl {
  let stil: KartenStil;
  try { stil = kartenStilAus(localStorage.getItem(speicher)); } catch { stil = 'topo1'; }
  const rueckrufe: (() => void)[] = [];
  return {
    stil: () => stil,
    setze(neu) {
      if (neu === stil) return;
      stil = neu;
      try { localStorage.setItem(speicher, neu); } catch {  }
      for (const f of rueckrufe) f();
    },
    beiWechsel: (f) => { rueckrufe.push(f); },
  };
}

type Eintrag = KartenStil | 'luftbild';
const EINTRAEGE: readonly Eintrag[] = ['basis', 'topo1', 'topo2', 'luftbild'];
const ICON: Record<Eintrag, Parameters<typeof icon>[0]> = { basis: 'karten', topo1: 'gelaende', topo2: 'gelaende', luftbild: 'luftbild' };

export function kartenwahlAuf(karte: L.Map, wahl: KartenStilWahl, luftbild: Luftbild, klasse: string): void {
  const Steuer = L.Control.extend({
    onAdd: () => {
      const huelle = L.DomUtil.create('div', 'kartenwahl');
      const knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.className = `kartenwahl-knopf ${klasse}`;
      knopf.innerHTML = icon('karten');
      knopf.setAttribute('aria-expanded', 'false');
      const liste = document.createElement('div');
      liste.className = 'kartenwahl-liste';
      liste.hidden = true;
      liste.setAttribute('role', 'group');
      huelle.append(knopf, liste);

      const zeichne = () => {
        const tx = t();
        knopf.title = tx.karte;
        knopf.setAttribute('aria-label', tx.karte);
        liste.setAttribute('aria-label', tx.karte);
        const stand = luftbild.stand();
        const luft = luftbild.an();
        liste.innerHTML = EINTRAEGE.map((e) => {
          const an = e === 'luftbild' ? luft : !luft && wahl.stil() === e;
          const extra = e === 'luftbild' ? ` data-stand="${stand}"${stand === 'fehlt' ? ` title="${tx.fehlt}"` : ''}` : '';
          return `<button type="button" class="kartenwahl-eintrag${an ? ' an' : ''}" data-wahl="${e}" aria-pressed="${an}"${extra}>`
            + `${icon(ICON[e])}<span>${tx[e]}</span></button>`;
        }).join('');
      };

      const ecke = (): HTMLElement | null => huelle.closest('.leaflet-top');
      const schliesse = (fokus = false) => {
        if (liste.hidden) return;
        liste.hidden = true;
        const e = ecke();
        if (e) e.style.zIndex = '';
        karte.getContainer().classList.remove('kartenwahl-offen');
        knopf.setAttribute('aria-expanded', 'false');
        if (fokus) knopf.focus();
      };
      knopf.addEventListener('click', () => {
        const auf = liste.hidden;
        if (!auf) { schliesse(); return; }
        zeichne();
        liste.hidden = false;
        const e = ecke();
        if (e) e.style.zIndex = '1100';

        karte.getContainer().classList.add('kartenwahl-offen');
        knopf.setAttribute('aria-expanded', 'true');
        (liste.querySelector('[aria-pressed="true"]') as HTMLElement | null ?? liste.querySelector('button'))?.focus();
      });

      liste.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const b = (ev.target as Element).closest<HTMLElement>('[data-wahl]');
        if (!b) return;
        const e = b.dataset['wahl'] as Eintrag;
        schliesse(true);
        if (e === 'luftbild') { if (!luftbild.an()) void luftbild.setze(true); } else {
          if (luftbild.an()) void luftbild.setze(false);
          wahl.setze(e);
        }
      });
      huelle.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') schliesse(true); });
      document.addEventListener('pointerdown', (ev) => { if (!huelle.contains(ev.target as Node)) schliesse(); });
      luftbild.beiWechsel(() => { if (!liste.hidden) zeichne(); });
      aufSprachwechsel(zeichne);
      zeichne();
      L.DomEvent.disableClickPropagation(huelle);
      L.DomEvent.disableScrollPropagation(huelle);
      return huelle;
    },
  });
  new Steuer({ position: 'topright' }).addTo(karte);
}
