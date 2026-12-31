export type Equipo = 'nativa' | 'exotica';
export const EQUIPOS: readonly Equipo[] = ['nativa', 'exotica'];

export type CartaArbol = { id: string; tipo: 'arbol'; equipo: Equipo; valor: number };
export type CartaAccion = { id: string; tipo: 'riego' | 'plaga' | 'trasplante' };
export type CartaIncendio = { id: string; tipo: 'incendio' };
export type CartaDeMano = CartaArbol | CartaAccion;
export type Carta = CartaDeMano | CartaIncendio;

/** Un árbol ya plantado. Las fichas viajan con él si lo trasplantan. */
export type Arbol = {
  carta: CartaArbol;
  x: number;
  y: number;
  riegos: number;
  plagas: number;
  quemado: boolean;
};

export type Jugador = { nombre: string; equipo: Equipo; mano: CartaDeMano[] };

/** Árboles empatados en mayor valor, entre los que hay que elegir cuál se quema. */
export type OpcionesIncendio = Partial<Record<Equipo, string[]>>;

export type Monte = { equipo: Equipo; arboles: string[]; puntos: number };
export type Resultado = {
  ganador: Equipo | 'empate';
  montes: Record<Equipo, Monte>;
};

export type Evento =
  | { tipo: 'planto'; jugador: number; carta: string; x: number; y: number }
  | { tipo: 'riego' | 'plaga'; jugador: number; arbol: string }
  | { tipo: 'trasplante'; jugador: number; a: string; b: string }
  | { tipo: 'incendio'; jugador: number; quemados: string[] }
  | { tipo: 'descarto'; jugador: number }
  | { tipo: 'cambio-mano'; jugador: number }
  | { tipo: 'fin' };

/** Estado completo, con los secretos. Es JSON puro, para poder guardarlo o enviarlo. */
export type Partida = {
  fase: 'jugar' | 'elegir-incendio' | 'fin';
  jugadores: Jugador[];
  turno: number;
  mazo: Carta[];
  mesa: Arbol[];
  opcionesIncendio: OpcionesIncendio | null;
  eventos: Evento[];
  resultado: Resultado | null;
  azar: number;
};

export type Jugada =
  | { tipo: 'arbol'; carta: string; x: number; y: number }
  | { tipo: 'riego' | 'plaga'; carta: string; arbol: string }
  | { tipo: 'trasplante'; carta: string; a: string; b: string }
  /** Solo vale cuando ninguna carta de la mano se puede jugar. */
  | { tipo: 'descartar'; carta: string }
  | { tipo: 'incendio'; arboles: string[] };

/** Lo que puede ver un jugador: sin manos ajenas, equipos ajenos ni orden del mazo. */
export type Vista = {
  yo: number;
  fase: Partida['fase'];
  turno: number;
  miEquipo: Equipo;
  miMano: CartaDeMano[];
  jugadores: { nombre: string; cartas: number; equipo: Equipo | null }[];
  cartasEnMazo: number;
  mesa: Arbol[];
  opcionesIncendio: OpcionesIncendio | null;
  eventos: Evento[];
  resultado: Resultado | null;
};
