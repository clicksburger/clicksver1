/**
 * Reglas del stock que se usan en pantalla. Las reglas que mueven saldos viven
 * en la base (migración 0027): acá solo se muestra, se valida lo que escribe el
 * equipo y se convierte para previsualizar.
 */

export const UNIDADES = ["unidad", "medallon", "feta", "porcion", "g", "ml"] as const;
export type UnidadBase = (typeof UNIDADES)[number];

const UNIDAD_LABEL: Record<UnidadBase, [string, string]> = {
  unidad: ["unidad", "unidades"],
  medallon: ["medallón", "medallones"],
  feta: ["feta", "fetas"],
  porcion: ["porción", "porciones"],
  g: ["g", "g"],
  ml: ["ml", "ml"],
};

export function unidadLabel(unidad: string, cantidad = 2): string {
  const par = UNIDAD_LABEL[unidad as UnidadBase];
  if (!par) return unidad;
  return Math.abs(cantidad) === 1 ? par[0] : par[1];
}

export interface Insumo {
  id: string;
  clave: string;
  nombre: string;
  unidad: UnidadBase;
  minimo: number | null;
  existencia: number;
  comprometido: number;
  disponible: number;
  version: number;
  contadoEn: string | null;
  activo: boolean;
  orden: number;
}

export interface Equivalencia {
  id: string;
  insumoId: string;
  unidad: string;
  factor: number;
}

export interface StockConfig {
  activoDesde: string | null;
  bloquearSinStock: boolean;
}

export type TipoMovimiento =
  | "ingreso"
  | "conteo"
  | "merma"
  | "reserva"
  | "liberacion"
  | "consumo"
  | "devolucion";

export const TIPO_MOVIMIENTO_LABEL: Record<TipoMovimiento, string> = {
  ingreso: "Ingreso",
  conteo: "Conteo",
  merma: "Merma",
  reserva: "Reserva",
  liberacion: "Liberación",
  consumo: "Consumo",
  devolucion: "Devolución",
};

export interface Movimiento {
  id: number;
  insumoId: string;
  tipo: TipoMovimiento;
  deltaExistencia: number;
  deltaComprometido: number;
  existenciaFinal: number;
  comprometidoFinal: number;
  cantidadCargada: number | null;
  unidadCargada: string | null;
  pedidoNum: number | null;
  motivo: string | null;
  nota: string | null;
  fecha: string | null;
  usuarioEmail: string | null;
  creadoEn: string;
}

export type TipoReceta = "fija" | "sin_insumos" | "combo" | "igual";

export interface Receta {
  id: string;
  menuItemId: string;
  varianteId: string | null;
  tipo: TipoReceta;
  estado: "borrador" | "activa";
  comboCantidad: number | null;
  comboVariante: string | null;
  /** tipo "igual": consume lo mismo que esta burger en este tamaño. */
  igualItemId: string | null;
  igualVariante: string | null;
  version: number;
  nota: string | null;
  /** null: falta el dato. 0: no lleva. */
  insumos: Record<string, number | null>;
}

export interface LineaPendiente {
  key: string;
  itemId: string | null;
  nombre: string;
  variante: string | null;
  cantidad: number;
  motivo: "sin_receta" | "elegir_combo" | "componente_sin_receta" | "producto_desconocido";
  requiere?: number | null;
  comboVariante?: string | null;
}

export interface LineaRevisar {
  key: string;
  nombre: string;
  variante: string | null;
  obs: string;
}

export interface ResolucionLinea {
  componentes?: { itemId: string; cantidad: number }[];
  manual?: Record<string, number>;
  ajustes?: Record<string, number>;
  revisado?: boolean;
}

export interface StockPedido {
  pedidoId: string;
  pedidoNum: number | null;
  estado: string;
  necesario: Record<string, number>;
  reservado: Record<string, number>;
  consumido: Record<string, number>;
  sobrante: Record<string, number>;
  pendientes: LineaPendiente[];
  revisar: LineaRevisar[];
  resoluciones: Record<string, ResolucionLinea>;
}

