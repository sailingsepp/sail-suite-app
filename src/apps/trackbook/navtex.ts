import L from 'leaflet';
import { navtexFuer, navtexRahmen, UMKREIS_SM, type NavQuelle, type NavWarnung, type NavTreffer } from '@/core/navtex';
import { holeNavtex, navtexAusAblage, type NavtexErgebnis } from '@/data/navtex';
import { datumKurz, kursRw, nf, uhrUtc } from '@/core/time';
import { escapeHtml } from '@/core/html';
import { SCHLUESSEL } from '@/shell/speicherschluessel';
import { aktuelleSprache } from '@/shell/sprache';
import { initModal, type ModalHandle } from '@/shell/modal';
import { karteObjekt, folgeNicht } from './karte';
import { zeigePunkte } from './navkarte';
import { istOnline } from './netz';
import { STRINGS } from './strings';

const $ = (id: string) => document.getElementById(id);
const wort = (k: string): string => STRINGS[aktuelleSprache()][k] ?? k;

type Punkt = { lat: number; lon: number };
export interface NavtexAnbindung {
  position: () => Punkt | null;

  route: () => Punkt[];
}
let an: NavtexAnbindung | null = null;
let modal: ModalHandle | null = null;
let abruf = 0;
let letztes: NavtexErgebnis | null = null;

let fokus: string | null = null;

const QUELLE: Record<NavQuelle, string> = { plovput: 'navtex.q.plovput', guardiacostiera: 'navtex.q.guardiacostiera', ihm: 'navtex.q.ihm' };
const QUELL_URL: Record<NavQuelle, string> = {
  plovput: 'https://www.plovput.hr/en/radio-service/navtex-system/navtex-messages?MessageType=Q',
  guardiacostiera: 'https://www.guardiacostiera.gov.it/portale/avvisi-urgenti-ai-naviganti',
  ihm: 'https://armada.defensa.gob.es/ihm/Aplicaciones/Navareas/Index_Navareas_xml_en.html',
};

const zeit = (iso: string): string => {
  const d = new Date(iso);
  return `${datumKurz(d, aktuelleSprache())} ${uhrUtc(d)}`;
};

function eintrag(w: NavWarnung, t: NavTreffer | null): HTMLElement {
  const sprache = aktuelleSprache();
  const d = document.createElement('details');
  d.className = 'tb-navtex-w';
  d.dataset['id'] = w.id;
  const s = document.createElement('summary');
  const titel = document.createElement('b');
  titel.textContent = `${wort(w.quelle === 'ihm' ? 'navtex.navarea' : 'navtex.nr')} ${w.nummer}${w.betreff ? ` · ${w.betreff}` : ''}`;
  const wo = document.createElement('span');
  const teile = [w.gebiet];
  if (t?.abstand === 0) teile.push(wort('navtex.innen'));
  else if (t?.abstand != null) teile.push(`${nf(t.abstand, t.abstand < 10 ? 1 : 0, sprache)} ${wort('navtex.sm')}${t.peilung != null ? ` ${kursRw(t.peilung, sprache)}` : ''}`);
  if (t?.nurRoute) teile.push(wort('navtex.anRoute'));
  wo.textContent = teile.filter(Boolean).join(' · ');
  const wer = document.createElement('span');
  wer.className = 'tb-navtex-quelle';
  const z = [wort(QUELLE[w.quelle])];
  if (w.kennung) z.push(w.kennung);
  if (w.von && w.bis) z.push(`${wort('navtex.aussendung')} ${zeit(w.von)} ${wort('navtex.bis')} ${zeit(w.bis)}`);
  else if (w.gesendet) z.push(`${wort(w.quelle === 'ihm' ? 'navtex.ausgegeben' : 'navtex.gesendet')} ${w.quelle === 'ihm' ? datumKurz(new Date(w.gesendet), sprache) : zeit(w.gesendet)}`);
  wer.textContent = z.join(' · ');
  s.append(titel, wo, wer);
  const pre = document.createElement('pre');
  pre.className = 'tb-navtex-text';
  pre.textContent = w.text;
  d.append(s, pre);
  if (w.punkte.length) {
    const k = document.createElement('button');
    k.type = 'button';
    k.className = 'btn tb-navtex-karte';
    k.textContent = wort('navtex.aufKarte');
    k.addEventListener('click', () => {
      setzeKarte(true);
      schliesse();
      folgeNicht();
      zeigePunkte([...w.punkte, ...w.flaechen.flat()].map(([lat, lon]) => ({ lat, lon })));
    });
    d.appendChild(k);
  }
  return d;
}

function absatz(text: string, klasse = 'tb-hinweis'): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = klasse;
  p.textContent = text;
  return p;
}

