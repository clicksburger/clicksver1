/**
 * Tipos generados desde Supabase (proyecto GestorPedidos).
 * Regenerar con: supabase gen types typescript  (o el conector de Supabase).
 * No editar a mano.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      caja_turnos: {
        Row: {
          abierto_en: string
          abierto_por: string
          abierto_por_email: string | null
          cerrado_en: string | null
          cerrado_por: string | null
          diferencia: number | null
          id: string
          monto_final: number | null
          monto_inicial: number
          nota_apertura: string | null
          nota_cierre: string | null
          pedidos_count: number | null
          tenant_id: string
          ventas: number | null
        }
        Insert: {
          abierto_en?: string
          abierto_por: string
          abierto_por_email?: string | null
          cerrado_en?: string | null
          cerrado_por?: string | null
          diferencia?: number | null
          id?: string
          monto_final?: number | null
          monto_inicial?: number
          nota_apertura?: string | null
          nota_cierre?: string | null
          pedidos_count?: number | null
          tenant_id: string
          ventas?: number | null
        }
        Update: {
          abierto_en?: string
          abierto_por?: string
          abierto_por_email?: string | null
          cerrado_en?: string | null
          cerrado_por?: string | null
          diferencia?: number | null
          id?: string
          monto_final?: number | null
          monto_inicial?: number
          nota_apertura?: string | null
          nota_cierre?: string | null
          pedidos_count?: number | null
          tenant_id?: string
          ventas?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "caja_turnos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias: {
        Row: {
          creado_en: string
          id: string
          nombre: string
          orden: number
          tenant_id: string
        }
        Insert: {
          creado_en?: string
          id?: string
          nombre: string
          orden?: number
          tenant_id: string
        }
        Update: {
          creado_en?: string
          id?: string
          nombre?: string
          orden?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categorias_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          creado_en: string
          id: string
          rol: Database["public"]["Enums"]["rol_staff"]
          tenant_id: string
          user_id: string
        }
        Insert: {
          creado_en?: string
          id?: string
          rol?: Database["public"]["Enums"]["rol_staff"]
          tenant_id: string
          user_id: string
        }
        Update: {
          creado_en?: string
          id?: string
          rol?: Database["public"]["Enums"]["rol_staff"]
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_items: {
        Row: {
          activo: boolean
          categoria: string
          categoria_id: string | null
          creado_en: string
          descripcion: string | null
          destacado: boolean
          id: string
          imagen_url: string | null
          nombre: string
          orden: number
          precio: number | null
          tenant_id: string
          vigente_hasta: string | null
        }
        Insert: {
          activo?: boolean
          categoria?: string
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          destacado?: boolean
          id?: string
          imagen_url?: string | null
          nombre: string
          orden?: number
          precio?: number | null
          tenant_id: string
          vigente_hasta?: string | null
        }
        Update: {
          activo?: boolean
          categoria?: string
          categoria_id?: string | null
          creado_en?: string
          descripcion?: string | null
          destacado?: boolean
          id?: string
          imagen_url?: string | null
          nombre?: string
          orden?: number
          precio?: number | null
          tenant_id?: string
          vigente_hasta?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_variants: {
        Row: {
          creado_en: string
          id: string
          label: string
          menu_item_id: string
          orden: number
          precio: number
          tenant_id: string
        }
        Insert: {
          creado_en?: string
          id?: string
          label: string
          menu_item_id: string
          orden?: number
          precio: number
          tenant_id: string
        }
        Update: {
          creado_en?: string
          id?: string
          label?: string
          menu_item_id?: string
          orden?: number
          precio?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_variants_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_variants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos: {
        Row: {
          costo_envio: number | null
          creado_en: string
          demora: number | null
          estado: string
          hora_confirmado: string | null
          hora_entregado: string | null
          hora_listo: string | null
          hora_rechazado: string | null
          id: string
          items: Json
          motivo_rechazo: string | null
          nombre: string | null
          num: number
          origen: string
          tenant_id: string
          tipo: string
        }
        Insert: {
          costo_envio?: number | null
          creado_en?: string
          demora?: number | null
          estado?: string
          hora_confirmado?: string | null
          hora_entregado?: string | null
          hora_listo?: string | null
          hora_rechazado?: string | null
          id?: string
          items?: Json
          motivo_rechazo?: string | null
          nombre?: string | null
          num: number
          origen?: string
          tenant_id: string
          tipo?: string
        }
        Update: {
          costo_envio?: number | null
          creado_en?: string
          demora?: number | null
          estado?: string
          hora_confirmado?: string | null
          hora_entregado?: string | null
          hora_listo?: string | null
          hora_rechazado?: string | null
          id?: string
          items?: Json
          motivo_rechazo?: string | null
          nombre?: string | null
          num?: number
          origen?: string
          tenant_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          creado_en: string
          user_id: string
        }
        Insert: {
          creado_en?: string
          user_id: string
        }
        Update: {
          creado_en?: string
          user_id?: string
        }
        Relationships: []
      }
      stock_config: {
        Row: {
          activo_desde: string | null
          actualizado_en: string
          bloquear_sin_stock: boolean
          tenant_id: string
        }
        Insert: {
          activo_desde?: string | null
          actualizado_en?: string
          bloquear_sin_stock?: boolean
          tenant_id: string
        }
        Update: {
          activo_desde?: string | null
          actualizado_en?: string
          bloquear_sin_stock?: boolean
          tenant_id?: string
        }
        Relationships: []
      }
      stock_equivalencias: {
        Row: {
          factor: number
          id: string
          insumo_id: string
          tenant_id: string
          unidad: string
        }
        Insert: {
          factor: number
          id?: string
          insumo_id: string
          tenant_id: string
          unidad: string
        }
        Update: {
          factor?: number
          id?: string
          insumo_id?: string
          tenant_id?: string
          unidad?: string
        }
        Relationships: []
      }
      stock_insumos: {
        Row: {
          activo: boolean
          clave: string
          comprometido: number
          contado_en: string | null
          creado_en: string
          existencia: number
          id: string
          minimo: number | null
          nombre: string
          orden: number
          tenant_id: string
          unidad: string
          version: number
        }
        Insert: {
          activo?: boolean
          clave: string
          comprometido?: number
          contado_en?: string | null
          creado_en?: string
          existencia?: number
          id?: string
          minimo?: number | null
          nombre: string
          orden?: number
          tenant_id: string
          unidad: string
          version?: number
        }
        Update: {
          activo?: boolean
          clave?: string
          comprometido?: number
          contado_en?: string | null
          creado_en?: string
          existencia?: number
          id?: string
          minimo?: number | null
          nombre?: string
          orden?: number
          tenant_id?: string
          unidad?: string
          version?: number
        }
        Relationships: []
      }
      stock_movimientos: {
        Row: {
          cantidad_cargada: number | null
          comprometido_final: number
          creado_en: string
          delta_comprometido: number
          delta_existencia: number
          existencia_final: number
          fecha: string | null
          id: number
          insumo_id: string
          motivo: string | null
          nota: string | null
          operacion_id: string | null
          pedido_id: string | null
          pedido_num: number | null
          tenant_id: string
          tipo: string
          unidad_cargada: string | null
          usuario_email: string | null
          usuario_id: string | null
          version: number
        }
        Insert: {
          cantidad_cargada?: number | null
          comprometido_final: number
          creado_en?: string
          delta_comprometido?: number
          delta_existencia?: number
          existencia_final: number
          fecha?: string | null
          id?: number
          insumo_id: string
          motivo?: string | null
          nota?: string | null
          operacion_id?: string | null
          pedido_id?: string | null
          pedido_num?: number | null
          tenant_id: string
          tipo: string
          unidad_cargada?: string | null
          usuario_email?: string | null
          usuario_id?: string | null
          version: number
        }
        Update: {
          cantidad_cargada?: number | null
          comprometido_final?: number
          creado_en?: string
          delta_comprometido?: number
          delta_existencia?: number
          existencia_final?: number
          fecha?: string | null
          id?: number
          insumo_id?: string
          motivo?: string | null
          nota?: string | null
          operacion_id?: string | null
          pedido_id?: string | null
          pedido_num?: number | null
          tenant_id?: string
          tipo?: string
          unidad_cargada?: string | null
          usuario_email?: string | null
          usuario_id?: string | null
          version?: number
        }
        Relationships: []
      }
      stock_operaciones: {
        Row: {
          creado_en: string
          id: string
          resultado: Json | null
          tenant_id: string
          tipo: string
          usuario_id: string | null
        }
        Insert: {
          creado_en?: string
          id: string
          resultado?: Json | null
          tenant_id: string
          tipo: string
          usuario_id?: string | null
        }
        Update: {
          creado_en?: string
          id?: string
          resultado?: Json | null
          tenant_id?: string
          tipo?: string
          usuario_id?: string | null
        }
        Relationships: []
      }
      stock_pedidos: {
        Row: {
          actualizado_en: string
          composicion: Json
          consumido: Json
          estado: string
          necesario: Json
          pedido_id: string
          pedido_num: number | null
          pendientes: Json
          reservado: Json
          resoluciones: Json
          revisar: Json
          sobrante: Json
          tenant_id: string
        }
        Insert: {
          actualizado_en?: string
          composicion?: Json
          consumido?: Json
          estado?: string
          necesario?: Json
          pedido_id: string
          pedido_num?: number | null
          pendientes?: Json
          reservado?: Json
          resoluciones?: Json
          revisar?: Json
          sobrante?: Json
          tenant_id: string
        }
        Update: {
          actualizado_en?: string
          composicion?: Json
          consumido?: Json
          estado?: string
          necesario?: Json
          pedido_id?: string
          pedido_num?: number | null
          pendientes?: Json
          reservado?: Json
          resoluciones?: Json
          revisar?: Json
          sobrante?: Json
          tenant_id?: string
        }
        Relationships: []
      }
      stock_receta_insumos: {
        Row: {
          cantidad: number | null
          insumo_id: string
          receta_id: string
        }
        Insert: {
          cantidad?: number | null
          insumo_id: string
          receta_id: string
        }
        Update: {
          cantidad?: number | null
          insumo_id?: string
          receta_id?: string
        }
        Relationships: []
      }
      stock_recetas: {
        Row: {
          actualizado_en: string
          actualizado_por: string | null
          combo_cantidad: number | null
          combo_variante: string | null
          estado: string
          id: string
          igual_item_id: string | null
          igual_variante: string | null
          menu_item_id: string
          nota: string | null
          tenant_id: string
          tipo: string
          variante_id: string | null
          version: number
        }
        Insert: {
          actualizado_en?: string
          actualizado_por?: string | null
          combo_cantidad?: number | null
          combo_variante?: string | null
          estado?: string
          id?: string
          igual_item_id?: string | null
          igual_variante?: string | null
          menu_item_id: string
          nota?: string | null
          tenant_id: string
          tipo?: string
          variante_id?: string | null
          version?: number
        }
        Update: {
          actualizado_en?: string
          actualizado_por?: string | null
          combo_cantidad?: number | null
          combo_variante?: string | null
          estado?: string
          id?: string
          igual_item_id?: string | null
          igual_variante?: string | null
          menu_item_id?: string
          nota?: string | null
          tenant_id?: string
          tipo?: string
          variante_id?: string | null
          version?: number
        }
        Relationships: []
      }
      tenants: {
        Row: {
          activo: boolean
          admin_pass_hash: string | null
          admin_user: string | null
          color_fondo: string
          color_primario: string
          color_surface: string
          color_texto: string
          creado_en: string
          carrusel_config: Json | null
          envio_config: Json | null
          horarios: Json | null
          id: string
          logo_url: string | null
          nombre: string
          slug: string
        }
        Insert: {
          activo?: boolean
          admin_pass_hash?: string | null
          admin_user?: string | null
          color_fondo?: string
          color_primario?: string
          color_surface?: string
          color_texto?: string
          creado_en?: string
          carrusel_config?: Json | null
          envio_config?: Json | null
          horarios?: Json | null
          id?: string
          logo_url?: string | null
          nombre: string
          slug: string
        }
        Update: {
          activo?: boolean
          admin_pass_hash?: string | null
          admin_user?: string | null
          color_fondo?: string
          color_primario?: string
          color_surface?: string
          color_texto?: string
          creado_en?: string
          carrusel_config?: Json | null
          envio_config?: Json | null
          horarios?: Json | null
          id?: string
          logo_url?: string | null
          nombre?: string
          slug?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      crear_pedido: {
        Args: {
          p_tenant_id: string
          p_tipo: string
          p_nombre: string | null
          p_items: Json
        }
        Returns: number
      }
      caja_ventas: {
        Args: {
          p_tenant_id: string
          p_desde: string
          p_hasta?: string
        }
        Returns: {
          total: number
          cantidad: number
          envios: number
        }[]
      }
      cerrar_caja: {
        Args: {
          p_turno_id: string
          p_monto_final: number
          p_nota?: string
        }
        Returns: Database["public"]["Tables"]["caja_turnos"]["Row"]
      }
      stock_activar: {
        Args: {
          p_tenant: string
        }
        Returns: Json
      }
      stock_configurar: {
        Args: {
          p_tenant: string
          p_bloquear: boolean
        }
        Returns: undefined
      }
      stock_contar: {
        Args: {
          p_tenant: string
          p_operacion: string
          p_items: Json
          p_nota?: string | null
        }
        Returns: Json
      }
      stock_guardar_equivalencia: {
        Args: {
          p_tenant: string
          p_insumo: string
          p_unidad: string
          p_factor: number
        }
        Returns: undefined
      }
      stock_guardar_insumo: {
        Args: {
          p_tenant: string
          p_insumo: string
          p_nombre: string
          p_unidad: string
          p_minimo: number
          p_activo?: boolean | null
        }
        Returns: undefined
      }
      stock_guardar_receta: {
        Args: {
          p_tenant: string
          p_menu_item: string
          p_variante: string
          p_tipo: string
          p_estado: string
          p_insumos?: Json | null
          p_combo_cantidad?: number | null
          p_combo_variante?: string | null
          p_nota?: string | null
          p_igual_item?: string | null
          p_igual_variante?: string | null
        }
        Returns: Json
      }
      stock_ingresar: {
        Args: {
          p_tenant: string
          p_operacion: string
          p_items: Json
          p_fecha?: string | null
          p_nota?: string | null
        }
        Returns: Json
      }
      stock_merma: {
        Args: {
          p_tenant: string
          p_operacion: string
          p_insumo: string
          p_cantidad: number
          p_unidad: string
          p_motivo: string
          p_nota?: string | null
        }
        Returns: Json
      }
      stock_pausar: {
        Args: {
          p_tenant: string
        }
        Returns: undefined
      }
      stock_resolver_linea: {
        Args: {
          p_tenant: string
          p_pedido: string
          p_linea: string
          p_resolucion: Json
        }
        Returns: Json
      }
      stock_resolver_sobrante: {
        Args: {
          p_tenant: string
          p_operacion: string
          p_pedido: string
          p_insumo: string
          p_decision: string
        }
        Returns: Json
      }
      stock_venta_externa: {
        Args: {
          p_tenant: string
          p_operacion: string
          p_items: Json
          p_fecha?: string | null
          p_nota?: string | null
        }
        Returns: Json
      }
    }
    Enums: {
      rol_staff: "admin" | "cajero" | "cocina"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
