import { z } from "zod";
import type { CheckoutDetails, MenuItem, PedidoItem } from "@/types/domain";
import { MOTIVO_A_CONFIRMAR, formatKm, mapsUrl, totalProductos } from "@/features/envios/tarifas";
import { estaVigente } from "@/features/menu/promos";
import { ALIAS_TRANSFERENCIA } from "@/constants/business";

const phone = z
  .string()
  .trim()
  .max(30)
  .default("")
  .transform((value) => value.replace(/\D/g, ""));
const telefonoValido = (value: string) => value.length >= 8 && value.length <= 15;
export const checkoutSchema = z
  .object({
    /**
     * Pedido cargado por la caja en el mostrador: no va por WhatsApp, el teléfono
     * es opcional y admite "Salón". El servidor exige sesión de admin o cajero.
     */
    mostrador: z.boolean().optional(),
    /** Solo mostrador: por dónde llegó el pedido (en el local o por WhatsApp). */
    canal: z.enum(["mostrador", "whatsapp"]).optional(),
    /** Solo mostrador: ya se preparó y entregó fuera del sistema; se registra la venta. */
    yaEntregado: z.boolean().optional(),
    expectedTotal: z.number().finite().min(0),
    /** Envío que vio el cliente (null = a confirmar). El servidor lo recalcula y compara. */
    expectedEnvio: z.number().finite().min(0).nullable().optional(),
    requestId: z.string().uuid(),
    nombre: z.string().trim().min(2, "Ingresá tu nombre y apellido.").max(100),
    telefono: phone,
    tipo: z.enum(["takeaway", "delivery", "salon"]),
    direccion: z.string().trim().max(240).default(""),
    referencia: z.string().trim().max(150).default(""),
    pago: z.enum(["efectivo", "transferencia"]),
    /** El cliente adjuntó el comprobante antes de confirmar (opcional). */
    comprobante: z.boolean().optional(),
    items: z
      .array(
        z.object({
          itemId: z.string().uuid(),
          variante: z.string().max(200).nullable(),
          cantidad: z.number().int().min(1).max(50),
          obs: z.string().trim().max(150).optional(),
        }),
      )
      .min(1, "Agregá productos al pedido.")
      .max(50),
  })
  .superRefine((value, context) => {
    if (!value.mostrador && value.nombre.length < 3)
      context.addIssue({
        code: "custom",
        path: ["nombre"],
        message: "Ingresá tu nombre y apellido.",
      });
    // En el mostrador el teléfono es opcional, pero si se carga tiene que ser válido.
    if ((!value.mostrador || value.telefono) && !telefonoValido(value.telefono))
      context.addIssue({
        code: "custom",
        path: ["telefono"],
        message: "Ingresá un teléfono válido.",
      });
    if (!value.mostrador && (value.canal || value.yaEntregado))
      context.addIssue({
        code: "custom",
        path: ["canal"],
        message: "Solo la caja puede indicar el canal del pedido.",
      });
    if (value.tipo === "salon" && !value.mostrador)
      context.addIssue({
        code: "custom",
        path: ["tipo"],
        message: "Elegí retiro o envío a domicilio.",
      });
    if (value.tipo === "delivery" && value.direccion.length < 5)
      context.addIssue({
        code: "custom",
        path: ["direccion"],
        message: "Ingresá la dirección de entrega.",
      });
  });
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** El catálogo del servidor determina nombres, opciones y precios. */
export function priceCheckout(input: CheckoutInput, menu: MenuItem[]): PedidoItem[] {
  return input.items.map((line) => {
    const product = menu.find(
      (item) => item.id === line.itemId && item.activo && estaVigente(item),
    );
    if (!product) throw new Error("Un producto dejó de estar disponible. Revisá el carrito.");
    let precio = product.precio;
    let variante: string | null = null;
    if (product.variantes.length) {
      const labels = line.variante?.split(" + ") ?? [];
      const selected = product.variantes.filter((option) => labels.includes(option.label));
      const dip = product.nombre.trim().toUpperCase() === "DIP DE SALSAS";
      if (
        !labels.length ||
        new Set(labels).size !== labels.length ||
        selected.length !== labels.length ||
        (!dip && labels.length !== 1)
      )
        throw new Error(`Revisá las opciones de ${product.nombre}.`);
      if (dip && selected.some((option) => option.precio !== selected[0]?.precio))
        throw new Error("El dip necesita revisión de precios antes de confirmar.");
      precio = selected[0]!.precio;
      variante = selected.map((option) => option.label).join(" + ");
    } else if (line.variante) throw new Error(`El producto ${product.nombre} no tiene esa opción.`);
    if (precio == null || !Number.isFinite(precio) || precio < 0)
      throw new Error(`Precio no disponible para ${product.nombre}.`);
    return {
      itemId: product.id,
      nombre: product.nombre,
      variante,
      precio,
      cantidad: line.cantidad,
      ...(line.obs ? { obs: line.obs } : {}),
    };
  });
}

