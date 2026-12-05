import Image from "next/image";
import type { CSSProperties } from "react";
import "./garabatos.css";

/**
 * Los dos personajes de Clicks caminando con sus burgers. Se pueden poner en
 * cualquier parte: en línea, o encima de algo con position: relative usando
 * x / y (cualquier medida CSS). Animación: pasito de caminata (rebote +
 * balanceo) y las llamas de atrás titilan con el brillo.
 *
 *   <MascotasClicks />                                  ← en línea, 180 px
 *   <MascotasClicks x="40%" y="auto" size={200} />      ← encima del contenedor
 *   <MascotasClicks size="min(34vw, 160px)" espejo />   ← mirando al otro lado
 */
export function MascotasClicks({
  x,
  y,
  abajo,
  size = 180,
  espejo = false,
  retraso = 0,
  className,
  style,
  priority = false,
}: {
  x?: string;
  y?: string;
  /** Distancia al borde de abajo (en vez de y). */
  abajo?: string;
  size?: number | string;
  espejo?: boolean;
  retraso?: number;
  className?: string;
  style?: CSSProperties;
  priority?: boolean;
}) {
  const posicionado = x !== undefined || y !== undefined || abajo !== undefined;
  return (
    <span
      aria-hidden="true"
      className={`mascotas-clicks${posicionado ? "is-abs" : ""}${className ? ` ${className}` : ""}`}
      style={
        {
          width: typeof size === "number" ? `${size}px` : size,
          left: x,
          top: y,
          bottom: abajo,
          "--g-flip": espejo ? -1 : 1,
          "--g-delay": `${retraso}s`,
          ...style,
        } as CSSProperties
      }
    >
      <Image
        src="/img/mascotas-clicks.png"
        alt=""
        width={640}
        height={587}
        sizes="(max-width: 700px) 40vw, 240px"
        priority={priority}
        draggable={false}
      />
    </span>
  );
}
