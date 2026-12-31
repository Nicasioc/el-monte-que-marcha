/** Generador mulberry32. El estado es un entero, así la partida entera se puede guardar. */
export function siguiente(estado: number): { valor: number; estado: number } {
  const e = (estado + 0x6d2b79f5) | 0;
  let t = Math.imul(e ^ (e >>> 15), 1 | e);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { valor: ((t ^ (t >>> 14)) >>> 0) / 4294967296, estado: e };
}

/** Mezcla la lista en el lugar y devuelve el nuevo estado del azar. */
export function mezclar<T>(lista: T[], estado: number): number {
  for (let i = lista.length - 1; i > 0; i--) {
    const r = siguiente(estado);
    estado = r.estado;
    const j = Math.floor(r.valor * (i + 1));
    [lista[i], lista[j]] = [lista[j]!, lista[i]!];
  }
  return estado;
}