/** Metadatos versionados en el primer ítem JSONB, compatibles con el esquema actual. */
export function attachCheckout(items: PedidoItem[], checkout?: CheckoutDetails): PedidoItem[] {
  return items.map((item, index) => {
    const { checkout: previous, ...clean } = item;
    void previous;
    return index === 0 && checkout ? { ...clean, checkout } : clean;
  });
}
export function readCheckout(items: PedidoItem[]): CheckoutDetails | undefined {
  return items.find((item) => item.checkout?.version === 1)?.checkout;
}

export function whatsappMessage(
  num: number,
  nombre: string,
  tipo: string,
  items: PedidoItem[],
  checkout: CheckoutDetails,
  /** Link al seguimiento del pedido; se agrega al final del mensaje. */
  seguimientoUrl?: string,
  /** Link temporal al comprobante adjunto en el checkout. */
  comprobanteUrl?: string,
): string {
  const money = (amount: number) =>
    new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      maximumFractionDigits: 0,
    }).format(amount);
  const productos = totalProductos(items);
  const envio = tipo === "delivery" ? checkout.envio : undefined;
  const envioLineas: string[] = [];
  if (tipo === "delivery") {
    if (envio?.estado === "calculado")
      envioLineas.push(
        `Total de productos: ${money(productos)}`,
        `Envío (${formatKm(envio.km)}): ${money(envio.costo)}`,
        `*Total a pagar: ${money(productos + envio.costo)}*`,
      );
    else
      envioLineas.push(
        `Total de productos: ${money(productos)}`,
        `Envío: *A CONFIRMAR*${envio?.estado === "a_confirmar" ? ` (${MOTIVO_A_CONFIRMAR[envio.motivo].replace(/\.$/, "").toLowerCase()})` : ""}.`,
        "Por favor, confirmame el costo del envío por acá antes de preparar el pedido.",
      );
  } else envioLineas.push(`*Total a pagar: ${money(productos)}*`);
  return [
    `Hola Clicks! Pedido #${num}`,
    `Nombre: ${nombre}`,
    `Teléfono: ${checkout.telefono}`,
    `Entrega: ${tipo === "delivery" ? "Envío a domicilio" : "Retiro en el local"}`,
    ...(tipo === "delivery"
      ? [
          `Dirección: ${checkout.direccion}`,
          ...(checkout.referencia ? [`Referencia: ${checkout.referencia}`] : []),
          ...(envio?.lat != null && envio.lng != null
            ? [`Ubicación: ${mapsUrl(envio.lat, envio.lng)}`]
            : []),
        ]
      : []),
    `Forma de pago: ${checkout.pago === "efectivo" ? "Efectivo" : `Transferencia al alias ${ALIAS_TRANSFERENCIA}`} (pendiente)`,
    "",
    ...items.map(
      (item) =>
        `${item.cantidad} × ${item.nombre}${item.variante ? ` (${item.variante})` : ""} — ${money(item.precio * item.cantidad)}${item.obs ? `\n  Observación: ${item.obs}` : ""}`,
    ),
    "",
    ...envioLineas,
    ...(checkout.pago === "transferencia"
      ? [
          comprobanteUrl
            ? `Comprobante de la transferencia: ${comprobanteUrl}`
            : tipo === "delivery" && envio?.estado !== "calculado"
              ? "Transfiero cuando me confirmen el total con el envío y les mando el comprobante por acá."
              : "Te mando el comprobante de la transferencia por acá.",
        ]
      : []),
    "El pedido ya está registrado en el sistema. Quedo a la espera de confirmación del local.",
    ...(seguimientoUrl ? ["", `Sigo mi pedido acá: ${seguimientoUrl}`] : []),
  ].join("\n");
}
