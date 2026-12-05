import { BUSINESS_SLUG } from "./business";

/** Constructores de rutas tenant-aware. Evita strings sueltos por toda la app. */
export const routes = {
  /** La carta pública de Clicks vive en la raíz del sitio (la URL que se comparte). */
  menu: (slug: string) => (slug === BUSINESS_SLUG ? "/" : `/t/${slug}/menu`),
  login: (slug: string) => `/t/${slug}/login`,
  caja: (slug: string) => `/t/${slug}/caja`,
  cocina: (slug: string) => `/t/${slug}/cocina`,
  dashboard: (slug: string) => `/t/${slug}/dashboard`,
  settings: (slug: string) => `/t/${slug}/settings`,
  cierre: (slug: string) => `/t/${slug}/cierre`,
  stock: (slug: string) => `/t/${slug}/stock`,
  ticket: (slug: string, num: number) => `/t/${slug}/ticket?num=${num}`,
  superadmin: "/superadmin",
  superadminLogin: "/superadmin/login",
} as const;
