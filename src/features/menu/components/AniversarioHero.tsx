"use client";

import Image from "next/image";
import { ArrowDown, BookOpen, GlassWater, Store } from "lucide-react";
import { formatPrecio } from "@/lib/format";
import { ANIVERSARIO } from "../aniversario";
import { Garabato } from "./Garabato";
import { MascotasClicks } from "./MascotasClicks";
import "./aniversario.css";

/**
 * Portada del aniversario de Clicks (solo el 6/12): reemplaza la portada y el
 * carrusel de siempre. Las fotos salen de los flyers del evento, recortadas
 * sin el fondo rojo para que se apoyen sobre los colores de la marca.
 */
export function AniversarioHero({
  onPedir,
  onCartaCompleta,
}: {
  onPedir: () => void;
  /** Muestra la carta normal, para pedir algo fuera de la promo. */
  onCartaCompleta?: () => void;
}) {
  return (
    <>
      <section className="an-hero" aria-label="Aniversario de Clicks">
        <div className="an-hero-inner">
          <div className="an-copy">
            <p className="an-fecha">
              <span>6 de diciembre</span>
              <i aria-hidden="true" />
              <span>Desde las 19 hs</span>
            </p>
            <h1 aria-label="Estamos de aniversario: 1 año">
              <span className="an-h-chico" aria-hidden="true">
                Estamos de
              </span>
              <span className="an-h-grande" aria-hidden="true">
                Aniversario
                <Garabato tipo="rayos" x="calc(100% + 2px)" y="-28%" size="0.5em" rotar={-8} />
              </span>
            </h1>
            <p className="an-gracias">¡Gracias por acompañarnos!</p>
            <p className="an-vuelta">
              Un año desde la esperada vuelta. <strong>¡Vamos por más!</strong>
            </p>
            <div className="an-acciones">
              <div className="an-botones">
                <button type="button" className="cm-hero-cta" onClick={onPedir}>
                  Pedí tu Cheese <ArrowDown size={19} className="cm-hero-cta-arrow" />
                </button>
                {onCartaCompleta && (
                  <button type="button" className="an-carta-btn" onClick={onCartaCompleta}>
                    <BookOpen size={18} aria-hidden="true" /> Ver carta completa
                  </button>
                )}
              </div>
              <ul className="an-datos">
                <li>
                  <GlassWater size={16} aria-hidden="true" /> Hoy la casa invita los tragos
                </li>
                <li>
                  <Store size={16} aria-hidden="true" /> Solo take away, sin delivery
                </li>
              </ul>
            </div>
          </div>
          <div className="an-arte" aria-hidden="true">
            <span className="an-uno">1</span>
            <Image
              src="/img/aniv-burger-festejo.png"
              alt=""
              width={625}
              height={689}
              priority
              sizes="(max-width: 700px) 78vw, 560px"
              className="an-burger"
            />
            <Garabato tipo="llamas" x="6%" y="8%" size={64} rotar={-12} retraso={0.4} />
            <Garabato tipo="chispas" x="78%" y="2%" size={52} retraso={0.9} />
            <MascotasClicks className="an-duo" />
          </div>
        </div>
      </section>
      <section className="an-promo" aria-label="Promo aniversario">
        <div className="an-promo-inner">
          <div className="an-promo-copy">
            <span className="an-promo-tag">Promo aniversario</span>
            <h2>Solo por hoy</h2>
            <p>{ANIVERSARIO.descripcion}</p>
          </div>
          <div className="an-precios">
            {(
              [
                ["Cheese burger", "Simple", ANIVERSARIO.precios.simple],
                ["Cheese burger", "Doble", ANIVERSARIO.precios.doble],
              ] as const
            ).map(([nombre, tamano, precio]) => (
              <button key={tamano} type="button" className="an-precio" onClick={onPedir}>
                <span className="an-precio-nombre">
                  {nombre} <b>{tamano}</b>
                </span>
                <span className="an-precio-valor">{formatPrecio(precio ?? 0)}</span>
              </button>
            ))}
          </div>
          <div className="an-promo-foto" aria-hidden="true">
            <Image
              src="/img/aniv-burger-doble.png"
              alt=""
              fill
              sizes="(max-width: 700px) 60vw, 300px"
              className="an-promo-img"
            />
          </div>
        </div>
      </section>
    </>
  );
}
