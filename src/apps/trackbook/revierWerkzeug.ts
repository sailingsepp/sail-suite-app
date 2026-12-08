import L from 'leaflet';
import { karteObjekt } from './karte';
import { kachelZahl, vorladePlan, MAX_KACHELN, brichVorladenAb } from './vorladen';
import { ladeLandImGebiet, istLandJetzt } from '@/data/landKacheln';
import { KUESTENSTREIFEN_KM } from '@/core/hoehen';
import {
  begrenzeAnLand, groesstesRechteck, mitteVon, naechsterPlatz, verkleinereBis, weitImLandAus, zieheEcke,
  type Ort, type Rechteck,
} from '@/core/revierRechteck';
import { escapeHtml } from '@/core/html';
import { aktuelleSprache } from '@/shell/sprache';
import { STRINGS } from './strings';
import { istOnline } from './netz';

export interface RevierWerkzeugAnbindung {

  position(): Ort | null;

  ladeVor(r: Rechteck, melde: (anteil: number) => void): Promise<{ geladen: number; fehlgeschlagen: number } | null>;
}

const ZOOM_UEBERSICHT = 8;
const PANE = 'tbRevier';
const wort = (s: string): string => STRINGS[aktuelleSprache()][s] ?? s;
const passt = (r: Rechteck): boolean => kachelZahl(r) <= MAX_KACHELN;
const grenzen = (r: Rechteck): L.LatLngBoundsExpression => [[r.sued, r.west], [r.nord, r.ost]];

let an: RevierWerkzeugAnbindung | null = null;
let ebene: L.LayerGroup | null = null;
let leiste: HTMLElement | null = null;
let fertige: Rechteck[] = [];
let aktiv = false;
let laedt = false;

let offen: { r: Rechteck; flaeche: L.Rectangle; ecke: L.Marker; mitte: L.Marker } | null = null;
let planLauf = 0;

const weitImLand = weitImLandAus(istLandJetzt, KUESTENSTREIFEN_KM);

export function initRevierWerkzeug(a: RevierWerkzeugAnbindung): void { an = a; }

export function revierWerkzeugAktiv(): boolean { return aktiv; }

export async function oeffneRevierWerkzeug(): Promise<void> {
  const karte = karteObjekt();
  if (!karte || !an || aktiv) return;
  if (!istOnline()) { alert(wort('vorladen.offline')); return; }
  aktiv = true;
  fertige = [];

  if (!karte.getPane(PANE)) { const pane = karte.createPane(PANE); pane.style.zIndex = '650'; }
  ebene = L.layerGroup().addTo(karte);
  const c = karte.getCenter();
  const pos = an.position() ?? { lat: c.lat, lon: c.lng };
  karte.setView([pos.lat, pos.lon], Math.min(karte.getZoom(), ZOOM_UEBERSICHT));
  zeigeLeiste(karte);

  const r0 = groesstesRechteck(pos, passt);
  await ladeLand(r0, 1.5);
  if (!aktiv) return;
  const r1 = begrenzeAnLand(r0, weitImLand);
  setzeOffen(r1);

  karte.fitBounds([[r1.sued, r1.west], [r1.nord, r1.ost]], { padding: [28, 28], maxZoom: ZOOM_UEBERSICHT });
}

export function schliesseRevierWerkzeug(): void {
  if (!aktiv) return;
  aktiv = false;
  if (laedt) brichVorladenAb();
  ebene?.remove();
  ebene = null;
  offen = null;
  leiste?.remove();
  leiste = null;
  karteObjekt()?.dragging.enable();
}

async function ladeLand(r: Rechteck, faktor: number): Promise<void> {
  const m = mitteVon(r);
  const hLat = ((r.nord - r.sued) / 2) * faktor + 0.3, hLon = ((r.ost - r.west) / 2) * faktor + 0.4;
  await ladeLandImGebiet({ swLat: m.lat - hLat, swLon: m.lon - hLon, neLat: m.lat + hLat, neLon: m.lon + hLon }, true).catch(() => false);
}

function zeigeLeiste(karte: L.Map): void {
  leiste = document.createElement('div');
  leiste.className = 'tb-revier-leiste';
  const titel = document.createElement('span');
  titel.textContent = wort('revier.titel');
  const zu = document.createElement('button');
  zu.type = 'button';
  zu.className = 'btn';
  zu.textContent = wort('revier.schliessen');
  zu.addEventListener('click', schliesseRevierWerkzeug);
  leiste.append(titel, zu);
  L.DomEvent.disableClickPropagation(leiste);
  karte.getContainer().append(leiste);
}

function knopfHtml(neu: number | null): string {
  const zahl = neu === null ? '…' : String(neu);
  return `<button type="button" class="tb-revier-knopf" aria-label="${escapeHtml(wort('revier.laden').replace('{n}', zahl))}">`
    + `<span aria-hidden="true">↓</span><small>${escapeHtml(wort('revier.kacheln').replace('{n}', zahl))}</small></button>`;
}

function balkenHtml(anteil: number): string {
  const p = Math.round(Math.max(0, Math.min(1, anteil)) * 100);
  return `<div class="tb-revier-balken" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"`
    + ` aria-label="${escapeHtml(wort('revier.laeuft'))}"><span style="width:${p}%"></span></div>`;
}

const mittenIcon = (html: string, breit = 96) => L.divIcon({ className: 'tb-revier-mitte', html, iconSize: [breit, 44], iconAnchor: [breit / 2, 22] });

