import L from 'leaflet';
import { escapeHtml } from '@/core/html';
import { luftbildAuf } from '@/map/luftbild';
import { kartenStilWahl, kartenwahlAuf } from '@/map/kartenwahl';
import { radarAuf } from '@/map/radar';
import { wetterwerkzeugAuf, type FahrtPunkt, type Wetterwerkzeug } from './wetterwerkzeug';
import { seekarteAuf } from '@/map/seekarte';
import { seekartenNamen } from '@/map/seekartenNamen';
import { einFingerScrollt } from '@/map/einFinger';
import type { Punkt, Grenzwerte } from '@/core/types';
import { uhrLt, kursGrad, nf, hhmm } from '@/core/time';
import { windBarbSVG } from '@/map/barbs';
import { addScaleControl } from '@/map/scale';
import { addGraticule } from '@/map/graticule';
import { pruefeWegpunkt, pruefeStrecke } from '@/data/landcheck';
import type { VerlaufAbschnittBezug } from '@/briefing/profile';
import { addLocationSearch } from './search';
import { addStandortStart } from './standortStart';
import { addVtgEbene } from '@/map/vtg';
import { objektFensterAuf } from '@/map/objektFenster';
import { aktuelleSprache } from '@/shell/sprache';
import { STRINGS } from './strings';
import { kartenmarke, type MarkenArt } from '@/map/kartenmarke';

export interface DunkelMarker {
  beginn: Date;
  ende: Date | null;
  beginnOrt: Punkt;
  endeOrt: Punkt | null;
  vonAnfangAn: boolean;

  strecke: Punkt[];
}

export interface AntriebMarker {
  beginn: Date;
  ende: Date | null;
  beginnOrt: Punkt;
  endeOrt: Punkt | null;
  unterMotor: boolean;

  strecke: Punkt[];
}

export interface SpitzenwertMarker {
  ort: Punkt;

  arten: MarkenArt[];
  text: string;
}

function markeIcon(arten: MarkenArt[]): L.DivIcon {
  const m = kartenmarke(arten);
  return L.divIcon({ className: 'km', html: m.html, iconSize: [m.breite, m.hoehe], iconAnchor: [m.breite / 2, m.hoehe / 2] });
}

export interface KritischMarker {
  strecke: Punkt[];
  punkt: Punkt;
  text: string;
}

export interface RoutenPunkt extends Punkt {
  marker: L.Marker | null;

  halt?: { min: number; text: string } | null;
}

const MARKE_Z_OFFSET = 10_000;

export interface LandMeldung {
  text: string;
  art: 'warnung' | 'info';
}

export interface TrackPunkt {
  lat: number;
  lon: number;
  nm: number;
  time: Date;
  dir: number;
  speed: number;
  gust: number;

  twa: number;

  awa: number;
  aws: number;
  underMotor: boolean;
  beating: boolean;
  gybing: boolean;

  steuerbordbug: boolean;

  hs?: number;
}

const ANKER = '<path d="M12 6.6v13.2M7.6 10.2h8.8M6 14.6c0 3.4 2.7 5.4 6 5.6 3.3-.2 6-2.2 6-5.6" '
  + 'stroke="#0B1E2D" stroke-width="2.1" stroke-linecap="round" fill="none"/>'
  + '<circle cx="12" cy="4.4" r="2.2" stroke="#0B1E2D" stroke-width="2" fill="none"/>';

const FLAGGE = (() => {
  let q = '<path d="M6.6 3.4v17.6" stroke="#0B1E2D" stroke-width="2.1" stroke-linecap="round"/>';
  const x0 = 8.2, y0 = 4.2, c = 3.4;
  for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) {
    if ((r + k) % 2) continue;
    q += `<rect x="${x0 + k * c}" y="${y0 + r * c}" width="${c}" height="${c}" fill="#0B1E2D"/>`;
  }
  q += `<rect x="${x0}" y="${y0}" width="${3 * c}" height="${2 * c}" fill="none" stroke="#0B1E2D" stroke-width="1.4"/>`;
  return q;
})();

