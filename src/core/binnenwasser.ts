export type Pos = [number, number];

export const BINNEN_ARTEN: ReadonlySet<string> = new Set(['river', 'lake', 'lagoon', 'canal', 'oxbow', 'stream_pool']);

export interface Gewaesser {

  id: string;
  art: string;
  name?: string;

  ringe: { aussen: boolean; p: Pos[] }[];
}

const RUND = 1e6;
export const schluessel = (p: Pos): string => `${Math.round(p[0] * RUND)},${Math.round(p[1] * RUND)}`;

export function istBinnenArt(tags: Readonly<Record<string, string | undefined>>): boolean {
  if (tags['waterway'] === 'riverbank') return true;
  if (tags['natural'] !== 'water') return false;
  const w = tags['water'];
  return w === undefined || BINNEN_ARTEN.has(w);
}

export function mitDemMeerVerbunden(alle: readonly Gewaesser[], kueste: ReadonlySet<string>): Gewaesser[] {
  const punkte = alle.map((g) => new Set(g.ringe.flatMap((r) => r.p.map(schluessel))));

  const anPunkt = new Map<string, number[]>();
  punkte.forEach((ps, i) => { for (const k of ps) { const l = anPunkt.get(k); if (l) l.push(i); else anPunkt.set(k, [i]); } });
  const drin = new Set<number>();
  const warte: number[] = [];
  punkte.forEach((ps, i) => { for (const k of ps) if (kueste.has(k)) { drin.add(i); warte.push(i); break; } });
  while (warte.length) {
    const i = warte.pop()!;
    for (const k of punkte[i]!) {
      for (const j of anPunkt.get(k) ?? []) if (!drin.has(j)) { drin.add(j); warte.push(j); }
    }
  }
  return alle.filter((_, i) => drin.has(i));
}

function flaeche2(p: readonly Pos[]): number {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j]![0] - p[i]![0]) * (p[j]![1] + p[i]![1]);
  return s;
}

export function ausgerichtet(p: readonly Pos[], aussen: boolean): Pos[] {
  const r = [...p];
  if (r.length && schluessel(r[0]!) !== schluessel(r[r.length - 1]!)) r.push(r[0]!);
  const gegenUhr = flaeche2(r) > 0;
  return aussen === gegenUhr ? r.reverse() : r;
}