function zeichne(inhalt: HTMLElement, e: NavtexErgebnis): void {
  const sprache = aktuelleSprache();
  const pos = an?.position() ?? null;
  const route = an?.route() ?? [];
  const jetzt = Date.now();
  const sel = navtexFuer(e.daten, pos, route, jetzt);
  inhalt.innerHTML = '';

  const stand = absatz(`${wort(e.ausAblage ? 'navtex.standAblage' : 'navtex.stand')} ${datumKurz(new Date(e.zeit), sprache)} ${uhrUtc(e.zeit)}`, 'tb-hinweis tb-navtex-stand');
  inhalt.appendChild(stand);
  if (e.ausAblage && e.teilweise) inhalt.appendChild(absatz(wort('navtex.teilweise'), 'tb-sw-fehlt'));

  const aus = (Object.keys(e.daten.quellen) as NavQuelle[]).filter((q) => !e.daten.quellen[q].ok);
  if (aus.length) inhalt.appendChild(absatz(`${wort('navtex.quelleFehlt')} ${aus.map((q) => wort(QUELLE[q])).join(', ')}`, 'tb-sw-fehlt'));
  if (!pos && !route.length) inhalt.appendChild(absatz(wort('navtex.ohnePosition')));
  const h1 = document.createElement('h3');
  h1.textContent = wort('navtex.nahTitel').replace('{n}', String(UMKREIS_SM));
  inhalt.appendChild(h1);
  if (!sel.nah.length) inhalt.appendChild(absatz(wort('navtex.keine'), ''));
  for (const t of sel.nah) inhalt.appendChild(eintrag(t.warnung, t));
  if (e.daten.fehlend.length) {
    const p = absatz(`${wort('navtex.fehlend')} ${e.daten.fehlend.join(', ')}. `);
    const a = document.createElement('a');
    a.href = QUELL_URL.plovput;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = wort('navtex.fehlendLink');
    p.appendChild(a);
    inhalt.appendChild(p);
  }
  if (sel.ohneOrt.length) {
    const h2 = document.createElement('h3');
    h2.textContent = wort('navtex.ohneOrtTitel');
    inhalt.appendChild(h2);
    for (const w of sel.ohneOrt) inhalt.appendChild(eintrag(w, null));
  }

  const q = document.createElement('p');
  q.className = 'tb-hinweis tb-navtex-quellen';
  q.append(`${wort('navtex.quellen')} `);
  (Object.keys(QUELL_URL) as NavQuelle[]).forEach((k, i) => {
    if (i) q.append(' · ');
    const a = document.createElement('a');
    a.href = QUELL_URL[k];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = wort(QUELLE[k]);
    q.appendChild(a);
  });
  inhalt.appendChild(q);
  if (fokus) {
    const el = inhalt.querySelector<HTMLDetailsElement>(`details[data-id="${CSS.escape(fokus)}"]`);
    if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); }
    fokus = null;
  }
}

async function lade(): Promise<void> {
  const inhalt = $('tb-navtex-inhalt');
  if (!inhalt) return;
  const nr = ++abruf;
  const pos = an?.position() ?? null;
  const rahmen = navtexRahmen(pos, an?.route() ?? []) ?? karteRahmen();
  if (!letztes) { inhalt.innerHTML = ''; inhalt.appendChild(absatz(wort('navtex.laedt'))); }
  const e = rahmen ? await holeNavtex(rahmen) : navtexErgebnisAusAblage();
  if (nr !== abruf) return;
  if (!e) {
    inhalt.innerHTML = '';
    inhalt.appendChild(absatz(wort(istOnline() ? 'navtex.nichtVerfuegbar' : 'navtex.offline'), 'tb-sw-fehlt'));
    return;
  }
  letztes = e;
  zeichne(inhalt, e);
  zeichneEbene();
}

function navtexErgebnisAusAblage(): NavtexErgebnis | null {
  const a = navtexAusAblage();
  return a ? { ...a, ausAblage: true, teilweise: false } : null;
}

function karteRahmen(): [number, number, number, number] | null {
  const k = karteObjekt();
  if (!k) return null;
  const c = k.getCenter();
  return navtexRahmen({ lat: c.lat, lon: c.lng }, []);
}

let ebene: L.LayerGroup | null = null;

const NAVTEX_ALT_MS = 7 * 86_400_000;
const karteAn = (): boolean => localStorage.getItem(SCHLUESSEL.navtexKarte) === '1';

export function navtexKarteAn(): boolean { return karteAn(); }

export function setzeKarte(an_: boolean): void {
  try { localStorage.setItem(SCHLUESSEL.navtexKarte, an_ ? '1' : '0'); } catch {  }
  zeichneKnopf();
  if (an_ && !letztes) { letztes = navtexErgebnisAusAblage(); void aktualisiere(); }
  zeichneEbene();
  beiWechsel?.();
}

