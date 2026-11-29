import L from 'leaflet';
import { aktuelleSprache, aufSprachwechsel } from '@/shell/sprache';
import { STRINGS } from './strings';
import { escapeHtml } from '@/core/html';
import { nf } from '@/core/time';
import { boxUm } from '@/core/landumfahrung';
import { naechsteHaefen } from '@/core/nothafen';
import { sucheOrtsvorschlaege, type OrtsVorschlag } from '@/data/ortssuche';
import { ladeSeekartenObjekte, namenJetzt } from '@/data/seekartenObjekte';
import './search.css';

export interface SuchAktion {

  text: () => string;

  aus?: () => boolean;
  tun: (h: { name: string; lat: number; lon: number; land: string | null }) => void;
}

const MIN_ZEICHEN = 3;
const DEBOUNCE_MS = 400;

const UMKREIS_SM = 6;
const ANZAHL = 10;

interface Hafen { name: string; lat: number; lon: number; sm: number }

export function addLocationSearch(map: L.Map, aktionen: readonly SuchAktion[] = []): void {
  const marken = L.layerGroup().addTo(map);
  const SearchControl = L.Control.extend({
    onAdd(): HTMLElement {
      const container = L.DomUtil.create('div', 'search-control');
      container.innerHTML = `
        <input type="text" inputmode="search" class="search-input" placeholder="" aria-label="" autocomplete="off">
        <ul class="search-results" role="listbox" hidden></ul>
      `;

      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);

      const input = container.querySelector<HTMLInputElement>('.search-input')!;
      const list = container.querySelector<HTMLUListElement>('.search-results')!;
      const wort = (k: string) => STRINGS[aktuelleSprache()][k] ?? k;

      function lokalisiere(): void {
        input.placeholder = wort('search.placeholder');
        input.setAttribute('aria-label', wort('search.ariaLabel'));
      }
      lokalisiere();
      aufSprachwechsel(lokalisiere);
      let timer: ReturnType<typeof setTimeout> | null = null;
      let controller: AbortController | null = null;
      let um: OrtsVorschlag | null = null;
      let treffer: Hafen[] = [];
      let gewaehlt: Hafen | null = null;
      let aktiv = -1;

      function schliessen(): void {
        list.hidden = true;
        list.innerHTML = '';
        treffer = [];
        gewaehlt = null;
        aktiv = -1;
      }
      function zeigeText(text: string): void {
        list.innerHTML = `<li class="search-hinweis" role="presentation">${escapeHtml(text)}</li>`;
        list.hidden = false;
      }
      function markiere(h: Hafen): void {
        marken.clearLayers();
        L.marker([h.lat, h.lon], {
          interactive: false, keyboard: false, zIndexOffset: 600,
          icon: L.divIcon({ className: 'search-marke', html: `<span class="search-marke-punkt"></span><span class="search-marke-text">${escapeHtml(h.name)}</span>`, iconSize: [20, 20], iconAnchor: [10, 10] }),
        }).addTo(marken);
      }

      function auswaehlen(h: Hafen): void {
        gewaehlt = h;
        input.value = h.name;
        markiere(h);
        map.setView([h.lat, h.lon], Math.max(map.getZoom(), 13));
        const knopf = (i: number, text: string, aus: boolean) =>
          `<button type="button" class="search-aktion" data-i="${i}"${aus ? ' disabled' : ''}>${escapeHtml(text)}</button>`;
        list.innerHTML = `<li class="search-gewaehlt" role="presentation"><b>${escapeHtml(h.name)}</b>`
          + `<small>${escapeHtml([um?.anzeige, um?.land].filter(Boolean).join(', '))}</small>`
          + `<span class="search-aktionen">${knopf(-1, wort('search.karte'), false)}`
          + aktionen.map((a, i) => knopf(i, a.text(), a.aus?.() ?? false)).join('') + '</span></li>';
        list.hidden = false;
        list.querySelectorAll<HTMLButtonElement>('.search-aktion').forEach((b) => {

          b.addEventListener('mousedown', (e) => {
            e.preventDefault();
            if (b.disabled || !gewaehlt) return;
            const i = Number(b.dataset['i']);
            const ziel = { name: gewaehlt.name, lat: gewaehlt.lat, lon: gewaehlt.lon, land: um?.land ?? null };
            if (i >= 0) { aktionen[i]?.tun(ziel); marken.clearLayers(); }
            schliessen();
            input.blur();
          });
        });
      }

      function render(): void {
        if (!um) { zeigeText(wort('search.keine')); return; }
        if (!treffer.length) {
          zeigeText(wort('search.keineHaefen').replace('{sm}', String(UMKREIS_SM)).replace('{ort}', um.anzeige));
          return;
        }
        const de = aktuelleSprache();
        list.innerHTML = `<li class="search-kopf" role="presentation">${escapeHtml(wort('search.um').replace('{ort}', [um.anzeige, um.land].filter(Boolean).join(', ')))}</li>`
          + treffer.map((t, i) => `<li role="option" data-i="${i}" aria-selected="${i === aktiv}" class="${i === aktiv ? 'active' : ''}">`
            + `${escapeHtml(t.name)} <small>${escapeHtml(`${nf(t.sm, 1, de)} ${de === 'de' ? 'sm' : 'NM'}`)}</small></li>`).join('');
        list.hidden = false;
        list.querySelectorAll<HTMLLIElement>('li[data-i]').forEach((li) => {
          li.addEventListener('mousedown', (e) => { e.preventDefault(); auswaehlen(treffer[Number(li.dataset['i'])]!); });
        });
      }

      async function suchen(query: string): Promise<void> {
        controller?.abort();
        const ab = new AbortController();
        controller = ab;
        if (!navigator.onLine) { zeigeText(wort('search.ohneNetz')); return; }
        zeigeText(wort('search.sucht'));
        try {
          const t = await sucheOrtsvorschlaege(query, ab.signal, 5, aktuelleSprache());
          if (ab.signal.aborted) return;
          um = t[0] ?? null;
          treffer = [];
          if (um) {

            const box = boxUm([um], UMKREIS_SM);
            await ladeSeekartenObjekte(box, navigator.onLine).catch(() => false);
            if (ab.signal.aborted) return;
            treffer = naechsteHaefen(um, namenJetzt(box).map((x) => ({ lat: x[0], lon: x[1], art: x[2], name: x[3] })), ANZAHL, UMKREIS_SM)
              .map((h) => ({ name: h.name, lat: h.lat, lon: h.lon, sm: h.sm }));
          }
          aktiv = -1;
          gewaehlt = null;
          render();
        } catch {
          if (!ab.signal.aborted) zeigeText(wort('search.fehler'));
        }
      }

      input.addEventListener('input', () => {
        if (timer) clearTimeout(timer);
        const query = input.value.trim();
        if (query.length < MIN_ZEICHEN) { controller?.abort(); schliessen(); return; }
        timer = setTimeout(() => void suchen(query), DEBOUNCE_MS);
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { schliessen(); return; }
        if (!treffer.length || gewaehlt) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); aktiv = Math.min(aktiv + 1, treffer.length - 1); render(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); aktiv = Math.max(aktiv - 1, 0); render(); }
        else if (e.key === 'Enter') { e.preventDefault(); if (aktiv >= 0) auswaehlen(treffer[aktiv]!); }
      });

      input.addEventListener('blur', () => {

        setTimeout(() => { if (!gewaehlt) schliessen(); }, 150);
      });

      map.on('click', () => { if (gewaehlt) schliessen(); });
      return container;
    },
  });

  map.addControl(new SearchControl({ position: 'topleft' }));
}
