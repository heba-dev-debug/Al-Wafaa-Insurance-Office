export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          at: string
          changed_fields: string[] | null
          id: number
          new_data: Json | null
          old_data: Json | null
          reason: string | null
          record_id: string | null
          staff_id: string | null
          table_name: string
        }
        Insert: {
          action: string
          at?: string
          changed_fields?: string[] | null
          id?: never
          new_data?: Json | null
          old_data?: Json | null
          reason?: string | null
          record_id?: string | null
          staff_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          at?: string
          changed_fields?: string[] | null
          id?: never
          new_data?: Json | null
          old_data?: Json | null
          reason?: string | null
          record_id?: string | null
          staff_id?: string | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      office_settings: {
        Row: {
          address: string | null
          created_at: string
          created_by: string | null
          default_currency: string
          escalate_after_unanswered: number
          id: string
          monthly_message_cap: number
          name: string
          phones: string[]
          reminder_send_time: string
          session_hours: number
          singleton: boolean
          sms_enabled: boolean
          updated_at: string | null
          updated_by: string | null
          whatsapp: string | null
          whatsapp_api_enabled: boolean
        }
        Insert: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          default_currency?: string
          escalate_after_unanswered?: number
          id?: string
          monthly_message_cap?: number
          name?: string
          phones?: string[]
          reminder_send_time?: string
          session_hours?: number
          singleton?: boolean
          sms_enabled?: boolean
          updated_at?: string | null
          updated_by?: string | null
          whatsapp?: string | null
          whatsapp_api_enabled?: boolean
        }
        Update: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          default_currency?: string
          escalate_after_unanswered?: number
          id?: string
          monthly_message_cap?: number
          name?: string
          phones?: string[]
          reminder_send_time?: string
          session_hours?: number
          singleton?: boolean
          sms_enabled?: boolean
          updated_at?: string | null
          updated_by?: string | null
          whatsapp?: string | null
          whatsapp_api_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "office_settings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "office_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          access: string
          activated_at: string | null
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          email: string | null
          extra_permissions: string[]
          id: string
          is_active: boolean
          last_login_at: string | null
          mfa_required: boolean
          name: string
          phone: string | null
          revoked_permissions: string[]
          role: string
          updated_at: string | null
          updated_by: string | null
          user_id: string | null
          username: string
        }
        Insert: {
          access?: string
          activated_at?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          extra_permissions?: string[]
          id?: string
          is_active?: boolean
          last_login_at?: string | null
          mfa_required?: boolean
          name: string
          phone?: string | null
          revoked_permissions?: string[]
          role: string
          updated_at?: string | null
          updated_by?: string | null
          user_id?: string | null
          username: string
        }
        Update: {
          access?: string
          activated_at?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          extra_permissions?: string[]
          id?: string
          is_active?: boolean
          last_login_at?: string | null
          mfa_required?: boolean
          name?: string
          phone?: string | null
          revoked_permissions?: string[]
          role?: string
          updated_at?: string | null
          updated_by?: string | null
          user_id?: string | null
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      all_e164: { Args: { p: string[] }; Returns: boolean }
      all_permissions: { Args: never; Returns: string[] }
      archive_record: {
        Args: { p_id: string; p_reason: string; p_table: unknown }
        Returns: boolean
      }
      audit_event: {
        Args: {
          p_action: string
          p_data?: Json
          p_reason?: string
          p_record?: string
          p_staff?: string
          p_table: string
        }
        Returns: undefined
      }
      current_staff_id: { Args: never; Returns: string }
      effective_permissions: {
        Args: { p_extra: string[]; p_revoked: string[]; p_role: string }
        Returns: string[]
      }
      has_permission: { Args: { p: string }; Returns: boolean }
      is_e164: { Args: { p: string }; Returns: boolean }
      my_permissions: { Args: never; Returns: string[] }
      normalize_ar: { Args: { p: string }; Returns: string }
      normalize_phone: { Args: { p: string }; Returns: string }
      normalize_plate: { Args: { p: string }; Returns: string }
      role_permissions: { Args: { p_role: string }; Returns: string[] }
      setup_data_table: {
        Args: { p_hidden?: string[]; p_table: unknown }
        Returns: undefined
      }
      staff_role: { Args: never; Returns: string }
      today_hebron: { Args: never; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
