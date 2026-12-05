import type { CSSProperties } from "react";
import "./garabatos.css";

/**
 * Dibujitos de la marca (llamas, rayitos, fuego y chispas, como en los flyers)
 * para poner en cualquier parte, cada uno con su animación.
 *
 * Uso:
 *   <Garabato tipo="fuego" />                                   ← en línea con el texto
 *   <Garabato tipo="rayos" x="100%" y="-20%" size={34} />       ← encima de algo con position: relative
 *   <Garabato tipo="llamas" x="-70%" y="10%" espejo rotar={-6} retraso={0.4} />
 *
 * x / y: posición (cualquier medida CSS) dentro del contenedor posicionado más cercano.
 * size: ancho en px o cualquier medida CSS (ej. "0.6em" para que siga al texto).
 * Son decorativos: no reciben clics ni los leen los lectores de pantalla.
 */
export type TipoGarabato = "llamas" | "rayos" | "fuego" | "chispas";

const OSCURO = "#131e24";
const AMARILLO = "#ffd21c";

function Dibujo({ tipo }: { tipo: TipoGarabato }) {
  switch (tipo) {
    case "rayos":
      // Tres trazos de énfasis, como los del cartel "Semana de la Hamburguesa".
      return (
        <svg viewBox="0 0 48 60" fill="none" strokeLinecap="round">
          {(
            [
              [12, 15, 26, 5],
              [16, 30, 34, 30],
              [12, 45, 26, 55],
            ] as const
          ).map(([x1, y1, x2, y2], i) => (
            <g key={i} className="g-rayo" style={{ "--i": i } as CSSProperties}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={OSCURO} strokeWidth="10" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={AMARILLO} strokeWidth="5.5" />
            </g>
          ))}
        </svg>
      );
    case "llamas":
      // Llamas de velocidad que salen hacia atrás (izquierda).
      return (
        <svg
          viewBox="0 0 120 64"
          fill={AMARILLO}
          stroke={OSCURO}
          strokeWidth="3.5"
          strokeLinejoin="round"
        >
          <path
            className="g-llama"
            style={{ "--i": 0 } as CSSProperties}
            d="M118 10 C96 6 74 2 44 6 C62 10 72 14 58 17 C78 20 98 22 118 24 Z"
          />
          <path
            className="g-llama"
            style={{ "--i": 1 } as CSSProperties}
            d="M118 26 C90 24 60 22 18 30 C44 33 56 36 40 40 C66 42 94 42 118 40 Z"
          />
          <path
            className="g-llama"
            style={{ "--i": 2 } as CSSProperties}
            d="M118 44 C98 44 78 46 50 54 C66 55 74 57 62 61 C82 60 100 58 118 56 Z"
          />
        </svg>
      );
    case "fuego":
      // El fueguito del logo.
      return (
        <svg viewBox="0 0 40 56">
          <defs>
            <linearGradient id="g-fuego-ext" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="#e8641c" />
              <stop offset="0.55" stopColor="#ff4b1f" />
              <stop offset="1" stopColor="#ffb21c" />
            </linearGradient>
          </defs>
          <path
            className="g-fuego-ext"
            fill="url(#g-fuego-ext)"
            stroke={OSCURO}
            strokeWidth="2"
            d="M21 2 C27 13 38 20 36 36 C35 48 28 54 20 54 C11 54 4 47 4 37 C4 28 10 23 12 13 C16 19 17 23 19 25 C22 17 22 9 21 2 Z"
          />
          <path
            className="g-fuego-int"
            fill={AMARILLO}
            d="M20 24 C24 31 29 35 28 42 C27 48 24 51 20 51 C15 51 12 47 12 42 C12 37 15 34 16 29 C18 32 19 33 20 34 C21 30 21 27 20 24 Z"
          />
        </svg>
      );
    case "chispas":
      return (
        <svg
          viewBox="0 0 60 60"
          fill={AMARILLO}
          stroke={OSCURO}
          strokeWidth="2"
          strokeLinejoin="round"
        >
          {(
            [
              [20, 22, 13],
              [44, 12, 8],
              [42, 44, 10],
            ] as const
          ).map(([cx, cy, r], i) => (
            <path
              key={i}
              className="g-chispa"
              style={{ "--i": i, transformOrigin: `${cx}px ${cy}px` } as CSSProperties}
              d={`M${cx} ${cy - r} Q${cx + r * 0.18} ${cy - r * 0.18} ${cx + r} ${cy} Q${cx + r * 0.18} ${cy + r * 0.18} ${cx} ${cy + r} Q${cx - r * 0.18} ${cy + r * 0.18} ${cx - r} ${cy} Q${cx - r * 0.18} ${cy - r * 0.18} ${cx} ${cy - r} Z`}
            />
          ))}
        </svg>
      );
  }
}

export function Garabato({
  tipo,
  x,
  y,
  size = 40,
  rotar = 0,
  espejo = false,
  retraso = 0,
  className,
  style,
}: {
  tipo: TipoGarabato;
  x?: string;
  y?: string;
  size?: number | string;
  rotar?: number;
  espejo?: boolean;
  retraso?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const posicionado = x !== undefined || y !== undefined;
  return (
    <span
      aria-hidden="true"
      className={`garabato garabato-${tipo}${posicionado ? "is-abs" : ""}${className ? ` ${className}` : ""}`}
      style={
        {
          width: typeof size === "number" ? `${size}px` : size,
          left: x,
          top: y,
          "--g-rot": `${rotar}deg`,
          "--g-flip": espejo ? -1 : 1,
          "--g-delay": `${retraso}s`,
          ...style,
        } as CSSProperties
      }
    >
      <Dibujo tipo={tipo} />
    </span>
  );
}
