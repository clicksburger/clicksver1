import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const load = (file, overrides = {}) => {
  const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require: (name) => (name.endsWith(".css") ? {} : (overrides[name] ?? require(name))),
    Intl,
    Date,
  });
  return exports;
};
const tarifas = load("src/features/envios/tarifas.ts");
const helpers = load("src/features/orders/ticket.ts", { "@/features/envios/tarifas": tarifas });
const base = {
  num: 99,
  tipo: "delivery",
  nombre: "Cliente de prueba",
  estado: "listo",
  creadoEn: "2026-10-30T02:50:00Z",
  horaConfirmado: "2026-10-30T02:55:00Z",
  demora: 15,
  items: [
    { nombre: "Burger", cantidad: 2, precio: 14000, variante: "Doble", obs: "Sin cebolla" },
    { nombre: "Papas", cantidad: 1, precio: 3500, variante: null },
  ],
  checkout: {
    version: 1,
    telefono: "3515550100",
    direccion: "Calle de prueba 123, Córdoba",
    referencia: "Timbre A",
    pago: "transferencia",
  },
};
const result = helpers.ticketSummary(base);
assert.equal(result.productsTotal, 31500);
assert.equal(result.units, 3);
assert.equal(result.missingAddress, false);
assert.ok(result.created.includes("29/10/26"));
assert.ok(result.estimated.includes("30/10/26"));
assert.ok(result.estimated.includes("00:10"));
assert.equal(helpers.ticketSummary({ ...base, checkout: undefined }).missingAddress, true);
assert.equal(
  helpers.ticketSummary({ ...base, tipo: "takeaway", checkout: undefined }).missingAddress,
  false,
);
assert.equal(helpers.ticketSummary({ ...base, horaConfirmado: null }).estimated, null);
const { Ticket, TicketCocina } = load("src/features/orders/components/Ticket.tsx", {
  "@/lib/format": { formatPrecio: (n) => `$${n}` },
  "../ticket": helpers,
  "@/features/envios/tarifas": tarifas,
});
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const html = renderToStaticMarkup(
  React.createElement(Ticket, { pedido: base, tenantNombre: "Clicks Burger" }),
);
for (const text of [
  "3515550100",
  "Calle de prueba 123",
  "Timbre A",
  "Transferencia",
  "31500",
  "28000",
  "3500",
  "Sin cebolla",
  "Doble",
  "Envío a confirmar",
  "Cliente P.",
])
  assert.ok(html.includes(text), `Falta ${text} en el ticket`);
// Lo que el local pidió sacar del ticket.
for (const text of [
  "Pedidos:",
  "Comprobante de pedido",
  "Ingresó",
  "Estado:",
  "CLIENTE Y ENTREGA",
  "Pago pendiente",
  "renglones",
  "Revisar productos",
  "Cliente de prueba",
])
  assert.ok(!html.includes(text), `No debería decir ${text}`);
// Por ahora se imprime un solo ticket: el del cliente/reparto (la comanda de cocina espera).
const papers = html.split('class="ticket-paper ').slice(1);
assert.equal(papers.length, 1, "Se imprime un solo ticket");
assert.ok(papers[0].startsWith("ticket-customer"));
assert.ok(!html.includes("COCINA"));
assert.ok(papers[0].includes("Repartidor"));
// La comanda de cocina queda lista para activarla: sin precios ni teléfono.
const cocina = renderToStaticMarkup(
  React.createElement(TicketCocina, { pedido: base, summary: helpers.ticketSummary(base) }),
);
assert.ok(cocina.includes("COCINA") && cocina.includes("Sin cebolla"));
assert.ok(!cocina.includes("$") && !cocina.includes("3515550100"));
// Retiro en el local: sin teléfono ni dirección, con el tipo de entrega marcado.
const retiro = renderToStaticMarkup(
  React.createElement(Ticket, {
    pedido: { ...base, tipo: "takeaway", nombre: "CHUPETOLFO", costoEnvio: null },
    tenantNombre: "Clicks Burger",
  }),
);
assert.ok(retiro.includes("RETIRO EN EL LOCAL"));
assert.ok(retiro.includes("CHUPETOLFO"));
for (const text of ["3515550100", "Calle de prueba", "Repartidor", "El cliente retira"])
  assert.ok(!retiro.includes(text), `El ticket de retiro no debería decir ${text}`);
// Nombre resumido.
assert.equal(helpers.nombreCorto("Ana María López"), "Ana L.");
assert.equal(helpers.nombreCorto("  juan   "), "juan");
assert.equal(helpers.nombreCorto(null), "Cliente");
assert.ok(helpers.nombreCorto("Bartolomeoooooooooooooo Pérez").length <= 20);
const legacy = renderToStaticMarkup(
  React.createElement(Ticket, {
    pedido: { ...base, checkout: undefined },
    tenantNombre: "Clicks Burger",
  }),
);
assert.ok(legacy.includes("Confirmar dirección y contacto con caja"));

console.log(
  "Ticket: ticket de cliente/reparto (comanda de cocina lista, sin imprimir), nombre resumido, totales, datos de reparto y pedidos antiguos verificados.",
);
