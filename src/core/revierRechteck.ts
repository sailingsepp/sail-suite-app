export interface Rechteck { sued: number; west: number; nord: number; ost: number }
export interface Ort { lat: number; lon: number }

const KM_JE_GRAD = 111.32;
const kmJeGradLon = (lat: number) => KM_JE_GRAD * Math.max(0.05, Math.cos((lat * Math.PI) / 180));

export function rechteckUm(mitte: Ort, halbKm: number): Rechteck {
  const dLat = halbKm / KM_JE_GRAD, dLon = halbKm / kmJeGradLon(mitte.lat);
  return { sued: mitte.lat - dLat, nord: mitte.lat + dLat, west: mitte.lon - dLon, ost: mitte.lon + dLon };
}

export function mitteVon(r: Rechteck): Ort {
  return { lat: (r.sued + r.nord) / 2, lon: (r.west + r.ost) / 2 };
}

export function groesseKm(r: Rechteck): { breite: number; hoehe: number } {
  return { breite: (r.ost - r.west) * kmJeGradLon((r.sued + r.nord) / 2), hoehe: (r.nord - r.sued) * KM_JE_GRAD };
}

export function groesstesRechteck(mitte: Ort, passt: (r: Rechteck) => boolean, maxHalbKm = 250): Rechteck {
  let lo = 0.5, hi = maxHalbKm;
  if (!passt(rechteckUm(mitte, lo))) return rechteckUm(mitte, lo);
  if (passt(rechteckUm(mitte, hi))) return rechteckUm(mitte, hi);
  while (hi - lo > 0.5) {
    const m = (lo + hi) / 2;
    if (passt(rechteckUm(mitte, m))) lo = m; else hi = m;
  }
  return rechteckUm(mitte, lo);
}

export function zieheEcke(vorher: Rechteck, finger: Ort, passt: (r: Rechteck) => boolean, minKm = 2): Rechteck {
  const minLat = minKm / KM_JE_GRAD, minLon = minKm / kmJeGradLon(vorher.sued);
  const ziel = { ...vorher, nord: Math.max(finger.lat, vorher.sued + minLat), ost: Math.max(finger.lon, vorher.west + minLon) };
  if (passt(ziel)) return ziel;
  let lo = 0, hi = 1;
  const bei = (f: number): Rechteck => ({
    ...vorher, nord: vorher.nord + (ziel.nord - vorher.nord) * f, ost: vorher.ost + (ziel.ost - vorher.ost) * f,
  });
  for (let k = 0; k < 20; k++) {
    const m = (lo + hi) / 2;
    if (passt(bei(m))) lo = m; else hi = m;
  }
  return bei(lo);
}

export function weitImLandAus(istLand: (lat: number, lon: number) => boolean | null, km = 20): (lat: number, lon: number) => boolean {
  return (lat, lon) => {
    if (istLand(lat, lon) !== true) return false;
    const dLat = km / KM_JE_GRAD, dLon = km / kmJeGradLon(lat);
    for (let k = 0; k < 12; k++) {
      const w = (k * Math.PI) / 6;
      if (istLand(lat + dLat * Math.cos(w), lon + dLon * Math.sin(w)) !== true) return false;
    }
    return true;
  };
}

function entlang(a: Ort, b: Ort, schrittKm: number): Ort[] {
  const lang = Math.hypot((b.lat - a.lat) * KM_JE_GRAD, (b.lon - a.lon) * kmJeGradLon(a.lat));
  const n = Math.max(5, Math.ceil(lang / schrittKm) + 1);
  return Array.from({ length: n }, (_, i) => ({ lat: a.lat + ((b.lat - a.lat) * i) / (n - 1), lon: a.lon + ((b.lon - a.lon) * i) / (n - 1) }));
}