let beiWechsel: (() => void) | null = null;

export function navtexBeiWechsel(f: () => void): void { beiWechsel = f; }

function zeichneEbene(): void {
  const k = karteObjekt();
  if (!k) return;
  if (!k.getPane('tbNavtex')) k.createPane('tbNavtex').style.zIndex = '415';
  if (!ebene) ebene = L.layerGroup().addTo(k);
  ebene.clearLayers();
  if (!karteAn() || !letztes) return;
  const jetzt = Date.now();

  const alt = jetzt - letztes.zeit > NAVTEX_ALT_MS;
  const zusatz = alt ? ` · ${wort('navtex.stand')} ${datumKurz(new Date(letztes.zeit), aktuelleSprache())}` : '';
  const klasse = alt ? ' tb-navtex-alt' : '';
  for (const w of letztes.daten.warnungen) {
    if (!w.punkte.length || (w.bis && Date.parse(w.bis) < jetzt)) continue;
    const titel = `${wort(w.quelle === 'ihm' ? 'navtex.navarea' : 'navtex.nr')} ${w.nummer} · ${w.gebiet}${zusatz}`;
    const oeffnen = () => { fokus = w.id; oeffne(); };
    const opt = { pane: 'tbNavtex', bubblingMouseEvents: false, interactive: true } as const;
    for (const ring of w.flaechen) {
      L.polygon(ring.map(([la, lo]) => L.latLng(la, lo)), { ...opt, className: `tb-navtex-flaeche${klasse}`, weight: 2, dashArray: '6 4', fillOpacity: 0.12 })
        .bindTooltip(escapeHtml(titel), { sticky: true }).on('click', oeffnen).addTo(ebene);
    }

    const inFlaeche = new Set(w.flaechen.flat().map((p) => p.join(',')));
    for (const [la, lo] of w.punkte) {
      if (inFlaeche.has(`${la},${lo}`)) continue;
      L.circleMarker([la, lo], { ...opt, className: `tb-navtex-punkt${klasse}`, radius: 6, weight: 2, fillOpacity: 0.5 })
        .bindTooltip(escapeHtml(titel), { sticky: true }).on('click', oeffnen).addTo(ebene);
    }
  }
}

let zuletztGeholt = 0;
async function aktualisiere(): Promise<void> {
  if (!istOnline() || Date.now() - zuletztGeholt < 30 * 60_000) return;
  zuletztGeholt = Date.now();
  const pos = an?.position() ?? null;
  const rahmen = navtexRahmen(pos, an?.route() ?? []) ?? karteRahmen();
  if (!rahmen) return;
  const e = await holeNavtex(rahmen);
  if (e) { letztes = e; zeichneEbene(); }
}

function zeichneKnopf(): void {
  const k = $('btn-navtex-karte');
  if (!k) return;
  const an_ = karteAn();
  k.setAttribute('aria-pressed', String(an_));
  k.textContent = wort(an_ ? 'navtex.karteAus' : 'navtex.karteEin');
}

export function oeffneNavtex(): void { oeffne(); }

function oeffne(): void {
  const el = $('tb-navtex-modal');
  if (!el) return;
  el.removeAttribute('hidden');
  modal?.beimOeffnen();
  zeichneKnopf();
  const inhalt = $('tb-navtex-inhalt');
  if (inhalt && letztes) zeichne(inhalt, letztes);
  void lade();
}

function schliesse(): void {
  abruf++;
  $('tb-navtex-modal')?.setAttribute('hidden', '');
  modal?.beimSchliessen();
}

export function navtexNeuZeichnen(): void {
  zeichneKnopf();
  const inhalt = $('tb-navtex-inhalt');
  if ($('tb-navtex-modal')?.hasAttribute('hidden') === false && inhalt && letztes) zeichne(inhalt, letztes);
  zeichneEbene();
}

export function initNavtex(anbindung: NavtexAnbindung): void {
  an = anbindung;
  const el = $('tb-navtex-modal');
  if (el) modal = initModal(el, schliesse);
  $('btn-navtex-zu')?.addEventListener('click', schliesse);
  $('btn-navtex-karte')?.addEventListener('click', () => setzeKarte(!karteAn()));
  zeichneKnopf();
  if (karteAn()) {
    letztes = navtexErgebnisAusAblage();
    zeichneEbene();
    void aktualisiere();
  }

  setInterval(() => { if (karteAn()) { if (!ebene) zeichneEbene(); void aktualisiere(); } }, 5 * 60_000);
  window.addEventListener('online', () => { if (karteAn()) void aktualisiere(); });
}