function setzeOffen(r: Rechteck): void {
  if (!ebene) return;
  const karte = karteObjekt();
  if (!karte) return;
  const flaeche = L.rectangle(grenzen(r), { className: 'tb-revier-rechteck', interactive: true, weight: 2, pane: PANE }).addTo(ebene);
  const ecke = L.marker([r.nord, r.ost], {
    draggable: true, keyboard: false, autoPanOnFocus: false, zIndexOffset: 1000, pane: PANE,
    icon: L.divIcon({ className: 'tb-revier-ecke', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] }),
    title: wort('revier.ecke'),
  }).addTo(ebene);
  const m = mitteVon(r);
  const mitte = L.marker([m.lat, m.lon], { keyboard: false, zIndexOffset: 1100, pane: PANE, icon: mittenIcon(knopfHtml(null)) }).addTo(ebene);
  offen = { r, flaeche, ecke, mitte };
  ziehbar(flaeche, karte);
  ecke.on('drag', () => {
    if (!offen) return;
    const p = ecke.getLatLng();
    setze(zieheEcke(offen.r, { lat: p.lat, lon: p.lng }, passt), false);
  });
  ecke.on('dragend', () => { if (offen) setze(begrenzeAnLand(offen.r, weitImLand), true); });
  mitte.on('click', () => { void lade(); });
  void zaehle();
}

function setze(r: Rechteck, fertig: boolean): void {
  if (!offen) return;
  offen.r = r;
  offen.flaeche.setBounds(grenzen(r));
  const m = mitteVon(r);
  offen.mitte.setLatLng([m.lat, m.lon]);
  if (fertig) { offen.ecke.setLatLng([r.nord, r.ost]); void zaehle(); }
}

function ziehbar(flaeche: L.Rectangle, karte: L.Map): void {
  const el = flaeche.getElement() as SVGElement | undefined;
  if (!el) return;
  el.style.touchAction = 'none';
  let start: { p: L.LatLng; r: Rechteck } | null = null;
  el.addEventListener('pointerdown', (e) => {
    if (!offen || laedt) return;
    e.stopPropagation();
    karte.dragging.disable();
    start = { p: karte.mouseEventToLatLng(e), r: { ...offen.r } };
    try { el.setPointerCapture(e.pointerId); } catch {  }
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || !offen) return;
    const p = karte.mouseEventToLatLng(e);
    const dLat = p.lat - start.p.lat, dLon = p.lng - start.p.lng;
    setze({ sued: start.r.sued + dLat, nord: start.r.nord + dLat, west: start.r.west + dLon, ost: start.r.ost + dLon }, false);
    offen.ecke.setLatLng([offen.r.nord, offen.r.ost]);
  });
  const ende = () => {
    if (!start) return;
    start = null;
    karte.dragging.enable();
    if (!offen) return;

    void ladeLand(offen.r, 1.5).then(() => {
      if (!offen) return;
      setze(begrenzeAnLand(verkleinereBis(offen.r, passt), weitImLand), true);
    });
  };
  el.addEventListener('pointerup', ende);
  el.addEventListener('pointercancel', ende);
}

async function zaehle(): Promise<void> {
  if (!offen) return;
  const lauf = ++planLauf;
  offen.mitte.setIcon(mittenIcon(knopfHtml(null)));
  const plan = await vorladePlan(offen.r);
  if (lauf !== planLauf || !offen || laedt) return;
  offen.mitte.setIcon(mittenIcon(knopfHtml(plan.neu.length)));
}

async function lade(): Promise<void> {
  if (!offen || laedt || !an) return;
  if (!istOnline()) { alert(wort('vorladen.offline')); return; }
  laedt = true;
  const { r, flaeche, ecke, mitte } = offen;
  ecke.remove();
  flaeche.getElement()?.classList.add('laedt');
  mitte.setIcon(mittenIcon(balkenHtml(0), 120));
  const f = await an.ladeVor(r, (anteil) => mitte.setIcon(mittenIcon(balkenHtml(anteil), 120))).catch(() => null);
  laedt = false;
  if (!aktiv) return;
  mitte.remove();
  flaeche.getElement()?.classList.remove('laedt');
  if (!f) { offen = { r, flaeche, ecke: ecke.addTo(ebene!), mitte: mitte.addTo(ebene!) }; void zaehle(); return; }

  flaeche.getElement()?.classList.add('fertig');
  flaeche.options.interactive = false;
  const el = flaeche.getElement() as SVGElement | undefined;
  if (el) { el.style.pointerEvents = 'none'; el.classList.remove('leaflet-interactive'); }
  fertige.push(r);
  offen = null;
  await ladeLand(r, 3.5);
  if (!aktiv) return;
  const groesse = (m: Ort) => groesstesRechteck(m, passt);
  const naechstes = naechsterPlatz(r, fertige, groesse, weitImLand);
  if (!naechstes) return;
  const neu = begrenzeAnLand(verkleinereBis(naechstes, passt), weitImLand);
  setzeOffen(neu);

  const karte = karteObjekt();
  const beide = L.latLngBounds([[neu.sued, neu.west], [neu.nord, neu.ost]]).extend([[r.sued, r.west], [r.nord, r.ost]]);
  karte?.fitBounds(beide, { padding: [24, 24], maxZoom: karte.getZoom() });
}
