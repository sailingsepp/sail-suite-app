import L from 'leaflet';
import { aktuelleSprache, aufSprachwechsel } from '@/shell/sprache';
import { icon } from '@/shell/icons';
import type { Punkt } from '@/core/types';
import type { RadarEbene } from '@/map/radar';
import { wetterPanel, wetterkarteAus, wetterkarteNeu, wetterkarteOffen, type WetterAnbindung } from '@/map/wetterkarte';
import { ABLAGE_TAGESPLANUNG } from '@/data/wetterkarte';
import { fahrtUm, type FahrtPunkt } from '@/core/wetterkarte';

export type { FahrtPunkt };

const TEXT = {
  de: { wetter: 'Wetter', karte: 'Wetterkarte', wx: 'WX', wxLang: 'WX: Regenradar auf der Karte', zu: 'Wetterkarte schließen', fehlt: 'Regenradar nicht verfügbar' },
  en: { wetter: 'Weather', karte: 'Weather map', wx: 'WX', wxLang: 'WX: rain radar on the map', zu: 'Close weather map', fehlt: 'Rain radar unavailable' },
} as const;
const sprache = (): 'de' | 'en' => (aktuelleSprache() === 'en' ? 'en' : 'de');
const t = () => TEXT[sprache()];

const PLANFAHRT_KN = 5;

export interface Wetterwerkzeug {

  setzeFahrt(fahrt: FahrtPunkt[] | null): void;
}

