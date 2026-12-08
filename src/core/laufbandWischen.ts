export function zeitNachWischen(start: number, dx: number, halbeBreite: number, dauer: number): number {
  if (!(halbeBreite > 0) || !(dauer > 0)) return start;
  const t = start - (dx / halbeBreite) * dauer;
  return ((t % dauer) + dauer) % dauer;
}
