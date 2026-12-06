import type { MenuItem } from "@/types/domain";
import { diaComercial } from "./promos";

/**
 * Aniversario de Clicks (domingo 6/12/2026): ese día comercial (de 06:00 a 06:00)
 * la carta muestra y vende solo la Cheeseburger Simple y Doble a precio de
 * aniversario, con opción de sacarle cebolla, mayonesa o ketchup, y solo para
 * retirar (sin delivery). Al día siguiente todo vuelve solo a la carta normal.
 * Lo usan la carta (servidor) y el checkout, así que el precio lo decide el servidor.
 */
export const ANIVERSARIO = {
  dia: "2026-12-06",
  producto: "CHEESEBURGER",
  precios: { simple: 7500, doble: 10000 } as Record<string, number>,
  descripcion: "Carne, queso cheddar, ketchup, mayonesa Clicks y cebolla brunoise. Incluye papas.",
  /** Lo que se le puede sacar; llega a la cocina como observación ("Sin cebolla"). */
  quitables: ["cebolla", "mayonesa", "ketchup"],
} as const;

export function aniversarioActivo(now: Date = new Date()) {
  return diaComercial(now) === ANIVERSARIO.dia;
}

const normalizar = (texto: string) => texto.trim().toUpperCase().replace(/\s+/g, "");

/**
 * Carta del aniversario armada desde la carta real: la Cheeseburger con solo
 * Simple y Doble, a precio de aniversario. Si no se encuentra (desactivada o
 * renombrada), devuelve null y se usa la carta normal.
 */
export function cartaAniversario(menu: MenuItem[]): MenuItem[] | null {
  const cheese = menu.find(
    (item) => item.activo && normalizar(item.nombre) === normalizar(ANIVERSARIO.producto),
  );
  if (!cheese) return null;
  const variantes = cheese.variantes
    .filter((variante) => ANIVERSARIO.precios[variante.label.trim().toLowerCase()] != null)
    .map((variante) => ({
      ...variante,
      precio: ANIVERSARIO.precios[variante.label.trim().toLowerCase()]!,
    }));
  if (variantes.length !== Object.keys(ANIVERSARIO.precios).length) return null;
  return [
    {
      ...cheese,
      variantes,
      precio: null,
      descripcion: ANIVERSARIO.descripcion,
      destacado: true,
      vigenteHasta: null,
    },
  ];
}

/**
 * Carta completa del día del aniversario: la Cheeseburger de aniversario y el
 * resto de la carta normal a su precio. La Cheeseburger normal no se vende
 * (su Simple y Doble van a precio de aniversario; la Triple hoy no está).
 */
export function cartaCompletaAniversario(aniversario: MenuItem[], normal: MenuItem[]) {
  const ids = new Set(aniversario.map((item) => item.id));
  return [...aniversario, ...normal.filter((item) => !ids.has(item.id))];
}

/** "Sin cebolla, sin ketchup" + lo que hayan escrito, dentro de los 150 caracteres. */
export function observacionConQuitados(quitados: string[], texto: string) {
  const sin = quitados.length ? `Sin ${quitados.join(", sin ")}` : "";
  return [sin, texto.trim()].filter(Boolean).join(". ").slice(0, 150);
}
