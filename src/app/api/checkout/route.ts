import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/services/supabase/admin";
import { getStaffSession } from "@/features/auth/session";
import { ACCESO_SECCION } from "@/constants/roles";
import { BUSINESS_SLUG } from "@/constants/business";
import {
  checkoutSchema,
  priceCheckout,
  attachCheckout,
  readCheckout,
  whatsappMessage,
} from "@/features/orders/checkout";
import { mapMenu } from "@/features/menu/mappers";
import { mapTenant } from "@/features/tenants/mappers";
import { estaAbierto } from "@/features/tenants/horarios";
import { carruselConfigFromJson, disponibleHoy } from "@/features/menu/carrusel";
import {
  aniversarioActivo,
  cartaAniversario,
  cartaCompletaAniversario,
} from "@/features/menu/aniversario";
import {
  VENCE_LINK_WHATSAPP_S,
  existeComprobante,
  linkComprobante,
  rutaComprobante,
} from "@/features/orders/comprobante.server";
import { cotizarEnvio } from "@/features/envios/cotizar.server";
import { totalProductos } from "@/features/envios/tarifas";
import type { CheckoutDetails, CotizacionEnvio, PedidoItem } from "@/types/domain";
import type { Json } from "@/types/db.types";
import { mensajeStock } from "@/features/stock/stock";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const respondError = (message: string, status = 400) =>
    NextResponse.json({ error: message }, { status });
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      return respondError("Origen no permitido.", 403);
    const text = await request.text();
    if (text.length > 40000) return respondError("El pedido es demasiado grande.", 413);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return respondError("El pedido no tiene un formato válido.");
    }
    const parsed = checkoutSchema.safeParse(raw);
    if (!parsed.success)
      return respondError(parsed.error.issues[0]?.message ?? "Revisá los datos del pedido.");
    const input = parsed.data;
    const db = createSupabaseAdminClient();
    const { data: tenant, error: tenantError } = await db
      .from("tenants")
      .select("*")
      .eq("slug", BUSINESS_SLUG)
      .eq("activo", true)
      .single();
    if (tenantError || !tenant)
      return respondError("No se pudo consultar el local. Intentá nuevamente.", 503);
    // Pedido de mostrador: solo lo carga alguien logueado en la caja (admin o cajero).
    if (input.mostrador) {
      const staff = await getStaffSession(tenant.id).catch(() => null);
      if (!staff || !ACCESO_SECCION.caja.includes(staff.rol))
        return NextResponse.json(
          {
            error:
              "Para cargar pedidos de mostrador tenés que tener la sesión de la caja abierta en este navegador.",
            sinSesionCaja: true,
          },
          { status: 403 },
        );
    }
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const responseFor = async (
      num: number,
      nombre: string,
      tipo: string,
      items: PedidoItem[],
      checkout: CheckoutDetails,
      costoEnvio: number | null,
    ) => {
      const phone = (process.env.CLICKS_WHATSAPP_NUMBER ?? "543518737099").replace(/\D/g, "");
      // El id del pedido es el requestId: solo lo conoce quien hizo el pedido.
      const seguimientoUrl = `${new URL(request.url).origin}/pedido/${input.requestId}`;
      // El pedido de mostrador ya está confirmado en persona: no se arma el mensaje.
      const mostrador = checkout.origen === "mostrador";
      // Comprobante adjunto: link firmado (30 días) para que el local lo abra desde el chat.
      const comprobanteUrl =
        !mostrador && checkout.comprobante
          ? ((await linkComprobante(db, checkout.comprobante, VENCE_LINK_WHATSAPP_S)) ?? undefined)
          : undefined;
      return NextResponse.json(
        {
          id: input.requestId,
          num,
          total: totalProductos(items) + (costoEnvio ?? 0),
          costoEnvio,
          envioAConfirmar: tipo === "delivery" && costoEnvio == null,
          mostrador,
          whatsappUrl: mostrador
            ? null
            : `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage(num, nombre, tipo, items, checkout, seguimientoUrl, comprobanteUrl))}`,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    };
    const findExisting = async () => {
      const result = await db
        .from("pedidos")
        .select("num,nombre,tipo,items,costo_envio")
        .eq("id", input.requestId)
        .eq("tenant_id", tenant.id)
        .maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) return null;
      const items = result.data.items as unknown as PedidoItem[];
      const checkout = readCheckout(items);
      if (!checkout || checkout.requestHash !== requestHash)
        return NextResponse.json(
          {
            error:
              "Este intento ya tiene un pedido guardado con otros datos. Revisá el pedido antes de iniciar uno nuevo.",
            alreadySaved: true,
          },
          { status: 409 },
        );
      return responseFor(
        result.data.num,
        result.data.nombre ?? input.nombre,
        result.data.tipo,
        items,
        checkout,
        result.data.costo_envio == null ? null : Number(result.data.costo_envio),
      );
    };
    const existing = await findExisting();
    if (existing) return existing;
    // La caja puede cargar pedidos de mostrador aunque la carta figure cerrada.
    if (!input.mostrador && !estaAbierto(mapTenant(tenant).horarios))
      return respondError("El local está cerrado. Podés pedir cuando vuelva a abrir.", 409);
    const [products, variants, categories] = await Promise.all([
      db.from("menu_items").select("*").eq("tenant_id", tenant.id).eq("activo", true),
      db.from("menu_variants").select("*").eq("tenant_id", tenant.id).order("orden"),
      db.from("categorias").select("*").eq("tenant_id", tenant.id),
    ]);
    if (products.error || variants.error || categories.error)
      return respondError("No se pudo verificar la carta. Intentá nuevamente.", 503);
    const menu = mapMenu(products.data ?? [], variants.data ?? [], categories.data ?? []);
    // Aniversario (6/12): Cheeseburger Simple y Doble a precio especial (el resto de la
    // carta a su precio) y sin delivery.
    const aniversario = aniversarioActivo() ? cartaAniversario(menu) : null;
    if (aniversario && input.tipo === "delivery")
      return respondError(
        "Hoy, por el aniversario, no hacemos envíos: solo pedidos para retirar en el local.",
        409,
      );
    let priced: PedidoItem[];
    try {
      // La promo del día (ej. 2x) solo se vende cuando está activa.
      const carrusel = carruselConfigFromJson(tenant.carrusel_config ?? null);
      const normal = menu.filter((item) => disponibleHoy(item, carrusel));
      priced = priceCheckout(
        input,
        aniversario ? cartaCompletaAniversario(aniversario, normal) : normal,
      );
    } catch (error) {
      return respondError(error instanceof Error ? error.message : "Revisá el carrito.", 409);
    }
    const verifiedTotal = totalProductos(priced);
    if (Math.abs(verifiedTotal - input.expectedTotal) > 0.005)
      return respondError(
        "La carta cambió de precio. Cerrá este paso, actualizá el menú y revisá el total antes de confirmar.",
        409,
      );
    // El envío lo decide el servidor; si no coincide con lo que vio el cliente, se le muestra el nuevo.
    let envio: CotizacionEnvio | undefined;
    if (input.tipo === "delivery") {
      envio = await cotizarEnvio(db, tenant, input.direccion);
      if (envio.costo !== (input.expectedEnvio ?? null))
        return NextResponse.json(
          {
            error:
              envio.costo == null
                ? "El envío a esta dirección quedó a confirmar por WhatsApp. Revisalo y volvé a confirmar."
                : "El costo de envío se actualizó. Revisá el total y volvé a confirmar.",
            envio,
          },
          { status: 409 },
        );
    }
    const checkout: CheckoutDetails = {
      version: 1,
      telefono: input.telefono,
      direccion: input.tipo === "delivery" ? input.direccion : null,
      referencia: input.tipo === "delivery" ? input.referencia || null : null,
      pago: input.pago,
      requestHash,
      ...(input.mostrador ? { origen: "mostrador" as const } : {}),
      ...(envio ? { envio } : {}),
    };
    // El comprobante es opcional: si el cliente lo subió, queda asociado al pedido.
    if (
      input.pago === "transferencia" &&
      input.comprobante &&
      (await existeComprobante(db, tenant.id, input.requestId))
    )
      checkout.comprobante = rutaComprobante(tenant.id, input.requestId);
    const costoEnvio = envio?.costo ?? null;
    const items = attachCheckout(priced, checkout);
    // UUID estable evita pedidos duplicados en reintentos. La restricción (tenant_id,num)
    // resuelve colisiones de numeración con otros dispositivos o con la RPC existente.
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data: last, error: lastError } = await db
        .from("pedidos")
        .select("num")
        .eq("tenant_id", tenant.id)
        .order("num", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastError) throw lastError;
      const num = (last?.num ?? 0) + 1;
      const ahora = new Date().toISOString();
      const { error } = await db.from("pedidos").insert({
        id: input.requestId,
        tenant_id: tenant.id,
        num,
        nombre: input.nombre,
        tipo: input.tipo,
        // Venta ya entregada fuera del sistema: entra cerrada, sin pasar por cocina.
        estado: input.mostrador && input.yaEntregado ? "entregado" : "nuevo",
        ...(input.mostrador && input.yaEntregado
          ? { hora_confirmado: ahora, hora_entregado: ahora }
          : {}),
        origen: input.mostrador ? (input.canal ?? "mostrador") : "web",
        items: items as unknown as Json,
        costo_envio: costoEnvio,
      });
      if (!error) return responseFor(num, input.nombre, input.tipo, items, checkout, costoEnvio);
      // El stock se controla en la base, en la misma transacción que el pedido.
      if (error.message?.includes("STOCK_INSUFICIENTE"))
        return NextResponse.json(
          {
            error: input.mostrador
              ? mensajeStock(error.message)
              : "Ahora no nos alcanza el stock para preparar este pedido completo. Probá con menos unidades u otra opción, o escribinos por WhatsApp.",
            sinStock: true,
          },
          { status: 409 },
        );
      if (error.code !== "23505") throw error;
      const duplicate = await findExisting();
      if (duplicate) return duplicate;
    }
    return respondError(
      "Hay varios pedidos entrando. Reintentá para recuperar o guardar el tuyo.",
      503,
    );
  } catch {
    return respondError(
      "No se pudo confirmar el registro. Reintentá con los mismos datos; no se duplicará el pedido.",
      503,
    );
  }
}
