import type { Pedido } from "@/types/domain";
import { envioPendiente } from "@/features/envios/tarifas";

/**
 * Nombre resumido para el ticket: primer nombre + inicial del apellido
 * ("Ana María López" -> "Ana L."). Un solo nombre queda igual. Máx. 20 caracteres.
 */
export function nombreCorto(nombre: string | null | undefined): string {
  const partes = (nombre ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "Cliente";
  const primero = partes[0]!;
  const corto =
    partes.length === 1
      ? primero
      : `${primero} ${partes[partes.length - 1]!.charAt(0).toUpperCase()}.`;
  return corto.length > 20 ? `${corto.slice(0, 19)}…` : corto;
}

export function ticketSummary(pedido: Pedido) {
  const productsTotal = pedido.items.reduce(
    (total, item) => total + Number(item.precio) * Number(item.cantidad),
    0,
  );
  const date = (value: string) =>
    new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      dateStyle: "short",
      timeStyle: "short",
      hourCycle: "h23",
    }).format(new Date(value));
  const envio = pedido.costoEnvio;
  return {
    productsTotal,
    envio,
    envioPendiente: envioPendiente(pedido),
    total: productsTotal + (envio ?? 0),
    envioInfo: pedido.checkout?.envio,
    units: pedido.items.reduce((count, item) => count + item.cantidad, 0),
    created: date(pedido.creadoEn),
    confirmed: pedido.horaConfirmado ? date(pedido.horaConfirmado) : null,
    estimated:
      pedido.horaConfirmado && pedido.demora != null
        ? date(
            new Date(
              new Date(pedido.horaConfirmado).getTime() + pedido.demora * 60000,
            ).toISOString(),
          )
        : null,
    delivery: pedido.tipo === "delivery",
    nombre: nombreCorto(pedido.nombre),
    missingAddress: pedido.tipo === "delivery" && !pedido.checkout?.direccion,
  };
}
