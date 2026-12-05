import { darfBildSpeichern, bildKennung, aufnahmeZeit, fahrtZurAufnahme } from '@/core/bild';
import { liesExif, exifZeitpunkt, verlaesslicheZeiten } from '@/core/exif';
import { verkleinere } from '@/data/bild';
import {
  speichereBild, holeBild, speicherZustand, alleFahrten, ladeFixe, ladeEintraege, type Bild, type LogEintrag,
} from '@/data/logdb';
import { aktuelleSprache } from '@/shell/sprache';
import { initModal, type ModalHandle } from '@/shell/modal';
import { STRINGS } from './strings';
import { meldeKurz } from './navigation';
import { datumKurz, uhrLt } from '@/core/time';

const $ = (id: string) => document.getElementById(id);
const wort = (schluessel: string): string =>
  STRINGS[aktuelleSprache()][schluessel] ?? schluessel;

const urls = new Map<string, string>();

let fotoGrossModal: ModalHandle | null = null;
function schliesseFotoGross(): void {
  $('tb-foto-gross')?.setAttribute('hidden', '');
  fotoGrossModal?.beimSchliessen();
}

async function bildUrl(id: string): Promise<string | null> {
  const da = urls.get(id);
  if (da) return da;
  const b = await holeBild(id);
  if (!b) return null;
  const url = URL.createObjectURL(b.blob);
  urls.set(id, url);
  return url;
}

export function zeigeVorschau(behaelter: HTMLElement, eintrag: LogEintrag): void {
  const id = eintrag.bild;
  if (!id) return;
  const el = document.createElement('img');
  el.className = 'tb-foto';
  el.loading = 'lazy';
  el.alt = eintrag.text || wort('foto.alt');
  behaelter.appendChild(el);
  void bildUrl(id).then((url) => {
    if (!url) {

      el.remove();
      const hinweis = document.createElement('span');
      hinweis.className = 'tb-hinweis';
      hinweis.textContent = wort('foto.fehlt');
      behaelter.appendChild(hinweis);
      return;
    }
    el.src = url;
    el.addEventListener('click', () => void zeigeGross(id, eintrag));
  });
}

async function zeigeGross(id: string, eintrag: LogEintrag): Promise<void> {
  const modal = $('tb-foto-gross');
  const el = $('tb-foto-gross-bild') as HTMLImageElement | null;
  const zeile = $('tb-foto-gross-text');
  if (!modal || !el) return;
  const url = await bildUrl(id);
  if (!url) return;
  el.src = url;
  el.alt = eintrag.text || wort('foto.alt');
  if (zeile) zeile.textContent = eintrag.text ?? '';
  modal.removeAttribute('hidden');
  fotoGrossModal?.beimOeffnen();
}

let offenerEintrag: LogEintrag | null = null;

