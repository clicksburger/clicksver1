import type { EstadoPedido } from "@/constants/order-states";
import type { RolStaff } from "@/constants/roles";
import type { CarruselConfig } from "@/features/menu/carrusel";

export interface Tenant {
  id: string;
  slug: string;
  nombre: string;
  colorPrimario: string;
  colorFondo: string;
  colorSurface: string;
  colorTexto: string;
  logoUrl: string | null;
  activo: boolean;
  horarios: HorarioDia[] | null;
  /** Carrusel de la carta: modo del día y productos de cada carrusel. */
  carrusel: CarruselConfig;
  envio: EnvioConfig | null;
}

/** Tramo de precio: se cobra `costo` si la distancia es <= `hastaKm`. */
export interface TramoEnvio {
  hastaKm: number;
  costo: number;
}

/** Configuración de envío del local. Más allá del último tramo, el envío queda a confirmar. */
export interface EnvioConfig {
  direccion: string;
  lat: number | null;
  lng: number | null;
  tramos: TramoEnvio[];
}

export type MotivoEnvioAConfirmar = "fuera_de_rango" | "no_encontrada" | "no_disponible";

/** Resultado de calcular el envío de una dirección (lo decide siempre el servidor). */
export type CotizacionEnvio =
  | {
      estado: "calculado";
      costo: number;
      km: number;
      direccion: string;
      lat: number;
      lng: number;
    }
  | {
      estado: "a_confirmar";
      motivo: MotivoEnvioAConfirmar;
      costo: null;
      km: number | null;
      direccion: string | null;
      lat: number | null;
      lng: number | null;
    };

export interface HorarioDia {
  dia: number; // 0=Domingo .. 6=Sábado
  abierto: boolean;
  abre: string; // "HH:MM"
  cierra: string; // "HH:MM"
}

export interface MenuVariant {
  id: string;
  menuItemId: string;
  label: string;
  precio: number;
  orden: number;
}

export interface MenuItem {
  id: string;
  tenantId: string;
  nombre: string;
  descripcion: string | null;
  precio: number | null;
  categoria: string;
  categoriaId: string | null;
  imagenUrl: string | null;
  activo: boolean;
  destacado: boolean;
  /** Último día comercial (YYYY-MM-DD, Buenos Aires) en que se ofrece. null = sin vencimiento. */
  vigenteHasta: string | null;
  orden: number;
  variantes: MenuVariant[];
}

export interface Categoria {
  id: string;
  tenantId: string;
  nombre: string;
  orden: number;
}

export type TipoPedido = "delivery" | "salon" | "takeaway";

export interface PedidoItem {
  itemId: string;
  nombre: string;
  variante: string | null;
  cantidad: number;
  precio: number;
  obs?: string;
  checkout?: CheckoutDetails;
}

export interface CheckoutDetails {
  version: 1;
  /** Vacío en pedidos de mostrador cargados sin teléfono. */
  telefono: string;
  /** "mostrador": lo cargó la caja; no pasa por WhatsApp. Sin valor: pedido online. */
  origen?: "mostrador";
  direccion: string | null;
  referencia: string | null;
  pago: "efectivo" | "transferencia";
  requestHash: string;
  /** Solo delivery (pedidos nuevos): cómo se calculó el envío al confirmar. */
  envio?: CotizacionEnvio;
  /** Ruta del comprobante de transferencia en el bucket privado (si lo adjuntó). */
  comprobante?: string;
}

export interface Pedido {
  id: string;
  tenantId: string;
  num: number;
  estado: EstadoPedido;
  tipo: TipoPedido;
  nombre: string | null;
  items: PedidoItem[];
  demora: number | null;
  horaConfirmado: string | null;
  horaEntregado: string | null;
  /** Cuándo se rechazó (null si no está rechazado). */
  horaRechazado: string | null;
  motivoRechazo: string | null;
  creadoEn: string;
  /** null = no aplica o envío a confirmar. */
  costoEnvio: number | null;
  checkout?: CheckoutDetails;
  /** Por dónde entró: la web, el local (mostrador) o WhatsApp. */
  origen: OrigenPedido;
}

export type OrigenPedido = "web" | "mostrador" | "whatsapp";

export interface Membership {
  id: string;
  userId: string;
  tenantId: string;
  rol: RolStaff;
}