export function wetterwerkzeugAuf(karte: L.Map, radar: RadarEbene, route: () => Punkt[], klasse: string): Wetterwerkzeug {
  let fahrt: FahrtPunkt[] | null = null;
  const huelle = L.DomUtil.create('div', 'kartenwahl cc-wetter');
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = `kartenwahl-knopf ${klasse}`;
  knopf.innerHTML = icon('wind');
  knopf.setAttribute('aria-expanded', 'false');
  const liste = document.createElement('div');
  liste.className = 'kartenwahl-liste';
  liste.hidden = true;
  liste.setAttribute('role', 'group');
  huelle.append(knopf, liste);

  const panel = document.createElement('section');
  panel.className = 'cc-wk-panel';
  panel.hidden = true;
  panel.innerHTML = '<div class="cc-wk-kopf"><h3 class="cc-wk-titel" id="cc-wk-titel"></h3>'
    + `<button type="button" class="cc-wk-zu">✕</button></div><div class="cc-wk-inhalt"></div>`;
  panel.setAttribute('aria-labelledby', 'cc-wk-titel');
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
  const titel = panel.querySelector<HTMLElement>('.cc-wk-titel')!;
  const zu = panel.querySelector<HTMLButtonElement>('.cc-wk-zu')!;
  const inhalt = panel.querySelector<HTMLElement>('.cc-wk-inhalt')!;
  const klein = typeof matchMedia === 'function' ? matchMedia('(max-width: 899px), (max-height: 600px)') : null;

  const NIEDRIG_PX = 520;
  const platziere = (vorher?: number) => {
    const c = karte.getContainer();
    const rechner = !klein?.matches;

    const kartenH = vorher ?? c.clientHeight;
    const unten = !rechner || kartenH < NIEDRIG_PX;
    const halten = rechner && unten && !panel.hidden;
    const minH = halten ? (c.style.minHeight || `${Math.max(320, Math.round(kartenH))}px`) : '';
    let geaendert = c.style.minHeight !== minH;
    c.style.minHeight = minH;
    c.parentElement?.classList.toggle('cc-wk-rollen', halten);
    const war = panel.classList.contains('unten') && panel.previousElementSibling === c;
    const warOben = !panel.classList.contains('unten') && panel.parentElement === c;
    if (!(unten ? war : warOben)) {
      panel.classList.toggle('unten', unten);
      if (unten) { if (panel.previousElementSibling !== c) c.after(panel); } else if (panel.parentElement !== c) c.appendChild(panel);
      geaendert = true;
    }
    if (geaendert) karte.invalidateSize();
  };
  platziere();
  klein?.addEventListener('change', () => { platziere(); platz(); });

  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { platziere(); platz(); }).observe(karte.getContainer());

  const platz = () => {
    const c = karte.getContainer();
    const breit = !panel.hidden && panel.parentElement === c && panel.offsetWidth > c.clientWidth * 0.6;
    c.style.setProperty('--cc-wk-hoehe', breit ? `${panel.offsetHeight + 8}px` : '0px');
    c.classList.toggle('cc-wk-offen', !panel.hidden);
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(platz).observe(panel);

  const anbindung: WetterAnbindung = {
    karte: () => karte,
    pane: 'ccWetter',
    namenPane: 'ccWkNamen',
    merker: 'sail-suite:cc-wetter',
    ablage: ABLAGE_TAGESPLANUNG,
    art: 'planung',
    boot: () => null,
    rest: () => {
      const r = fahrt && fahrt.length >= 2 ? fahrt : route();
      return r.length ? r.map((p) => ({ lat: p.lat, lon: p.lon })) : null;
    },
    fahrtKn: () => PLANFAHRT_KN,
    online: () => navigator.onLine,
    sprache,
    zeige: (punkte) => {
      if (!punkte.length) return;
      const r = panel.hidden ? null : panel.getBoundingClientRect();
      const kr = karte.getContainer().getBoundingClientRect();

      const breit = !!r && r.width > kr.width * 0.6;
      const unten = r && breit ? Math.max(0, kr.bottom - r.top) : 0;
      const rechts = r && !breit ? Math.max(0, kr.right - r.left) : 0;
      karte.fitBounds(L.latLngBounds(punkte.map((p) => [p.lat, p.lon] as [number, number])), {
        paddingTopLeft: L.point(30, 30), paddingBottomRight: L.point(30 + rechts, 30 + unten), maxZoom: 11,
      });
    },
    panel: () => panel,
    titel: (text) => { titel.textContent = text; },
    ab: () => (fahrt?.[0]?.t ?? Date.now()),
    yachtUm: (zeit) => (fahrt ? fahrtUm(fahrt, zeit) : null),
  };

  const zeichneListe = () => {
    const tx = t();
    knopf.title = tx.wetter;
    knopf.setAttribute('aria-label', tx.wetter);
    liste.setAttribute('aria-label', tx.wetter);
    knopf.classList.toggle('an', !panel.hidden || radar.an());
    const stand = radar.stand();
    const wx = radar.an();
    const offen = !panel.hidden;
    liste.innerHTML = `<button type="button" class="kartenwahl-eintrag${offen ? ' an' : ''}" data-wahl="karte" aria-pressed="${offen}">`
      + `${icon('wind')}<span>${tx.karte}</span></button>`
      + `<button type="button" class="kartenwahl-eintrag${wx ? ' an' : ''}" data-wahl="wx" aria-pressed="${wx}" data-stand="${stand === 'offline' ? 'fehlt' : stand}"`
      + ` aria-label="${tx.wxLang}" title="${stand === 'fehlt' || stand === 'offline' ? tx.fehlt : tx.wxLang}">${icon('radar')}<span>${tx.wx}</span></button>`;
    zu.setAttribute('aria-label', tx.zu);
    zu.title = tx.zu;
  };
  const ecke = (): HTMLElement | null => huelle.closest('.leaflet-top');
  const schliesseListe = (fokus = false) => {
    if (liste.hidden) return;
    liste.hidden = true;
    const e = ecke();
    if (e) e.style.zIndex = '';
    knopf.setAttribute('aria-expanded', 'false');
    if (fokus) knopf.focus();
  };
  const oeffnePanel = () => {
    const vorher = karte.getContainer().clientHeight;
    panel.hidden = false;
    platziere(vorher);
    wetterPanel(inhalt, anbindung);
    platz();
    zeichneListe();
  };
  const schliessePanel = (fokus = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    wetterkarteAus();
    platziere();
    platz();
    zeichneListe();
    if (fokus) knopf.focus();
  };
  knopf.addEventListener('click', () => {
    if (!liste.hidden) { schliesseListe(); return; }
    zeichneListe();
    liste.hidden = false;
    const e = ecke();
    if (e) e.style.zIndex = '1100';
    knopf.setAttribute('aria-expanded', 'true');
    (liste.querySelector('button') as HTMLElement | null)?.focus();
  });

  liste.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const b = (ev.target as Element).closest<HTMLElement>('[data-wahl]');
    if (!b) return;
    const wahl = b.dataset['wahl'];
    schliesseListe(true);
    if (wahl === 'karte') { if (panel.hidden) oeffnePanel(); else schliessePanel(); } else void radar.setze(!radar.an());
  });
  zu.addEventListener('click', () => schliessePanel(true));
  huelle.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') schliesseListe(true); });
  panel.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') schliessePanel(true); });
  document.addEventListener('pointerdown', (ev) => { if (!huelle.contains(ev.target as Node)) schliesseListe(); });
  radar.beiWechsel(zeichneListe);

  aufSprachwechsel(() => { zeichneListe(); if (!panel.hidden) { inhalt.innerHTML = ''; wetterPanel(inhalt, anbindung); } });
  zeichneListe();

  const Steuer = L.Control.extend({
    onAdd: () => {
      L.DomEvent.disableClickPropagation(huelle);
      L.DomEvent.disableScrollPropagation(huelle);
      return huelle;
    },
  });
  new Steuer({ position: 'topright' }).addTo(karte);

  return {
    setzeFahrt(neu) {
      fahrt = neu && neu.length >= 2 ? neu : null;
      if (wetterkarteOffen()) wetterkarteNeu();
    },
  };
}
