"use client";

import { useEffect } from "react";
import { Printer, X } from "lucide-react";
import { formatPrecio } from "@/lib/format";
import { ticketSummary } from "../ticket";
import { formatKm, mapsUrl } from "@/features/envios/tarifas";
import type { Pedido } from "@/types/domain";
import "./ticket.css";

const TIPO_LABEL: Record<string, string> = {
  delivery: "ENVÍO A DOMICILIO",
  salon: "SALÓN",
  takeaway: "RETIRO EN EL LOCAL",
};

type Summary = ReturnType<typeof ticketSummary>;

/**
 * Imprime dos tickets en un solo trabajo de impresión, con corte de página entre ellos:
 *  1. Comanda de cocina (queda en Clicks): productos y observaciones, sin precios.
 *  2. Ticket del cliente (retiro) o del reparto (delivery): precios, total y pago;
 *     en delivery además teléfono, dirección, mapa y datos para el repartidor.
 */
export function Ticket({
  pedido,
  tenantNombre,
  autoPrint = true,
}: {
  pedido: Pedido;
  tenantNombre: string;
  autoPrint?: boolean;
}) {
  const summary = ticketSummary(pedido);
  useEffect(() => {
    if (!autoPrint) return;
    const timer = setTimeout(() => window.print(), 450);
    return () => clearTimeout(timer);
  }, [autoPrint, pedido.id]);
  useEffect(() => {
    const previous = document.title;
    document.title = `${tenantNombre} - Pedido #${pedido.num}`;
    return () => {
      document.title = previous;
    };
  }, [pedido.num, tenantNombre]);
  return (
    <main className="ticket-page">
      <nav className="ticket-controls no-print" aria-label="Opciones de impresión">
        <button type="button" onClick={() => window.print()}>
          <Printer size={18} />
          Imprimir tickets
        </button>
        <button type="button" onClick={() => window.close()}>
          <X size={18} />
          Cerrar
        </button>
      </nav>
      <p className="ticket-print-hint no-print">
        Se imprimen dos tickets: primero la comanda de cocina y después el del{" "}
        {summary.delivery ? "reparto" : "cliente"}. Formato para papel térmico de 80 mm: en la
        ventana de impresión elegí tu impresora y desactivá los encabezados y pies del navegador.
      </p>
      <TicketCocina pedido={pedido} summary={summary} />
      <TicketCliente pedido={pedido} summary={summary} tenantNombre={tenantNombre} />
    </main>
  );
}

function Encabezado({ pedido, copia, marca }: { pedido: Pedido; copia?: string; marca?: string }) {
  return (
    <header>
      {marca && <p className="ticket-brand">{marca}</p>}
      {copia && <p className="ticket-copy">{copia}</p>}
      <h1 className="ticket-number">#{pedido.num}</h1>
      <p className="ticket-type">{TIPO_LABEL[pedido.tipo] ?? pedido.tipo}</p>
    </header>
  );
}

/** Comanda: lo que necesita la cocina. Grande y sin precios. */
function TicketCocina({ pedido, summary }: { pedido: Pedido; summary: Summary }) {
  return (
    <article
      className="ticket-paper ticket-kitchen"
      aria-label={`Comanda de cocina del pedido ${pedido.num}`}
    >
      <Encabezado pedido={pedido} copia="COCINA" />
      <section className="ticket-section">
        <p className="ticket-customer-name">{summary.nombre}</p>
      </section>
      <ul className="ticket-kitchen-items">
        {pedido.items.map((item, index) => (
          <li key={index}>
            <span className="ticket-kitchen-qty">{item.cantidad}×</span>
            <div>
              <p className="ticket-product-name">{item.nombre}</p>
              {item.variante && <p className="ticket-kitchen-variant">{item.variante}</p>}
              {item.obs && <p className="ticket-note">Obs.: {item.obs}</p>}
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

/** Ticket que se entrega: al cliente si retira, o viaja con el pedido si es delivery. */
function TicketCliente({
  pedido,
  summary,
  tenantNombre,
}: {
  pedido: Pedido;
  summary: Summary;
  tenantNombre: string;
}) {
  const pago = pedido.checkout
    ? pedido.checkout.pago === "efectivo"
      ? "Efectivo"
      : "Transferencia"
    : "No informada";
  return (
    <article
      className="ticket-paper ticket-customer"
      aria-label={`Ticket ${summary.delivery ? "de reparto" : "del cliente"} del pedido ${pedido.num}`}
    >
      <Encabezado pedido={pedido} marca={tenantNombre} />
      <section className="ticket-section" aria-label="Cliente">
        <p className="ticket-customer-name">{summary.nombre}</p>
        {summary.delivery && (
          <>
            <p>
              <strong>Teléfono:</strong> {pedido.checkout?.telefono || "No informado"}
            </p>
            <p>
              <strong>Dirección:</strong> {pedido.checkout?.direccion || "No informada"}
            </p>
            {pedido.checkout?.referencia && (
              <p>
                <strong>Referencia:</strong> {pedido.checkout.referencia}
              </p>
            )}
            {summary.missingAddress && (
              <p className="ticket-warning">
                Confirmar dirección y contacto con caja antes de despachar.
              </p>
            )}
          </>
        )}
      </section>
      <table className="ticket-items">
        <thead>
          <tr>
            <th>Cant.</th>
            <th>Detalle</th>
            <th>Importe</th>
          </tr>
        </thead>
        <tbody>
          {pedido.items.map((item, index) => (
            <tr key={index}>
              <td>{item.cantidad}×</td>
              <td>
                <p className="ticket-product-name">{item.nombre}</p>
                {item.variante && <p className="ticket-variant">{item.variante}</p>}
                <p className="ticket-unit-price">Unidad: {formatPrecio(item.precio)}</p>
                {item.obs && <p className="ticket-note">Obs.: {item.obs}</p>}
              </td>
              <td>{formatPrecio(item.precio * item.cantidad)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="ticket-section" aria-label="Totales y pago">
        <div className="ticket-total">
          <span>Total productos</span>
          <span>{formatPrecio(summary.productsTotal)}</span>
        </div>
        {summary.delivery &&
          (summary.envioPendiente ? (
            <p className="ticket-warning">
              Envío a confirmar con el cliente. No está incluido en el total.
            </p>
          ) : (
            <>
              <div className="ticket-total">
                <span>
                  Envío
                  {summary.envioInfo?.estado === "calculado"
                    ? ` (${formatKm(summary.envioInfo.km)})`
                    : ""}
                </span>
                <span>{formatPrecio(summary.envio ?? 0)}</span>
              </div>
              <div className="ticket-total ticket-grand-total">
                <span>TOTAL A COBRAR</span>
                <span>{formatPrecio(summary.total)}</span>
              </div>
            </>
          ))}
        <p>
          <strong>Forma de pago:</strong> {pago}
        </p>
      </section>
      {summary.delivery && (
        <section className="ticket-section" aria-label="Datos para el reparto">
          <h2>COMPLETAR EN CAJA ANTES DE SALIR</h2>
          {summary.envioPendiente && (
            <>
              <p>Envío acordado: $ __________________</p>
              <p>Total a cobrar: $ __________________</p>
            </>
          )}
          {summary.envioInfo?.lat != null && summary.envioInfo.lng != null && (
            <p className="ticket-small">
              Mapa: {mapsUrl(summary.envioInfo.lat, summary.envioInfo.lng)}
            </p>
          )}
          <p>Repartidor/a: _____________________</p>
        </section>
      )}
      <footer className="ticket-footer">
        <p>Gracias por elegir {tenantNombre}.</p>
      </footer>
    </article>
  );
}
