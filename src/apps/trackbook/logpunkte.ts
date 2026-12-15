import L from 'leaflet';
import { karteObjekt, folgeNicht } from './karte';
import { zeigePunkte } from './navkarte';
import { SCHLUESSEL } from '@/shell/speicherschluessel';
import { logpunktAmTipp, logpunkteAus, logpunkteSignatur, type Logpunkt, type LogpunktQuelle } from '@/core/logpunkte';

const PANE = 'tbLogpunkte';

const TREFFER_PX = 22;

const HERVOR_MS = 4000;

export const AUTO_AB_ZOOM = 13;

const STIL: Record<Logpunkt['art'], L.CircleMarkerOptions> = {
  auto: { radius: 2.5, color: '#0B1E2D', weight: 1, fillColor: '#FFFFFF', fillOpacity: 1 },
  hand: { radius: 4, color: '#FFFFFF', weight: 1.5, fillColor: '#0B1E2D', fillOpacity: 1 },
  foto: { radius: 4, color: '#FFFFFF', weight: 1.5, fillColor: '#E0457B', fillOpacity: 1 },
};

let gruppe: L.LayerGroup | null = null;
let punkte: Logpunkt[] = [];
let signatur = '';
let letzteQuelle: readonly LogpunktQuelle[] = [];
let ring: L.CircleMarker | null = null;
let ringTimer = 0;
let hervorId: number | null = null;
let hervorBis = 0;
let stufeSetzen: ((s: 1 | 2 | 3) => void) | null = null;
let zoomGebunden = false;

export function logpunkteAn(): boolean {
  try { return localStorage.getItem(SCHLUESSEL.logpunkteAus) !== '1'; } catch { return true; }
}

export function setzeLogpunkteAn(an: boolean): void {
  try { if (an) localStorage.removeItem(SCHLUESSEL.logpunkteAus); else localStorage.setItem(SCHLUESSEL.logpunkteAus, '1'); } catch {  }
  signatur = '';
  zeichneLogpunkte(letzteQuelle);
}

export function verbindeSchublade(setze: (s: 1 | 2 | 3) => void): void { stufeSetzen = setze; }

export function zeichneLogpunkte(eintraege: readonly LogpunktQuelle[]): void {
  letzteQuelle = eintraege;
  const k = karteObjekt();
  if (!k) return;
  if (!zoomGebunden) {
    zoomGebunden = true;

    k.on('zoomend', () => zeichneLogpunkte(letzteQuelle));
  }
  const mitAuto = k.getZoom() >= AUTO_AB_ZOOM;
  const neu = logpunkteAn() ? logpunkteAus(eintraege).filter((p) => mitAuto || p.art !== 'auto') : [];
  const sig = logpunkteSignatur(neu);
  if (sig === signatur && gruppe) return;
  signatur = sig;
  punkte = neu;
  if (!k.getPane(PANE)) k.createPane(PANE).style.zIndex = '405';
  if (!gruppe) gruppe = L.layerGroup().addTo(k);
  gruppe.clearLayers();

  for (const art of ['auto', 'hand', 'foto'] as const) {
    for (const p of neu) {
      if (p.art !== art) continue;
      L.circleMarker([p.lat, p.lon], { ...STIL[art], pane: PANE, interactive: false, className: `tb-logpunkt tb-logpunkt-${art}` }).addTo(gruppe);
    }
  }
}

export function logpunktAm(k: L.Map, ll: L.LatLng): Logpunkt | null {
  if (!punkte.length) return null;
  const tipp = k.latLngToContainerPoint(ll);
  return logpunktAmTipp(punkte, tipp, (p) => k.latLngToContainerPoint([p.lat, p.lon]), TREFFER_PX);
}

export function eintragHervorgehoben(id: number | undefined): boolean {
  return id !== undefined && id === hervorId && Date.now() < hervorBis;
}

export function springeZuEintrag(id: number): void {
  hervorId = id;
  hervorBis = Date.now() + HERVOR_MS;
  stufeSetzen?.(3);
  const zeige = (): void => {
    const li = document.querySelector<HTMLElement>(`#tb-eintraege li[data-eintrag="${id}"]`);
    if (!li) return;
    li.classList.add('tb-log-hervor');
    li.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  requestAnimationFrame(zeige);
  window.setTimeout(zeige, 260);
}

export function zeigeEintragAufKarte(e: { lat: number | null; lon: number | null }): void {
  const k = karteObjekt();
  if (!k || e.lat === null || e.lon === null) return;
  const p = { lat: e.lat, lon: e.lon };
  stufeSetzen?.(1);

  folgeNicht();
  zeigePunkte([p]);

  window.setTimeout(() => zeigePunkte([p]), 260);
  if (!k.getPane(PANE)) k.createPane(PANE).style.zIndex = '405';
  ring?.remove();
  window.clearTimeout(ringTimer);
  ring = L.circleMarker([p.lat, p.lon], {
    radius: 11, color: '#F2A93B', weight: 3, fill: false, pane: PANE, interactive: false, className: 'tb-logpunkt-ring',
  }).addTo(k);
  ringTimer = window.setTimeout(() => { ring?.remove(); ring = null; }, HERVOR_MS);
}