export function vereinigeMitKueste(
  linien: readonly (readonly Pos[])[], gewaesser: readonly Gewaesser[],
): { linien: Pos[][]; aufgehoben: number; verworfen: { id: string; grund: 'seeseite' | 'kreuzt' }[]; unausgeglichen: number } {
  const koerper = gewaesser.map((g) => ({ g, ringe: g.ringe.map((r) => ausgerichtet(r.p, r.aussen)) }))

    .sort((a, b) => Math.abs(flaeche2(b.ringe[0] ?? [])) - Math.abs(flaeche2(a.ringe[0] ?? [])));
  const ringPunkte = new Set(koerper.flatMap((x) => x.ringe.flatMap((r) => r.map(schluessel))));
  const bleiben: Pos[][] = [];
  const beteiligt: Pos[][] = [];
  for (const l of linien) (l.some((p) => ringPunkte.has(schluessel(p))) ? beteiligt : bleiben).push([...l]);

  const kanten = new Map<string, [Pos, Pos]>();
  const gitter = new Map<string, [Pos, Pos][]>();
  const ZELLE = 0.005;
  const zellen = (a: Pos, b: Pos): string[] => {
    const out: string[] = [];
    for (let x = Math.floor(Math.min(a[0], b[0]) / ZELLE); x <= Math.floor(Math.max(a[0], b[0]) / ZELLE); x++) {
      for (let y = Math.floor(Math.min(a[1], b[1]) / ZELLE); y <= Math.floor(Math.max(a[1], b[1]) / ZELLE); y++) out.push(`${x},${y}`);
    }
    return out;
  };
  const insGitter = (a: Pos, b: Pos): void => { for (const z of zellen(a, b)) { const l = gitter.get(z); if (l) l.push([a, b]); else gitter.set(z, [[a, b]]); } };
  const kreuzt = (a: Pos, b: Pos): boolean => {
    const ka = schluessel(a), kb = schluessel(b);
    const o = (p: Pos, q: Pos, r: Pos) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    for (const z of zellen(a, b)) {
      for (const [c, d] of gitter.get(z) ?? []) {
        const kc = schluessel(c), kd = schluessel(d);
        if (kc === ka || kc === kb || kd === ka || kd === kb) continue;
        if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
      }
    }
    return false;
  };

  const saldo = new Map<string, number>();
  const zaehle = (m: Map<string, number>, a: Pos, b: Pos) => { const ka = schluessel(a), kb = schluessel(b); m.set(ka, (m.get(ka) ?? 0) + 1); m.set(kb, (m.get(kb) ?? 0) - 1); };
  for (const l of beteiligt) {
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1]!, b = l[i]!;
      if (schluessel(a) === schluessel(b)) continue;
      kanten.set(`${schluessel(a)}>${schluessel(b)}`, [a, b]);
      insGitter(a, b);
      zaehle(saldo, a, b);
    }
  }

  let aufgehoben = 0;
  const verworfen: { id: string; grund: 'seeseite' | 'kreuzt' }[] = [];
  for (const { g, ringe } of koerper) {
    const eigene: [Pos, Pos, string, string][] = [];
    for (const r of ringe) for (let i = 1; i < r.length; i++) {
      const ka = schluessel(r[i - 1]!), kb = schluessel(r[i]!);
      if (ka !== kb) eigene.push([r[i - 1]!, r[i]!, ka, kb]);
    }
    if (eigene.some(([, , ka, kb]) => kanten.has(`${ka}>${kb}`))) { verworfen.push({ id: g.id, grund: 'seeseite' }); continue; }
    if (eigene.some(([a, b]) => kreuzt(a, b))) { verworfen.push({ id: g.id, grund: 'kreuzt' }); continue; }
    for (const [a, b, ka, kb] of eigene) {
      insGitter(a, b);
      const zurueck = `${kb}>${ka}`;
      if (kanten.has(zurueck)) { kanten.delete(zurueck); aufgehoben++; } else kanten.set(`${ka}>${kb}`, [a, b]);
    }
  }
  const nachher = new Map<string, number>();
  for (const [a, b] of kanten.values()) zaehle(nachher, a, b);
  let unausgeglichen = 0;
  for (const k of new Set([...saldo.keys(), ...nachher.keys()])) if ((saldo.get(k) ?? 0) !== (nachher.get(k) ?? 0)) unausgeglichen++;

  const ab = new Map<string, string[]>();
  const ein = new Map<string, number>();
  for (const [k, [a, b]] of kanten) {
    const ka = schluessel(a), kb = schluessel(b);
    const l = ab.get(ka); if (l) l.push(k); else ab.set(ka, [k]);
    ein.set(kb, (ein.get(kb) ?? 0) + 1);
  }
  const genutzt = new Set<string>();
  const folge = (start: string): Pos[] => {
    const [a0] = kanten.get(start)!;
    const linie: Pos[] = [a0];
    let k: string | undefined = start;
    while (k && !genutzt.has(k)) {
      genutzt.add(k);
      const b: Pos = kanten.get(k)![1];
      linie.push(b);
      k = (ab.get(schluessel(b)) ?? []).find((x) => !genutzt.has(x));
    }
    return linie;
  };
  for (const [k, [a]] of kanten) if (!genutzt.has(k) && !(ein.get(schluessel(a)) ?? 0)) bleiben.push(folge(k));
  for (const k of kanten.keys()) if (!genutzt.has(k)) bleiben.push(folge(k));
  return { linien: bleiben, aufgehoben, verworfen, unausgeglichen };
}

export function kodiereGewaesser(g: Gewaesser): { id: string; art: string; name?: string; ringe: number[][] } {
  return {
    id: g.id, art: g.art, ...(g.name ? { name: g.name } : {}),
    ringe: g.ringe.map((r) => {
      const aus = [r.aussen ? 1 : 0];
      let lo = 0, la = 0;
      for (const [lon, lat] of r.p) {
        const x = Math.round(lon * RUND), y = Math.round(lat * RUND);
        aus.push(x - lo, y - la);
        lo = x; la = y;
      }
      return aus;
    }),
  };
}

export function dekodiereGewaesser(k: { id: string; art: string; name?: string; ringe: number[][] }): Gewaesser {
  return {
    id: k.id, art: k.art, ...(k.name ? { name: k.name } : {}),
    ringe: k.ringe.map((r) => {
      const p: Pos[] = [];
      let lo = 0, la = 0;
      for (let i = 1; i < r.length; i += 2) { lo += r[i]!; la += r[i + 1]!; p.push([lo / RUND, la / RUND]); }
      return { aussen: r[0] === 1, p };
    }),
  };
}