export const MOTIVO_PENDIENTE: Record<LineaPendiente["motivo"], string> = {
  sin_receta: "Sin receta activa",
  elegir_combo: "Elegir las burgers de la promo",
  componente_sin_receta: "Una burger elegida no tiene receta activa",
  producto_desconocido: "Producto sin correspondencia en la carta",
};

/** Algo del pedido necesita que el personal lo mire. */
export function necesitaRevision(sp: StockPedido | undefined): boolean {
  return (
    !!sp &&
    (sp.pendientes.length > 0 || sp.revisar.length > 0 || Object.keys(sp.sobrante).length > 0)
  );
}

export type NivelStock = "ok" | "bajo" | "sin_stock";

/** "Sin stock" si no queda disponible; "Bajo" si está en el mínimo o debajo. */
export function nivelStock(insumo: Pick<Insumo, "disponible" | "minimo">): NivelStock {
  if (insumo.disponible <= 0) return "sin_stock";
  if (insumo.minimo != null && insumo.disponible <= insumo.minimo) return "bajo";
  return "ok";
}

export const NIVEL_LABEL: Record<NivelStock, string> = {
  ok: "Bien",
  bajo: "Bajo",
  sin_stock: "Sin stock",
};

const numero = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });
export function formatCantidad(cantidad: number, unidad?: string): string {
  const n = numero.format(cantidad);
  return unidad ? `${n} ${unidadLabel(unidad, cantidad)}` : n;
}

/**
 * Lee una cantidad escrita por el equipo. Vacío NO es cero: devuelve null.
 * Acepta coma o punto decimal. Devuelve NaN si no es un número válido.
 */
export function leerCantidad(texto: string): number | null {
  const limpio = texto.trim().replace(/\s/g, "");
  if (limpio === "") return null;
  const normal = limpio.includes(",") ? limpio.replace(/\./g, "").replace(",", ".") : limpio;
  if (!/^-?\d+(\.\d+)?$/.test(normal)) return Number.NaN;
  return Number(normal);
}

/** Unidades en las que se puede cargar un insumo: la suya, kg/l y las configuradas. */
export function unidadesDe(
  insumo: Pick<Insumo, "id" | "unidad">,
  equivalencias: Equivalencia[],
): string[] {
  const extra = insumo.unidad === "g" ? ["kg"] : insumo.unidad === "ml" ? ["l"] : [];
  return [
    insumo.unidad,
    ...extra,
    ...equivalencias.filter((e) => e.insumoId === insumo.id).map((e) => e.unidad),
  ];
}

/**
 * Convierte a la unidad del insumo (mismo criterio que la base).
 * Devuelve null si no hay equivalencia: nunca se adivina.
 */
export function aUnidadBase(
  insumo: Pick<Insumo, "id" | "unidad">,
  cantidad: number,
  unidad: string,
  equivalencias: Equivalencia[],
): number | null {
  const u = unidad.trim().toLowerCase();
  if (u === insumo.unidad) return cantidad;
  if (insumo.unidad === "g" && u === "kg") return cantidad * 1000;
  if (insumo.unidad === "ml" && (u === "l" || u === "litro" || u === "litros"))
    return cantidad * 1000;
  const eq = equivalencias.find((e) => e.insumoId === insumo.id && e.unidad.toLowerCase() === u);
  return eq ? cantidad * eq.factor : null;
}

/** Quita el código técnico ("STOCK_INSUFICIENTE: …") de los errores de la base. */
export function mensajeStock(mensaje: string | undefined | null): string {
  if (!mensaje) return "No se pudo completar la operación de stock.";
  const m = mensaje.match(/STOCK_[A-Z]+: (.*)$/s);
  return (m?.[1] ?? mensaje).trim();
}

export const esErrorDeStock = (mensaje: string | undefined | null) =>
  !!mensaje && /STOCK_[A-Z]+:/.test(mensaje);

/** Recetas activas fijas que no tienen todos los insumos cargados (no debería pasar). */
export function faltantesReceta(
  receta: Pick<Receta, "tipo" | "insumos">,
  insumos: Insumo[],
): Insumo[] {
  if (receta.tipo !== "fija") return [];
  return insumos.filter(
    (i) => i.activo && (receta.insumos[i.id] === undefined || receta.insumos[i.id] === null),
  );
}