export function begrenzeAnLand(r: Rechteck, weitImLand: (lat: number, lon: number) => boolean, schrittKm = 2, minKm = 4): Rechteck {
  const x = { ...r };
  const dLat = schrittKm / KM_JE_GRAD;
  const minLat = minKm / KM_JE_GRAD;
  const ganzImLand = (a: Ort, b: Ort) => entlang(a, b, schrittKm).every((p) => weitImLand(p.lat, p.lon));
  for (let runde = 0; runde < 400; runde++) {
    const dLon = schrittKm / kmJeGradLon((x.sued + x.nord) / 2), minLon = minKm / kmJeGradLon((x.sued + x.nord) / 2);
    let bewegt = false;
    if (x.nord - x.sued > minLat && ganzImLand({ lat: x.nord, lon: x.west }, { lat: x.nord, lon: x.ost })) { x.nord -= dLat; bewegt = true; }
    if (x.nord - x.sued > minLat && ganzImLand({ lat: x.sued, lon: x.west }, { lat: x.sued, lon: x.ost })) { x.sued += dLat; bewegt = true; }
    if (x.ost - x.west > minLon && ganzImLand({ lat: x.sued, lon: x.ost }, { lat: x.nord, lon: x.ost })) { x.ost -= dLon; bewegt = true; }
    if (x.ost - x.west > minLon && ganzImLand({ lat: x.sued, lon: x.west }, { lat: x.nord, lon: x.west })) { x.west += dLon; bewegt = true; }
    if (!bewegt) break;
  }
  return x;
}

export function ueberlappen(a: Rechteck, b: Rechteck): boolean {
  const eps = 1e-9;
  return a.west < b.ost - eps && b.west < a.ost - eps && a.sued < b.nord - eps && b.sued < a.nord - eps;
}

export function wasserAnteil(r: Rechteck, weitImLand: (lat: number, lon: number) => boolean): number {
  let w = 0;
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      const lat = r.sued + ((r.nord - r.sued) * (i + 0.5)) / 9, lon = r.west + ((r.ost - r.west) * (j + 0.5)) / 9;
      if (!weitImLand(lat, lon)) w++;
    }
  }
  return w / 81;
}

export function naechsterPlatz(
  fertig: Rechteck, belegt: readonly Rechteck[], groesse: (mitte: Ort) => Rechteck,
  weitImLand: (lat: number, lon: number) => boolean, minWasser = 0.05,
): Rechteck | null {
  const m = mitteVon(fertig);
  const probe = groesse(m);
  const halbLat = (probe.nord - probe.sued) / 2, halbLon = (probe.ost - probe.west) / 2;
  const kandidaten: Rechteck[] = [
    { sued: m.lat - halbLat, nord: m.lat + halbLat, west: fertig.ost, ost: fertig.ost + 2 * halbLon },
    { sued: fertig.sued - 2 * halbLat, nord: fertig.sued, west: m.lon - halbLon, ost: m.lon + halbLon },
    { sued: m.lat - halbLat, nord: m.lat + halbLat, west: fertig.west - 2 * halbLon, ost: fertig.west },
    { sued: fertig.nord, nord: fertig.nord + 2 * halbLat, west: m.lon - halbLon, ost: m.lon + halbLon },
  ];
  let best: { r: Rechteck; w: number } | null = null;
  for (const k of kandidaten) {
    if (belegt.some((b) => ueberlappen(b, k))) continue;
    const w = wasserAnteil(k, weitImLand);
    if (w < minWasser) continue;
    if (!best || w > best.w) best = { r: k, w };
  }
  return best ? best.r : null;
}

export function verkleinereBis(r: Rechteck, passt: (r: Rechteck) => boolean): Rechteck {
  if (passt(r)) return r;
  const m = mitteVon(r);
  const bei = (f: number): Rechteck => ({
    sued: m.lat - ((m.lat - r.sued) * f), nord: m.lat + ((r.nord - m.lat) * f),
    west: m.lon - ((m.lon - r.west) * f), ost: m.lon + ((r.ost - m.lon) * f),
  });
  let lo = 0, hi = 1;
  for (let k = 0; k < 20; k++) {
    const f = (lo + hi) / 2;
    if (passt(bei(f))) lo = f; else hi = f;
  }
  return bei(lo);
}