export function initFoto(
  fahrtJetzt: () => { id: string; position: { lat: number; lon: number } | null } | null,

  ortZu: (t: number) => { lat: number; lon: number } | null,
  eintragen: (e: LogEintrag) => void,

  textNachtragen: (e: LogEintrag, text: string) => void,
): void {
  const feld = $('in-foto') as HTMLInputElement | null;
  const fotoModalEl = $('tb-foto-modal') as HTMLElement | null;
  const grossModalEl = $('tb-foto-gross') as HTMLElement | null;
  if (grossModalEl) fotoGrossModal = initModal(grossModalEl, schliesseFotoGross);

  $('btn-foto')?.addEventListener('click', () => {

    if (feld) feld.value = '';
    feld?.click();
  });

  const FRISCH_MS = 10 * 60_000;
  feld?.addEventListener('change', () => {
    const dateien = [...(feld.files ?? [])];
    feld.value = '';
    if (!dateien.length) return;
    void (async () => {
      if (dateien.length === 1 && fahrtJetzt()) {
        const zeit = await exifZeit(dateien[0]!);
        const jetzt = Date.now();
        if (zeit === null) { await nimmAuf(dateien[0]!); return; }
        if (zeit <= jetzt + 60_000 && jetzt - zeit <= FRISCH_MS) { await nimmAuf(dateien[0]!, zeit); return; }
      }
      await ausAlbum(dateien);
    })();
  });

  async function nimmAuf(datei: File, exifT?: number): Promise<void> {
    const ziel = fahrtJetzt();
    if (!ziel) return;
    const stand = $('tb-foto-stand');
    const zeigeStand = (text: string, warnung = false) => {
      if (!stand) return;
      stand.textContent = text;
      stand.className = warnung ? 'tb-hinweis warn' : 'tb-hinweis';
    };

    try {
      const { blob, breite, hoehe } = await verkleinere(datei);

      if (exifT !== undefined && await schonImLog(ziel.id, exifT, blob)) {
        meldung(wort('foto.albumNeu').replace('{n}', '0') + ' · ' + wort('foto.albumDoppelt').replace('{n}', '1'), true, 15_000);
        return;
      }
      const speicher = await speicherZustand();
      const platz = darfBildSpeichern(speicher.belegt, speicher.kontingent, blob.size);
      if (!platz.ok) {

        meldung(wort('foto.speicherVoll'), true);
        return;
      }

      const t = exifT ?? aufnahmeZeit(datei.lastModified, Date.now());
      const ort = ortZu(t) ?? ziel.position;
      const bild: Bild = {
        id: bildKennung(t), fahrt: ziel.id, t, blob, breite, hoehe, bytes: blob.size,
      };
      await speichereBild(bild);

      const eintrag: LogEintrag = {
        fahrt: ziel.id, t, art: 'foto',
        lat: ort?.lat ?? null, lon: ort?.lon ?? null,
        bild: bild.id,
      };
      eintragen(eintrag);
      offenerEintrag = eintrag;

      const vorschau = $('tb-foto-vorschau') as HTMLImageElement | null;
      if (vorschau) {
        const url = await bildUrl(bild.id);
        if (url) vorschau.src = url;
      }
      zeigeStand(`${breite} × ${hoehe} · ${Math.round(blob.size / 1024)} kB`,
        platz.lage === 'knapp');
      const textfeld = $('in-foto-text') as HTMLTextAreaElement | null;
      if (textfeld) textfeld.value = '';
      fotoModalEl?.removeAttribute('hidden');
      fotoModal?.beimOeffnen();
    } catch {
      meldung(wort('foto.fehler'), true);
    }
  }

  const schliesse = () => {
    offenerEintrag = null;
    fotoModalEl?.setAttribute('hidden', '');
    fotoModal?.beimSchliessen();
  };
  const fotoModal = fotoModalEl ? initModal(fotoModalEl, schliesse) : null;

  async function exifZeit(datei: File): Promise<number | null> {
    try {
      const exif = liesExif(await datei.slice(0, 256 * 1024).arrayBuffer());
      if (!exif.aufnahme) return null;
      const t = Math.round(exifZeitpunkt(exif.aufnahme, Intl.DateTimeFormat().resolvedOptions().timeZone) / 1000) * 1000;

      return verlaesslicheZeiten([{ t, quelle: exif.aufnahme.quelle }], Date.now())[0] ?? null;
    } catch {
      return null;
    }
  }

  async function ausAlbum(dateien: File[]): Promise<void> {
    const zahl = { neu: 0, ohneZeit: 0, ohneFahrt: 0, doppelt: 0, fehler: 0 };
    let voll = false;
    const fahrten = await alleFahrten();
    const geraeteZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const jetzt = Date.now();
    const laufend = fahrtJetzt()?.id ?? null;
    const fixeJe = new Map<string, Promise<{ t: number; lat: number; lon: number }[]>>();

    const dieserLauf: { fahrt: string; t: number; daten: Uint8Array }[] = [];
    const imLauf = async (fahrt: string, t: number, blob: Blob): Promise<boolean> => {
      const gleich = dieserLauf.filter((x) => x.fahrt === fahrt && x.t === t && x.daten.length === blob.size);
      if (!gleich.length) return false;
      const neu = new Uint8Array(await blob.arrayBuffer());
      return gleich.some((x) => x.daten.every((b, i) => b === neu[i]));
    };

    const andereFahrt = new Map<string, { begonnen: number; beendet: number | null; n: number }>();

    const ohneFahrtZeiten: string[] = [];
    meldung(wort('foto.albumLaeuft').replace('{n}', String(dateien.length)));

    const gelesen = await Promise.all(dateien.map(async (datei) => {
      try { return liesExif(await datei.slice(0, 256 * 1024).arrayBuffer()); } catch { return null; }
    }));

    const zeiten = verlaesslicheZeiten(gelesen.map((e) => (e?.aufnahme
      ? { t: Math.round(exifZeitpunkt(e.aufnahme, geraeteZone) / 1000) * 1000, quelle: e.aufnahme.quelle } : null)), jetzt);
    for (const [k, datei] of dateien.entries()) {
      try {
        const exif = gelesen[k];
        const t = zeiten[k];
        if (!exif?.aufnahme || t === null || t === undefined) { zahl.ohneZeit++; continue; }
        const fahrt = fahrtZurAufnahme(fahrten, t, jetzt);
        if (!fahrt) {
          zahl.ohneFahrt++;
          const a = exif.aufnahme, d = new Date(Date.UTC(a.jahr, a.monat - 1, a.tag, a.stunde, a.minute));
          if (ohneFahrtZeiten.length < 3) ohneFahrtZeiten.push(`${datumKurz(d, aktuelleSprache())} ${uhrLt(d)}`);
          continue;
        }
        const { blob, breite, hoehe } = await verkleinere(datei);
        if (await schonImLog(fahrt.id, t, blob) || await imLauf(fahrt.id, t, blob)) { zahl.doppelt++; continue; }

        const speicher = await speicherZustand();
        if (!darfBildSpeichern(speicher.belegt, speicher.kontingent, blob.size).ok) { voll = true; break; }

        let ort = fahrt.id === laufend ? ortZu(t) : null;
        if (!ort) {
          if (!fixeJe.has(fahrt.id)) fixeJe.set(fahrt.id, ladeFixe(fahrt.id));
          ort = naechsterOrt(await fixeJe.get(fahrt.id)!, t);
        }
        if (!ort && exif.gps) ort = exif.gps;

        const bild: Bild = { id: bildKennung(t), fahrt: fahrt.id, t, blob, breite, hoehe, bytes: blob.size };
        await speichereBild(bild);
        eintragen({ fahrt: fahrt.id, t, art: 'foto', lat: ort?.lat ?? null, lon: ort?.lon ?? null, bild: bild.id });
        dieserLauf.push({ fahrt: fahrt.id, t, daten: new Uint8Array(await blob.arrayBuffer()) });
        zahl.neu++;
        if (fahrt.id !== laufend) {
          const a = andereFahrt.get(fahrt.id) ?? { begonnen: fahrt.begonnen, beendet: fahrt.beendet ?? null, n: 0 };
          a.n++;
          andereFahrt.set(fahrt.id, a);
        }
      } catch {
        zahl.fehler++;
      }
    }
    const teile = [wort('foto.albumNeu').replace('{n}', String(zahl.neu))];
    if (zahl.doppelt) teile.push(wort('foto.albumDoppelt').replace('{n}', String(zahl.doppelt)));
    if (zahl.ohneZeit) teile.push(wort('foto.albumOhneZeit').replace('{n}', String(zahl.ohneZeit)));
    if (zahl.ohneFahrt) {
      teile.push(wort('foto.albumOhneFahrt').replace('{n}', String(zahl.ohneFahrt))
        + ` (${ohneFahrtZeiten.join(', ')}${zahl.ohneFahrt > ohneFahrtZeiten.length ? ' …' : ''})`);
    }
    if (zahl.fehler) teile.push(wort('foto.albumFehler').replace('{n}', String(zahl.fehler)));

    if (andereFahrt.size) {
      const tage = [...andereFahrt.values()].sort((a, b) => a.begonnen - b.begonnen)
        .map((x) => wort('foto.albumTag').replace('{n}', String(x.n)).replace('{tag}', datumKurz(new Date(x.begonnen - new Date(x.begonnen).getTimezoneOffset() * 60_000), aktuelleSprache())));

      const h = new Date(), mitternacht = new Date(h.getFullYear(), h.getMonth(), h.getDate()).getTime();
      const heute = [...andereFahrt.values()].every((x) => x.beendet !== null && x.beendet >= mitternacht);
      teile.push(`${tage.join(', ')}: ${wort(heute ? 'foto.albumFrueherHeute' : 'foto.albumAbgeschlossen')}`);
      window.dispatchEvent(new Event('tb-fotos-abgeschlossen'));
    }
    if (voll) teile.push(wort('foto.speicherVoll'));
    meldung(teile.join(' · '), zahl.neu === 0 || voll || zahl.fehler > 0, 15_000);
  }

  $('btn-foto-ok')?.addEventListener('click', () => {
    const text = ($('in-foto-text') as HTMLTextAreaElement | null)?.value.trim() ?? '';
    if (offenerEintrag && text) textNachtragen(offenerEintrag, text);
    schliesse();
  });

  $('btn-foto-weg')?.addEventListener('click', schliesse);
  $('btn-foto-gross-weg')?.addEventListener('click', schliesseFotoGross);
}