function punktIcon(art: 'start' | 'ziel' | 'wp', nummer: number): L.DivIcon {
  const farbe = art === 'start' ? '#3FAE6A' : (art === 'ziel' ? '#E1584B' : '#2DA8A0');
  const gross = art !== 'wp';
  const R = gross ? 15 : 11, S = R * 2 + 6;
  const inhalt = art === 'start' ? ANKER
    : art === 'ziel' ? FLAGGE
      : `<text x="12" y="16.4" text-anchor="middle" font-size="12" font-weight="700"
                    font-family="-apple-system,sans-serif" fill="#0B1E2D">${nummer}</text>`;
  const html =
    `<svg width="${S}" height="${S}" viewBox="${-S / 2} ${-S / 2} ${S} ${S}">`
    + `<circle r="${R + 1.5}" fill="#0B1E2D" opacity=".55"/>`
    + `<circle r="${R}" fill="${farbe}" stroke="#0B1E2D" stroke-width="2"/>`
    + `<g transform="scale(${(R * 1.9) / 24}) translate(-12,-12)">${inhalt}</g>`
    + `</svg>`;
  return L.divIcon({ className: 'pt-icon', html, iconSize: [S, S], iconAnchor: [S / 2, S / 2] });
}

export class RouteMap {
  readonly map: L.Map;
  route: RoutenPunkt[] = [];
  private routeLine: L.Polyline | null = null;

  private alternativLine: L.Polyline | null = null;
  private barbLayer: L.LayerGroup;
  private nachtLayer: L.LayerGroup;
  private antriebLayer: L.LayerGroup;
  private spitzenLayer: L.LayerGroup;
  private kritischLayer: L.LayerGroup;
  private lastTrack: TrackPunkt[] | null = null;
  private lastLimits: Grenzwerte | null = null;

  private lastAbschnitte: VerlaufAbschnittBezug[] | null = null;
  private onChange: () => void;
  private onWarnung: (meldungen: LandMeldung[]) => void;

  private landCheckToken = 0;

  private landLauf: Promise<void> = Promise.resolve();

  private landSperreText: string | null = null;

  private wetter: Wetterwerkzeug;

  private routeSchluessel = '';