async function schonImLog(fahrt: string, t: number, blob: Blob): Promise<boolean> {
  let neu: Uint8Array | null = null;
  for (const e of await ladeEintraege(fahrt)) {
    if (e.art !== 'foto' || e.t !== t || !e.bild) continue;
    const b = await holeBild(e.bild);
    if (!b) return true;
    if (b.blob.size !== blob.size) continue;

    neu ??= new Uint8Array(await blob.arrayBuffer());
    const alt = new Uint8Array(await b.blob.arrayBuffer());
    if (alt.every((x, i) => x === neu![i])) return true;
  }
  return false;
}

function naechsterOrt(fixe: readonly { t: number; lat: number; lon: number }[], t: number): { lat: number; lon: number } | null {
  let beste: { t: number; lat: number; lon: number } | null = null;
  for (const f of fixe) if (!beste || Math.abs(f.t - t) < Math.abs(beste.t - t)) beste = f;
  return beste && Math.abs(beste.t - t) <= 5 * 60_000 ? { lat: beste.lat, lon: beste.lon } : null;
}

let meldungUhr = 0;

function meldung(text: string, warnung = false, dauerMs = 8000): void {
  const zeile = $('tb-foto-meldung') as HTMLElement | null;
  if (!zeile) return;
  zeile.hidden = false;
  zeile.className = warnung ? 'tb-hinweis warn' : 'tb-hinweis';
  zeile.textContent = text;

  if (dauerMs > 8000) meldeKurz(text, dauerMs);
  window.clearTimeout(meldungUhr);
  meldungUhr = window.setTimeout(() => { zeile.hidden = true; }, dauerMs);
}