  constructor(containerId: string, onChange: () => void, onWarnung: (meldungen: LandMeldung[]) => void) {
    this.onChange = onChange;
    this.onWarnung = onWarnung;
    this.map = L.map(containerId, { zoomControl: true }).setView([44.0, 14.5], 8);

    einFingerScrollt(this.map);

    if (document.readyState === 'complete') requestAnimationFrame(() => this.map.invalidateSize());
    else window.addEventListener('load', () => this.map.invalidateSize());
    this.barbLayer = L.layerGroup().addTo(this.map);

    this.antriebLayer = L.layerGroup().addTo(this.map);
    this.spitzenLayer = L.layerGroup().addTo(this.map);
    this.kritischLayer = L.layerGroup().addTo(this.map);
    this.nachtLayer = L.layerGroup().addTo(this.map);

    const kartenwahl = kartenStilWahl('sail-suite:cc-kartenstil');
    const seekarte = seekarteAuf(this.map, () => navigator.onLine, undefined, kartenwahl.stil);
    kartenwahl.beiWechsel(() => seekarte.neuZeichnen());
    seekartenNamen(this.map, seekarte, { netz: () => navigator.onLine });

    if (!this.map.getPane('ccSeezeichen')) this.map.createPane('ccSeezeichen').style.zIndex = '250';
    L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      maxZoom: 19, crossOrigin: 'anonymous', attribution: '&copy; OpenSeaMap', pane: 'ccSeezeichen',
    }).addTo(this.map);

    const luftbild = luftbildAuf(this.map, { speicher: 'sail-suite:cc-luftbild', nennungsFeld: true });

    kartenwahlAuf(this.map, kartenwahl, luftbild, 'cc-luftbild-knopf');

    const radar = radarAuf(this.map, { pane: 'ccRadar', zIndex: 230, speicher: 'sail-suite:cc-radar', feld: true });
    this.wetter = wetterwerkzeugAuf(this.map, radar, () => this.route.map((p) => ({ lat: p.lat, lon: p.lon })), 'cc-luftbild-knopf');

    addLocationSearch(this.map, [
      { text: () => STRINGS[aktuelleSprache()]['search.start'] ?? 'Start', tun: (h) => this.setzeStart(h.lat, h.lon) },
      { text: () => STRINGS[aktuelleSprache()]['search.ziel'] ?? 'Ziel', aus: () => this.route.length === 0, tun: (h) => this.setzeZiel(h.lat, h.lon) },
    ]);
    addScaleControl(this.map);
    addGraticule(this.map);

    addVtgEbene(this.map);

    addStandortStart(this.map, (lat, lon) => this.setzeStart(lat, lon));

    const setze = (p: { lat: number; lon: number }): void => {
      const neu: RoutenPunkt = { lat: p.lat, lon: p.lon, marker: null };
      this.route.push(neu);
      this.redrawPoints();
      void this.pruefeRoute({ punkt: neu, vorher: null });
    };

    const objekte = objektFensterAuf(this.map, {
      aktion: { text: () => (aktuelleSprache() === 'de' ? 'Wegpunkt hier' : 'Waypoint here'), beimKlick: setze },
    });
    this.map.on('click', (e: L.LeafletMouseEvent) => {
      void objekte.tipp(e).then((offen) => { if (!offen) setze({ lat: e.latlng.lat, lon: e.latlng.lng }); });
    });
    this.map.on('zoomend', () => this.drawBarbs());
  }

  setzeStart(lat: number, lon: number): void {
    let start = this.route[0];
    const vorher = start ? { lat: start.lat, lon: start.lon } : null;
    if (start) { start.lat = lat; start.lon = lon; }
    else { start = { lat, lon, marker: null }; this.route.push(start); }
    this.redrawPoints();
    this.map.setView([lat, lon], Math.max(this.map.getZoom(), 13));
    void this.pruefeRoute({ punkt: start, vorher });
  }

  setzeZiel(lat: number, lon: number): void {
    if (this.route.length === 0) return;
    let ziel: RoutenPunkt;
    let vorher: { lat: number; lon: number } | null = null;
    if (this.route.length === 1) { ziel = { lat, lon, marker: null }; this.route.push(ziel); }
    else {
      ziel = this.route[this.route.length - 1]!;
      vorher = { lat: ziel.lat, lon: ziel.lon };
      ziel.lat = lat; ziel.lon = lon;
    }
    this.redrawPoints();
    this.map.fitBounds(L.latLngBounds(this.route.map((p) => [p.lat, p.lon] as [number, number])), { padding: [30, 30], maxZoom: 13 });
    void this.pruefeRoute({ punkt: ziel, vorher });
  }

  undo(): void {
    const weg = this.route.pop();
    if (weg?.marker) this.map.removeLayer(weg.marker);
    this.redrawPoints();
    void this.pruefeRoute();
  }

  reset(): void {
    this.route.forEach((p) => { if (p.marker) this.map.removeLayer(p.marker); });
    this.route = [];
    if (this.routeLine) { this.map.removeLayer(this.routeLine); this.routeLine = null; }
    this.lastTrack = null;
    this.barbLayer.clearLayers();
    this.antriebLayer.clearLayers();
    this.spitzenLayer.clearLayers();
    this.kritischLayer.clearLayers();
    this.nachtLayer.clearLayers();
    this.redrawPoints();
    void this.pruefeRoute();
  }

  setWetterFahrt(fahrt: FahrtPunkt[] | null): void {
    this.wetter.setzeFahrt(fahrt);
  }

  redrawPoints(): void {

    const schluessel = this.route.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(';');
    if (schluessel !== this.routeSchluessel) {
      this.routeSchluessel = schluessel;
      this.wetter?.setzeFahrt(null);
    }
    this.route.forEach((p, i) => {
      if (p.marker) this.map.removeLayer(p.marker);
      const istStart = i === 0;
      const istZiel = i === this.route.length - 1 && this.route.length > 1;
      const art = istStart ? 'start' : (istZiel ? 'ziel' : 'wp');
      const en = aktuelleSprache() === 'en';

      const halt = !istStart && !istZiel && p.halt ? ` · ${p.halt.text ? `${p.halt.text}, ` : ''}${p.halt.min} min` : '';
      const name = (istStart ? 'Start' : (istZiel ? (en ? 'Destination' : 'Ziel') : (en ? 'Waypoint ' : 'Wegpunkt ') + i)) + halt;

      p.marker = L.marker([p.lat, p.lon], { icon: punktIcon(art, i), keyboard: false, draggable: true })
        .addTo(this.map).bindTooltip(escapeHtml(name), { direction: 'top', offset: [0, -16] });
      p.marker.on('dragend', () => {
        const pos = p.marker!.getLatLng();
        const vorher = { lat: p.lat, lon: p.lon };
        p.lat = pos.lat; p.lon = pos.lng;
        this.redrawPoints();
        void this.pruefeRoute({ punkt: p, vorher });
      });
    });
    this.onChange();
  }

  private pruefeRoute(neu?: { punkt: RoutenPunkt; vorher: { lat: number; lon: number } | null }, vorab: LandMeldung[] = []): Promise<void> {
    const lauf = this.pruefeRouteJetzt(neu, vorab);
    this.landLauf = lauf;
    return lauf;
  }

  async landSperre(): Promise<string | null> {
    let lauf: Promise<void>;
    do { lauf = this.landLauf; await lauf; } while (lauf !== this.landLauf);
    return this.route.length ? this.landSperreText : null;
  }

  private async pruefeRouteJetzt(neu: { punkt: RoutenPunkt; vorher: { lat: number; lon: number } | null } | undefined, vorab: LandMeldung[]): Promise<void> {
    const token = ++this.landCheckToken;
    if (this.route.length === 0) { this.landSperreText = null; this.onWarnung(vorab); return; }
    const en = aktuelleSprache() === 'en';
    const wegpunktName = (i: number, istStart: boolean, istZiel: boolean): string =>
      istStart ? 'Start' : (istZiel ? (en ? 'Destination' : 'Ziel') : (en ? 'Waypoint ' : 'Wegpunkt ') + i);

    this.onWarnung([{ text: en ? 'Land/water check running …' : 'Land-/Wasser-Prüfung läuft …', art: 'info' }]);

    const wegpunktPruefungen = await Promise.all(this.route.map((p) => pruefeWegpunkt(p)));
    if (token !== this.landCheckToken) return;

    if (wegpunktPruefungen.every((pr) => !pr.geprueft)) {
      this.landSperreText = en
        ? 'The land/water check could not run: no calculation without it. Please try again in a minute.'
        : 'Die Land-/Wasser-Prüfung konnte nicht durchgeführt werden: Ohne sie wird nicht gerechnet. Bitte in einer Minute erneut versuchen.';
      this.onWarnung([...vorab, {
        art: 'warnung',
        text: en
          ? '<b>The land/water check could not run</b>. The own chart does not cover these points and the '
            + 'coastline data (OpenStreetMap) is currently unavailable. No calculation until the points are checked.'
          : '<b>Die Land-/Wasser-Prüfung konnte nicht durchgeführt werden</b>. Die eigene Seekarte deckt diese '
            + 'Punkte nicht, und die Küstenlinien-Daten (OpenStreetMap) sind gerade nicht abrufbar. Gerechnet wird erst, '
            + 'wenn die Punkte geprüft sind.',
      }]);
      return;
    }

    const warnungen: LandMeldung[] = [...vorab];
    let verschoben = false;
    const anLand: string[] = [];

    const zurueck = neu && wegpunktPruefungen.findIndex((pr, i) => pr.aufLand && !pr.korrektur && this.route[i] === neu.punkt);
    if (neu && zurueck !== undefined && zurueck >= 0) {
      const istStart = zurueck === 0, istZiel = zurueck === this.route.length - 1 && this.route.length > 1;
      const name = wegpunktName(zurueck, istStart, istZiel);
      if (neu.vorher) { neu.punkt.lat = neu.vorher.lat; neu.punkt.lon = neu.vorher.lon; }
      else { if (neu.punkt.marker) this.map.removeLayer(neu.punkt.marker); this.route.splice(zurueck, 1); }
      this.redrawPoints();
      const text = neu.vorher
        ? (en ? `${name} would be on land: moved back.` : `${name} läge an Land: zurückgesetzt.`)
        : (en ? 'The point is on land and was not set.' : 'Der Punkt liegt an Land und wurde nicht gesetzt.');
      return this.pruefeRouteJetzt(undefined, [...vorab, { text, art: 'warnung' }]);
    }
    wegpunktPruefungen.forEach((pr, i) => {
      if (!pr.aufLand) return;
      const istStart = i === 0, istZiel = i === this.route.length - 1 && this.route.length > 1;
      const name = wegpunktName(i, istStart, istZiel);
      if (pr.korrektur) {
        this.route[i]!.lat = pr.korrektur.lat;
        this.route[i]!.lon = pr.korrektur.lon;
        verschoben = true;
        warnungen.push({
          text: en ? `${name} was on land, moved to the nearest water point.` : `${name} lag an Land, auf die nächste Wasserstelle verschoben.`,
          art: 'warnung',
        });
      } else {
        anLand.push(name);
        warnungen.push({ text: en ? `${name} is on land: please move it. No calculation until then.` : `${name} liegt an Land: bitte verschieben. Bis dahin wird nicht gerechnet.`, art: 'warnung' });
      }
    });
    if (verschoben) this.redrawPoints();

    if (this.route.length >= 2) {
      const strecken = this.route.slice(0, -1);
      const segmentPruefungen = await Promise.all(
        strecken.map((p, i) => pruefeStrecke(p, this.route[i + 1]!)),
      );
      if (token !== this.landCheckToken) return;

      const querend = segmentPruefungen.reduce<string[]>((acc, quertLand, i) => {
        if (!quertLand) return acc;
        const istStart = i === 0, istZiel = i + 1 === this.route.length - 1 && this.route.length > 1;
        acc.push(`${wegpunktName(i, istStart, false)}–${wegpunktName(i + 1, false, istZiel)}`);
        return acc;
      }, []);
      if (querend.length) {
        const alle = querend.length === segmentPruefungen.length;
        const und = en ? ' and ' : ' und ';
        const liste = querend.length > 1 ? querend.slice(0, -1).join(', ') + und + querend[querend.length - 1] : querend[0]!;
        const wer = alle
          ? (en ? 'The route crosses' : 'Die Strecke quert')
          : (en ? `${querend.length > 1 ? 'Legs' : 'Leg'} ${liste} ${querend.length > 1 ? 'cross' : 'crosses'}`
            : `${querend.length > 1 ? 'Die Abschnitte' : 'Der Abschnitt'} ${liste} ${querend.length > 1 ? 'queren' : 'quert'}`);
        warnungen.push({
          text: en
            ? `${wer} land. The calculation routes around it along the coast (coastline only, no depths, shoals or restricted areas).`
            : `${wer} Land. Die Berechnung führt entlang der Küste herum (nur Küstenlinie, ohne Tiefen, Untiefen und Sperrgebiete).`,
          art: 'info',
        });
      }
    }

    const ungeprueft = wegpunktPruefungen.reduce<string[]>((acc, pr, i) => {
      if (pr.geprueft) return acc;
      const istStart = i === 0, istZiel = i === this.route.length - 1 && this.route.length > 1;
      acc.push(wegpunktName(i, istStart, istZiel));
      return acc;
    }, []);
    if (ungeprueft.length) {
      warnungen.push({
        art: 'warnung',
        text: en
          ? `No chart or coastline data was available for ${ungeprueft.join(', ')}: not checked there. No calculation until then.`
          : `Für ${ungeprueft.join(', ')} lagen weder Seekarte noch Küstenlinien-Daten vor: dort nicht geprüft. Bis dahin wird nicht gerechnet.`,
      });
    }

    this.landSperreText = anLand.length
      ? (en ? `${anLand.join(', ')} ${anLand.length > 1 ? 'are' : 'is'} on land. Please move ${anLand.length > 1 ? 'them' : 'it'} into the water.`
        : `${anLand.join(', ')} ${anLand.length > 1 ? 'liegen' : 'liegt'} an Land. Bitte ins Wasser verschieben.`)
      : ungeprueft.length
        ? (en ? `${ungeprueft.join(', ')} could not be checked for land: no calculation without it. Please try again in a minute.`
          : `${ungeprueft.join(', ')}: Land-/Wasser-Prüfung nicht möglich, ohne sie wird nicht gerechnet. Bitte in einer Minute erneut versuchen.`)
        : null;
    this.onWarnung(warnungen);
  }

  drawRoute(waypoints: Punkt[]): void {
    if (this.routeLine) this.map.removeLayer(this.routeLine);
    this.setAlternative(null);
    this.barbLayer.clearLayers();
    this.routeLine = L.polyline(waypoints.map((p) => [p.lat, p.lon]), { color: '#F2A93B', weight: 3, opacity: .9 }).addTo(this.map);
    this.map.fitBounds(this.routeLine.getBounds(), { padding: [30, 30] });
  }

  setAlternative(punkte: Punkt[] | null): void {
    if (this.alternativLine) { this.map.removeLayer(this.alternativLine); this.alternativLine = null; }
    if (!punkte || punkte.length < 2) return;
    this.alternativLine = L.polyline(punkte.map((p) => [p.lat, p.lon]), {
      color: '#2DA8A0', weight: 3, opacity: 0.9, dashArray: '8 7', interactive: false,
    }).addTo(this.map);
  }

  setRoute(points: (Punkt & { halt?: RoutenPunkt['halt'] })[]): void {
    this.route.forEach((p) => { if (p.marker) this.map.removeLayer(p.marker); });
    this.route = points.map((p) => ({ lat: p.lat, lon: p.lon, marker: null, ...(p.halt !== undefined ? { halt: p.halt } : {}) }));
    this.redrawPoints();
    void this.pruefeRoute();
    if (this.route.length) {
      const bounds = L.latLngBounds(this.route.map((p): [number, number] => [p.lat, p.lon]));
      this.map.fitBounds(bounds, { padding: [30, 30] });
    }
  }

  private barbSize(): number {
    const z = this.map.getZoom();
    const zoomF = Math.max(0.9, Math.min(1.7, 1 + (z - 9) * 0.11));
    const mobil = window.innerWidth < 700 ? 1.25 : 1;
    return Math.round(64 * zoomF * mobil);
  }

  setTrack(track: TrackPunkt[], limits: Grenzwerte, abschnitte: VerlaufAbschnittBezug[] | null = null): void {
    this.lastTrack = track;
    this.lastLimits = limits;
    this.lastAbschnitte = abschnitte;
    this.drawBarbs();
  }

  setDunkelphasen(phasen: DunkelMarker[]): void {
    this.nachtLayer.clearLayers();
    const en = aktuelleSprache() === 'en';
    for (const p of phasen) {
      if (p.strecke.length > 1) {
        L.polyline(p.strecke.map((q) => [q.lat, q.lon] as [number, number]), {
          color: '#0B1B33', weight: 7, opacity: 0.55, interactive: false,
        }).addTo(this.nachtLayer);
      }
      const marke = (ort: Punkt, art: MarkenArt, text: string) => {
        L.marker([ort.lat, ort.lon], {
          icon: markeIcon([art]),
          interactive: true, keyboard: false, zIndexOffset: MARKE_Z_OFFSET,
        }).bindTooltip(text, { direction: 'top', offset: [0, -10] }).addTo(this.nachtLayer);
      };
      if (!p.vonAnfangAn) {
        marke(p.beginnOrt, 'dunkel', en ? `It gets dark here, ${uhrLt(p.beginn)}` : `Hier wird es dunkel, ${uhrLt(p.beginn)}`);
      }
      if (p.endeOrt && p.ende) {
        marke(p.endeOrt, 'hell', en ? `It gets light here again, ${uhrLt(p.ende)}` : `Hier wird es wieder hell, ${uhrLt(p.ende)}`);
      }
    }
  }

  setAntriebsphasen(phasen: AntriebMarker[]): void {
    this.antriebLayer.clearLayers();
    phasen.forEach((p, i) => {
      if (p.strecke.length > 1) {
        L.polyline(p.strecke.map((q) => [q.lat, q.lon] as [number, number]), {

          color: p.unterMotor ? '#7E96A3' : '#3FAE6A', weight: 5, opacity: 0.55, interactive: false,
        }).addTo(this.antriebLayer);
      }
      if (i === 0) return;

      L.marker([p.beginnOrt.lat, p.beginnOrt.lon], {
        icon: markeIcon([p.unterMotor ? 'motor' : 'segel']),
        interactive: true, keyboard: false, zIndexOffset: MARKE_Z_OFFSET,
      }).bindTooltip(aktuelleSprache() === 'en'
        ? `From here under ${p.unterMotor ? 'engine' : 'sail'}: ${uhrLt(p.beginn)}`
        : `Ab hier ${p.unterMotor ? 'unter Maschine' : 'unter Segel'}: ${uhrLt(p.beginn)}`,
        { direction: 'top', offset: [0, -10] }).addTo(this.antriebLayer);
    });
  }

  setSpitzenwerte(marker: SpitzenwertMarker[]): void {
    this.spitzenLayer.clearLayers();
    for (const m of marker) {
      L.marker([m.ort.lat, m.ort.lon], {
        icon: markeIcon(m.arten),
        interactive: true, keyboard: false, zIndexOffset: MARKE_Z_OFFSET,
      }).bindTooltip(m.text, { direction: 'top', offset: [0, -10] }).addTo(this.spitzenLayer);
    }
  }

  setKritisch(abschnitte: KritischMarker[]): void {
    this.kritischLayer.clearLayers();
    for (const a of abschnitte) {
      if (a.strecke.length > 1) {
        L.polyline(a.strecke.map((q) => [q.lat, q.lon] as [number, number]), {
          color: '#E1584B', weight: 9, opacity: 0.85, dashArray: '10 8', lineCap: 'butt', interactive: true,
        }).bindTooltip(a.text, { sticky: true }).addTo(this.kritischLayer);
      }
      L.marker([a.punkt.lat, a.punkt.lon], {
        icon: markeIcon(['kritisch']),
        interactive: true, keyboard: false, zIndexOffset: MARKE_Z_OFFSET + 10,
      }).bindTooltip(a.text, { direction: 'top', offset: [0, -12] }).addTo(this.kritischLayer);
    }
  }

  drawBarbs(): void {
    this.barbLayer.clearLayers();
    if (!this.lastTrack || !this.lastLimits) return;
    const limits = this.lastLimits;
    const px = this.barbSize();
    this.lastTrack.forEach((tp) => {
      const col = tp.gust >= limits.gust ? '#E1584B'
        : (tp.speed >= limits.mean ? '#F2A93B' : '#7FD8D0');

      const rad = tp.dir * Math.PI / 180;
      const schaftZeigtNachUnten = Math.cos(rad) < 0;

      const abstand = 0.22 + 0.10 * Math.abs(Math.sin(rad));
      const labelTop = Math.round(px * (schaftZeigtNachUnten ? 0.5 - abstand : 0.5 + abstand));
      const icon = L.divIcon({
        className: 'barb',
        html: windBarbSVG(tp.dir, tp.speed, tp.lat, col, px)
          + `<div class="barb-lbl" style="top:${labelTop}px; font-size:${Math.max(10, Math.round(px * 0.19))}px">${hhmm(tp.time)}</div>`,
        iconSize: [px, px], iconAnchor: [px / 2, px / 2],
      });

      let abschnitt: string | null = null;
      if (this.lastAbschnitte) {
        for (const a of this.lastAbschnitte) {
          if (a.von.getTime() <= tp.time.getTime()) abschnitt = a.bezeichnung;
        }
      }
      const sprache = aktuelleSprache();
      const kopf = sprache === 'en'
        ? `${uhrLt(tp.time)} · NM ${nf(tp.nm, 1, 'en')}<br>`
          + `Wind ${tp.speed.toFixed(0)} kn from ${kursGrad(tp.dir)} · Gusts ${tp.gust.toFixed(0)} kn`
        : `${uhrLt(tp.time)} · sm ${nf(tp.nm, 1)}<br>`
          + `Wind ${tp.speed.toFixed(0)} kn aus ${kursGrad(tp.dir)} · Böen ${tp.gust.toFixed(0)} kn`;
      L.marker([tp.lat, tp.lon], { icon, interactive: true, keyboard: false })
        .bindTooltip(kopf + (abschnitt ? `<br><i>${abschnitt}</i>` : ''),
          { direction: 'top', offset: [0, -px * 0.35] })
        .addTo(this.barbLayer);
    });
  }
}
