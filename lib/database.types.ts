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
      exchange_rates: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          ils_per_unit: number
          rate_on: string
          source: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: { currency: string; ils_per_unit: number; rate_on: string; source: string }
        Update: { archive_reason?: string | null; archived_at?: string | null }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          auth: string
          created_at: string
          created_by: string | null
          device: string | null
          endpoint: string
          id: string
          last_error: string | null
          last_sent_at: string | null
          p256dh: string
          staff_id: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: { auth: string; device?: string | null; endpoint: string; p256dh: string; staff_id: string }
        Update: { last_error?: string | null; last_sent_at?: string | null }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          at: string
          category: string | null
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
          category?: string | null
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
          category?: string | null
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
      cash_closings: {
        Row: {
          counted: Json
          created_at: string
          created_by: string | null
          date: string
          difference: Json
          expected: Json
          id: string
          note: string | null
          staff_id: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          counted: Json
          created_at?: string
          created_by?: string | null
          date: string
          difference: Json
          expected: Json
          id?: string
          note?: string | null
          staff_id: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          counted?: Json
          created_at?: string
          created_by?: string | null
          date?: string
          difference?: Json
          expected?: Json
          id?: string
          note?: string | null
          staff_id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_closings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_closings_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_closings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      column_mappings: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          fingerprint: string
          id: string
          mapping: Json
          name: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          fingerprint: string
          id?: string
          mapping: Json
          name: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          fingerprint?: string
          id?: string
          mapping?: Json
          name?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "column_mappings_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "column_mappings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "column_mappings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      confirmation_links: {
        Row: {
          answered: string | null
          answered_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          expires_at: string
          id: string
          reminder_id: string | null
          revoked_at: string | null
          subject_id: string
          subject_type: string
          token_hash: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          answered?: string | null
          answered_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          expires_at: string
          id?: string
          reminder_id?: string | null
          revoked_at?: string | null
          subject_id: string
          subject_type: string
          token_hash: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          answered?: string | null
          answered_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          reminder_id?: string | null
          revoked_at?: string | null
          subject_id?: string
          subject_type?: string
          token_hash?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "confirmation_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "confirmation_links_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "confirmation_links_reminder_id_fkey"
            columns: ["reminder_id"]
            isOneToOne: false
            referencedRelation: "reminders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "confirmation_links_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_logs: {
        Row: {
          at: string
          created_at: string
          created_by: string | null
          customer_id: string
          follow_up_id: string | null
          id: string
          kind: string
          next_on: string | null
          next_step: string | null
          note: string | null
          outcome: string
          staff_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          at?: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          follow_up_id?: string | null
          id?: string
          kind: string
          next_on?: string | null
          next_step?: string | null
          note?: string | null
          outcome: string
          staff_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          at?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          follow_up_id?: string | null
          id?: string
          kind?: string
          next_on?: string | null
          next_step?: string | null
          note?: string | null
          outcome?: string
          staff_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_logs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_logs_follow_up_id_fkey"
            columns: ["follow_up_id"]
            isOneToOne: false
            referencedRelation: "follow_up_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_logs_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_logs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_identities: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          id_type: string
          last4: string
          number_enc: string
          number_hash: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          id_type: string
          last4: string
          number_enc: string
          number_hash: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          id_type?: string
          last4?: string
          number_enc?: string
          number_hash?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_identities_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_identities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_identities_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_identities_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_phones: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          is_primary: boolean
          label: string | null
          on_whatsapp: boolean | null
          phone: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          is_primary?: boolean
          label?: string | null
          on_whatsapp?: boolean | null
          phone: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          is_primary?: boolean
          label?: string | null
          on_whatsapp?: boolean | null
          phone?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_phones_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_phones_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_phones_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_phones_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          area: string | null
          consent_at: string | null
          created_at: string
          created_by: string | null
          email: string | null
          full_name: string
          id: string
          merged_into_id: string | null
          name_norm: string | null
          notes: string | null
          number: string
          referral_source_id: string | null
          updated_at: string | null
          updated_by: string | null
          whatsapp_consent: boolean
        }
        Insert: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          area?: string | null
          consent_at?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name: string
          id?: string
          merged_into_id?: string | null
          name_norm?: string | null
          notes?: string | null
          number?: string
          referral_source_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          whatsapp_consent?: boolean
        }
        Update: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          area?: string | null
          consent_at?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name?: string
          id?: string
          merged_into_id?: string | null
          name_norm?: string | null
          notes?: string | null
          number?: string
          referral_source_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          whatsapp_consent?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "customers_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_merged_into_id_fkey"
            columns: ["merged_into_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_referral_source_id_fkey"
            columns: ["referral_source_id"]
            isOneToOne: false
            referencedRelation: "referral_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          file_name: string
          id: string
          mime: string
          paper_ref_id: string | null
          payment_id: string | null
          personal_license_id: string | null
          policy_id: string | null
          receivable_id: string | null
          size_bytes: number
          storage_path: string
          updated_at: string | null
          updated_by: string | null
          vehicle_license_id: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          file_name: string
          id?: string
          mime: string
          paper_ref_id?: string | null
          payment_id?: string | null
          personal_license_id?: string | null
          policy_id?: string | null
          receivable_id?: string | null
          size_bytes: number
          storage_path: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_license_id?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          file_name?: string
          id?: string
          mime?: string
          paper_ref_id?: string | null
          payment_id?: string | null
          personal_license_id?: string | null
          policy_id?: string | null
          receivable_id?: string | null
          size_bytes?: number
          storage_path?: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_license_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_paper_ref_id_fkey"
            columns: ["paper_ref_id"]
            isOneToOne: false
            referencedRelation: "paper_refs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_personal_license_fk"
            columns: ["personal_license_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_personal_license_fk"
            columns: ["personal_license_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivable_balances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_vehicle_license_fk"
            columns: ["vehicle_license_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_vehicle_license_fk"
            columns: ["vehicle_license_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses_with_state"
            referencedColumns: ["id"]
          },
        ]
      }
      follow_up_tasks: {
        Row: {
          assigned_to: string | null
          close_note: string | null
          close_reason: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          customer_replied_at: string | null
          due_on: string
          escalated_at: string | null
          id: string
          manager_escalated_at: string | null
          priority: number
          renewal_requested_at: string | null
          status: string
          subject_id: string
          subject_type: string
          unanswered_count: number
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          assigned_to?: string | null
          close_note?: string | null
          close_reason?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          customer_replied_at?: string | null
          due_on: string
          escalated_at?: string | null
          id?: string
          manager_escalated_at?: string | null
          priority?: number
          renewal_requested_at?: string | null
          status?: string
          subject_id: string
          subject_type: string
          unanswered_count?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          assigned_to?: string | null
          close_note?: string | null
          close_reason?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          customer_replied_at?: string | null
          due_on?: string
          escalated_at?: string | null
          id?: string
          manager_escalated_at?: string | null
          priority?: number
          renewal_requested_at?: string | null
          status?: string
          subject_id?: string
          subject_type?: string
          unanswered_count?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "follow_up_tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follow_up_tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follow_up_tasks_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follow_up_tasks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      import_jobs: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          balance_date: string | null
          committed_at: string | null
          committed_by: string | null
          created_at: string
          created_by: string | null
          file_name: string
          file_sha256: string
          file_size: number
          id: string
          mapping: Json
          result: Json | null
          sheet: string | null
          status: string
          storage_path: string | null
          sums: Json | null
          totals: Json
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          balance_date?: string | null
          committed_at?: string | null
          committed_by?: string | null
          created_at?: string
          created_by?: string | null
          file_name: string
          file_sha256: string
          file_size: number
          id?: string
          mapping?: Json
          result?: Json | null
          sheet?: string | null
          status?: string
          storage_path?: string | null
          sums?: Json | null
          totals?: Json
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          balance_date?: string | null
          committed_at?: string | null
          committed_by?: string | null
          created_at?: string
          created_by?: string | null
          file_name?: string
          file_sha256?: string
          file_size?: number
          id?: string
          mapping?: Json
          result?: Json | null
          sheet?: string | null
          status?: string
          storage_path?: string | null
          sums?: Json | null
          totals?: Json
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "import_jobs_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_jobs_committed_by_fkey"
            columns: ["committed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_jobs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_jobs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      import_rows: {
        Row: {
          created_at: string
          created_by: string | null
          created_ids: Json | null
          fixes: Json
          id: string
          issues: Json
          job_id: string
          parsed: Json | null
          raw: Json
          raw_hash: string | null
          resolution: string | null
          row_no: number
          status: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          created_ids?: Json | null
          fixes?: Json
          id?: string
          issues?: Json
          job_id: string
          parsed?: Json | null
          raw: Json
          raw_hash?: string | null
          resolution?: string | null
          row_no: number
          status?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_ids?: Json | null
          fixes?: Json
          id?: string
          issues?: Json
          job_id?: string
          parsed?: Json | null
          raw?: Json
          raw_hash?: string | null
          resolution?: string | null
          row_no?: number
          status?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "import_rows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_rows_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "import_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_rows_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_companies: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          name_norm: string | null
          sort_order: number
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          name_norm?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          name_norm?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "insurance_companies_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_companies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_companies_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_types: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          name_norm: string | null
          reminder_schedule_id: string | null
          sort_order: number
          subject: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          name_norm?: string | null
          reminder_schedule_id?: string | null
          sort_order?: number
          subject: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          name_norm?: string | null
          reminder_schedule_id?: string | null
          sort_order?: number
          subject?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "insurance_types_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_types_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_types_reminder_schedule_fk"
            columns: ["reminder_schedule_id"]
            isOneToOne: false
            referencedRelation: "reminder_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insurance_types_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      ledgers: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          ended_on: string | null
          id: string
          kind: string
          label: string | null
          notes: string | null
          number: number
          started_on: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          ended_on?: string | null
          id?: string
          kind: string
          label?: string | null
          notes?: string | null
          number: number
          started_on?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          ended_on?: string | null
          id?: string
          kind?: string
          label?: string | null
          notes?: string | null
          number?: number
          started_on?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledgers_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledgers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledgers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      license_types: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          kind: string
          name: string
          name_norm: string | null
          reminder_schedule_id: string | null
          sort_order: number
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          kind: string
          name: string
          name_norm?: string | null
          reminder_schedule_id?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
          name_norm?: string | null
          reminder_schedule_id?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "license_types_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "license_types_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "license_types_reminder_schedule_fk"
            columns: ["reminder_schedule_id"]
            isOneToOne: false
            referencedRelation: "reminder_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "license_types_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      login_events: {
        Row: {
          at: string
          id: number
          ip: string | null
          login: string
          reason: string
          staff_id: string | null
          success: boolean
          user_agent: string | null
        }
        Insert: {
          at?: string
          id?: never
          ip?: string | null
          login: string
          reason: string
          staff_id?: string | null
          success: boolean
          user_agent?: string | null
        }
        Update: {
          at?: string
          id?: never
          ip?: string | null
          login?: string
          reason?: string
          staff_id?: string | null
          success?: boolean
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "login_events_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attempts: {
        Row: {
          at: string
          channel: string
          created_at: string
          created_by: string | null
          customer_id: string
          error: string | null
          id: string
          kind: string
          mode: string
          phone: string
          provider_message_id: string | null
          reminder_id: string | null
          staff_id: string | null
          status: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          at?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          error?: string | null
          id?: string
          kind: string
          mode?: string
          phone: string
          provider_message_id?: string | null
          reminder_id?: string | null
          staff_id?: string | null
          status?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          at?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          error?: string | null
          id?: string
          kind?: string
          mode?: string
          phone?: string
          provider_message_id?: string | null
          reminder_id?: string | null
          staff_id?: string | null
          status?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_attempts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attempts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attempts_reminder_id_fkey"
            columns: ["reminder_id"]
            isOneToOne: false
            referencedRelation: "reminders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attempts_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attempts_updated_by_fkey"
            columns: ["updated_by"]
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
          manager_after_days: number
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
          manager_after_days?: number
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
          manager_after_days?: number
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
      paper_refs: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          entry_date: string | null
          id: string
          ledger_id: string
          line: number | null
          note: string | null
          page: number
          payment_id: string | null
          personal_license_id: string | null
          policy_id: string | null
          receipt_no: string | null
          receivable_id: string | null
          updated_at: string | null
          updated_by: string | null
          vehicle_license_id: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          entry_date?: string | null
          id?: string
          ledger_id: string
          line?: number | null
          note?: string | null
          page: number
          payment_id?: string | null
          personal_license_id?: string | null
          policy_id?: string | null
          receipt_no?: string | null
          receivable_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_license_id?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          entry_date?: string | null
          id?: string
          ledger_id?: string
          line?: number | null
          note?: string | null
          page?: number
          payment_id?: string | null
          personal_license_id?: string | null
          policy_id?: string | null
          receipt_no?: string | null
          receivable_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_license_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paper_refs_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_personal_license_fk"
            columns: ["personal_license_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_personal_license_fk"
            columns: ["personal_license_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivable_balances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_vehicle_license_fk"
            columns: ["vehicle_license_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_refs_vehicle_license_fk"
            columns: ["vehicle_license_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses_with_state"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_allocations: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          payment_id: string
          receivable_id: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id: string
          receivable_id: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id?: string
          receivable_id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_allocations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivable_balances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_receivable_id_fkey"
            columns: ["receivable_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_reversals: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          payment_id: string
          reason: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id: string
          reason: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          payment_id?: string
          reason?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_reversals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_reversals_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_reversals_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string
          id: string
          import_row_id: string | null
          is_credit: boolean
          method: string
          method_details: Json
          note: string | null
          number: string
          paid_at: string
          payer_kind: string
          payer_name: string | null
          payer_phone: string | null
          payer_relation: string | null
          received_by: string
          replaces_payment_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          currency: string
          customer_id: string
          id?: string
          import_row_id?: string | null
          is_credit?: boolean
          method: string
          method_details?: Json
          note?: string | null
          number?: string
          paid_at?: string
          payer_kind?: string
          payer_name?: string | null
          payer_phone?: string | null
          payer_relation?: string | null
          received_by: string
          replaces_payment_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string
          id?: string
          import_row_id?: string | null
          is_credit?: boolean
          method?: string
          method_details?: Json
          note?: string | null
          number?: string
          paid_at?: string
          payer_kind?: string
          payer_name?: string | null
          payer_phone?: string | null
          payer_relation?: string | null
          received_by?: string
          replaces_payment_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_import_row_id_fkey"
            columns: ["import_row_id"]
            isOneToOne: false
            referencedRelation: "import_rows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_replaces_payment_id_fkey"
            columns: ["replaces_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_licenses: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          category: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          expires_on: string
          id: string
          issued_on: string | null
          notes: string | null
          number_enc: string | null
          number_hash: string | null
          number_last4: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          status: string
          type_id: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          category?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          expires_on: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number_enc?: string | null
          number_hash?: string | null
          number_last4?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          status?: string
          type_id: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          category?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          expires_on?: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number_enc?: string | null
          number_hash?: string | null
          number_last4?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          status?: string
          type_id?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_licenses_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "license_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      policies: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          company_id: string
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string
          expires_on: string
          id: string
          issued_on: string | null
          notes: string | null
          number: string
          number_norm: string | null
          premium: number
          property_id: string | null
          referral_source_id: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          starts_on: string
          status: string
          sum_insured: number | null
          type_id: string
          updated_at: string | null
          updated_by: string | null
          vehicle_id: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id: string
          expires_on: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number: string
          number_norm?: string | null
          premium: number
          property_id?: string | null
          referral_source_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          starts_on: string
          status?: string
          sum_insured?: number | null
          type_id: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string
          expires_on?: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number?: string
          number_norm?: string | null
          premium?: number
          property_id?: string | null
          referral_source_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          starts_on?: string
          status?: string
          sum_insured?: number | null
          type_id?: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "policies_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "insurance_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_referral_source_id_fkey"
            columns: ["referral_source_id"]
            isOneToOne: false
            referencedRelation: "referral_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "insurance_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_links: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          last_opened_at: string | null
          open_count: number
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          token_hash: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          last_opened_at?: string | null
          open_count?: number
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          last_opened_at?: string | null
          open_count?: number
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portal_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          address: string | null
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          area: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          description: string | null
          id: string
          kind: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          area?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          description?: string | null
          id?: string
          kind: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          address?: string | null
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          area?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          description?: string | null
          id?: string
          kind?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "properties_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      receivables: {
        Row: {
          amount: number
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string
          description: string
          due_on: string
          id: string
          import_row_id: string | null
          notes: string | null
          number: string
          policy_id: string | null
          responsible_staff_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          amount: number
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id: string
          description: string
          due_on: string
          id?: string
          import_row_id?: string | null
          notes?: string | null
          number?: string
          policy_id?: string | null
          responsible_staff_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          amount?: number
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string
          description?: string
          due_on?: string
          id?: string
          import_row_id?: string | null
          notes?: string | null
          number?: string
          policy_id?: string | null
          responsible_staff_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receivables_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_import_row_id_fkey"
            columns: ["import_row_id"]
            isOneToOne: false
            referencedRelation: "import_rows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_sources: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          id: string
          is_active: boolean
          kind: string
          name: string
          name_norm: string | null
          sort_order: number
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          name: string
          name_norm?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
          name_norm?: string | null
          sort_order?: number
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_sources_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_sources_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_sources_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_sources_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      reminder_runs: {
        Row: {
          day: string
          ran_at: string
          result: Json
        }
        Insert: {
          day: string
          ran_at?: string
          result: Json
        }
        Update: {
          day?: string
          ran_at?: string
          result?: Json
        }
        Relationships: []
      }
      reminder_schedules: {
        Row: {
          after_every_days: number
          after_max_days: number
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          is_default: boolean
          name: string
          sort_order: number
          steps: Json
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          after_every_days?: number
          after_max_days?: number
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name: string
          sort_order?: number
          steps: Json
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          after_every_days?: number
          after_max_days?: number
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name?: string
          sort_order?: number
          steps?: Json
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reminder_schedules_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminder_schedules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminder_schedules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      reminders: {
        Row: {
          channel: string
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          message_text: string | null
          scheduled_for: string
          status: string
          step_key: string
          stopped_reason: string | null
          subject_id: string
          subject_type: string
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          message_text?: string | null
          scheduled_for: string
          status?: string
          step_key: string
          stopped_reason?: string | null
          subject_id: string
          subject_type: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          message_text?: string | null
          scheduled_for?: string
          status?: string
          step_key?: string
          stopped_reason?: string | null
          subject_id?: string
          subject_type?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reminders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminders_updated_by_fkey"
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
      staff_invites: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          kind: string
          revoked_at: string | null
          staff_id: string
          token_hash: string
          updated_at: string | null
          updated_by: string | null
          used_at: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          kind?: string
          revoked_at?: string | null
          staff_id: string
          token_hash: string
          updated_at?: string | null
          updated_by?: string | null
          used_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          kind?: string
          revoked_at?: string | null
          staff_id?: string
          token_hash?: string
          updated_at?: string | null
          updated_by?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invites_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invites_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_licenses: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          expires_on: string
          id: string
          issued_on: string | null
          notes: string | null
          number_enc: string | null
          number_hash: string | null
          number_last4: string | null
          policy_id: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          status: string
          updated_at: string | null
          updated_by: string | null
          vehicle_id: string
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          expires_on: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number_enc?: string | null
          number_hash?: string | null
          number_last4?: string | null
          policy_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          status?: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id: string
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          expires_on?: string
          id?: string
          issued_on?: string | null
          notes?: string | null
          number_enc?: string | null
          number_hash?: string | null
          number_last4?: string | null
          policy_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          status?: string
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_licenses_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          chassis_no: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          make: string | null
          model: string | null
          notes: string | null
          plate: string
          plate_norm: string | null
          updated_at: string | null
          updated_by: string | null
          year: number | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          chassis_no?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          make?: string | null
          model?: string | null
          notes?: string | null
          plate: string
          plate_norm?: string | null
          updated_at?: string | null
          updated_by?: string | null
          year?: number | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          chassis_no?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          make?: string | null
          model?: string | null
          notes?: string | null
          plate?: string
          plate_norm?: string | null
          updated_at?: string | null
          updated_by?: string | null
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vehicles_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicles_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      customer_balances: {
        Row: {
          credit: number | null
          currency: string | null
          customer_id: string | null
          due: number | null
          paid: number | null
          remaining: number | null
        }
        Relationships: []
      }
      expiring_documents: {
        Row: {
          customer_id: string | null
          detail: string | null
          expires_on: string | null
          kind_label: string | null
          reminder_schedule_id: string | null
          responsible_staff_id: string | null
          status: string | null
          subject_id: string | null
          subject_type: string | null
          title: string | null
        }
        Relationships: []
      }
      personal_licenses_with_state: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          category: string | null
          created_at: string | null
          created_by: string | null
          customer_id: string | null
          days_left: number | null
          expires_on: string | null
          id: string | null
          issued_on: string | null
          notes: string | null
          number_last4: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          state: string | null
          status: string | null
          type_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number_last4?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          state?: never
          status?: string | null
          type_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number_last4?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          state?: never
          status?: string | null
          type_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "personal_licenses_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "personal_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "license_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_licenses_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      policies_with_state: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          company_id: string | null
          created_at: string | null
          created_by: string | null
          currency: string | null
          customer_id: string | null
          days_left: number | null
          expires_on: string | null
          id: string | null
          issued_on: string | null
          notes: string | null
          number: string | null
          number_norm: string | null
          premium: number | null
          property_id: string | null
          referral_source_id: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          starts_on: string | null
          state: string | null
          status: string | null
          sum_insured: number | null
          type_id: string | null
          updated_at: string | null
          updated_by: string | null
          vehicle_id: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          company_id?: string | null
          created_at?: string | null
          created_by?: string | null
          currency?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number?: string | null
          number_norm?: string | null
          premium?: number | null
          property_id?: string | null
          referral_source_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          starts_on?: string | null
          state?: never
          status?: string | null
          sum_insured?: number | null
          type_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          company_id?: string | null
          created_at?: string | null
          created_by?: string | null
          currency?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number?: string | null
          number_norm?: string | null
          premium?: number | null
          property_id?: string | null
          referral_source_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          starts_on?: string | null
          state?: never
          status?: string | null
          sum_insured?: number | null
          type_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "policies_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "insurance_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_referral_source_id_fkey"
            columns: ["referral_source_id"]
            isOneToOne: false
            referencedRelation: "referral_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "insurance_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "policies_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      receivable_balances: {
        Row: {
          amount: number | null
          archived_at: string | null
          created_at: string | null
          currency: string | null
          customer_id: string | null
          description: string | null
          due_on: string | null
          id: string | null
          number: string | null
          overdue_days: number | null
          paid: number | null
          policy_id: string | null
          remaining: number | null
          responsible_staff_id: string | null
          status: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receivables_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_policy_fk"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_licenses_with_state: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          cancel_reason: string | null
          created_at: string | null
          created_by: string | null
          customer_id: string | null
          days_left: number | null
          expires_on: string | null
          id: string | null
          issued_on: string | null
          notes: string | null
          number_last4: string | null
          policy_id: string | null
          renewed_from_id: string | null
          responsible_staff_id: string | null
          state: string | null
          status: string | null
          updated_at: string | null
          updated_by: string | null
          vehicle_id: string | null
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number_last4?: string | null
          policy_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          state?: never
          status?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          cancel_reason?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          days_left?: never
          expires_on?: string | null
          id?: string | null
          issued_on?: string | null
          notes?: string | null
          number_last4?: string | null
          policy_id?: string | null
          renewed_from_id?: string | null
          responsible_staff_id?: string | null
          state?: never
          status?: string | null
          updated_at?: string | null
          updated_by?: string | null
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_licenses_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_policy_id_fkey"
            columns: ["policy_id"]
            isOneToOne: false
            referencedRelation: "policies_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_renewed_from_id_fkey"
            columns: ["renewed_from_id"]
            isOneToOne: false
            referencedRelation: "vehicle_licenses_with_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_responsible_staff_id_fkey"
            columns: ["responsible_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_licenses_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      daily_notifications: { Args: never; Returns: number }
      mark_notifications_read: { Args: never; Returns: number }
      my_notifications: {
        Args: never
        Returns: { created_at: string; for_day: string; id: string; lines: Json; read_at: string | null; title: string }[]
      }
      notifications_unread: { Args: never; Returns: number }
      convert_amount: { Args: { p_amount: number; p_from: string; p_to: string }; Returns: Json }
      current_exchange_rates: {
        Args: never
        Returns: {
          bank_on: string
          bank_rate: number
          confirmed_today: boolean
          currency: string
          ils_per_unit: number
          office_rate: number
          rate_on: string
          source: string
        }[]
      }
      push_digest: {
        Args: never
        Returns: { auth: string; body: string; endpoint: string; id: string; p256dh: string; title: string; url: string }[]
      }
      push_result: { Args: { p_error?: string; p_gone?: boolean; p_id: string; p_ok: boolean }; Returns: undefined }
      push_subscribe: { Args: { p_auth: string; p_device?: string; p_endpoint: string; p_p256dh: string }; Returns: string }
      push_unsubscribe: { Args: { p_endpoint: string }; Returns: boolean }
      record_bank_rates: { Args: { p_on: string; p_rates: Json }; Returns: number }
      set_office_rate: { Args: { p_currency: string; p_on?: string; p_rate: number }; Returns: string }
      add_document: {
        Args: {
          p_file_name: string
          p_id: string
          p_kind: string
          p_mime: string
          p_size: number
          p_storage_path: string
        }
        Returns: string
      }
      advanced_payments: { Args: { p: Json }; Returns: Json }
      advanced_policies: { Args: { p: Json }; Returns: Json }
      all_e164: { Args: { p: string[] }; Returns: boolean }
      all_permissions: { Args: never; Returns: string[] }
      archive_record: {
        Args: { p_id: string; p_reason: string; p_table: unknown }
        Returns: boolean
      }
      audit_category: {
        Args: { p_action: string; p_table: string }
        Returns: string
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
      audit_list: {
        Args: {
          p_category?: string
          p_from?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
          p_record?: string
          p_staff?: string
          p_table?: string
          p_to?: string
        }
        Returns: {
          action: string
          after: Json
          at: string
          before: Json
          category: string
          changed_fields: string[]
          id: number
          reason: string
          record_id: string
          record_ref: string
          staff_id: string
          staff_name: string
          table_name: string
          total: number
        }[]
      }
      can_attach: { Args: { p_id: string; p_kind: string }; Returns: boolean }
      cancel_license: {
        Args: { p_id: string; p_kind: string; p_reason: string }
        Returns: Json
      }
      cancel_policy: { Args: { p_id: string; p_reason: string }; Returns: Json }
      cashbox: { Args: { p_date?: string; p_staff?: string }; Returns: Json }
      cashbox_expected: {
        Args: { p_date: string; p_staff: string }
        Returns: Json
      }
      check_payment_total: { Args: { p_payment: string }; Returns: undefined }
      check_receipt_free: {
        Args: { p_except: string; p_ledger: string; p_receipt: string }
        Returns: undefined
      }
      close_cashbox: {
        Args: { p_counted: Json; p_date: string; p_note?: string }
        Returns: Json
      }
      close_document_followup: {
        Args: { p_id: string; p_status: string; p_type: string }
        Returns: undefined
      }
      confirm_by_token: {
        Args: { p_answer: string; p_token: string }
        Returns: Json
      }
      confirmation_lookup: { Args: { p_token: string }; Returns: Json }
      create_password_reset: { Args: { p_staff: string }; Returns: string }
      create_policy: { Args: { p: Json }; Returns: Json }
      create_staff_invite: { Args: { p_staff: string }; Returns: string }
      current_staff_id: { Args: never; Returns: string }
      customer_documents: { Args: { p_customer: string }; Returns: Json }
      customer_list: {
        Args: {
          p_dir?: string
          p_filter?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
          p_sort?: string
        }
        Returns: {
          area: string
          created_at: string
          full_name: string
          id: string
          number: string
          phone: string
          referral: string
          total: number
          vehicles: number
          whatsapp_consent: boolean
        }[]
      }
      customer_open_receivables: {
        Args: { p_customer: string }
        Returns: {
          amount: string
          currency: string
          description: string
          due_on: string
          id: string
          number: string
          overdue_days: number
          paid: string
          remaining: string
          status: string
        }[]
      }
      customer_references: {
        Args: never
        Returns: {
          col: unknown
          tbl: unknown
        }[]
      }
      customer_statement: {
        Args: {
          p_customer: string
          p_from?: string
          p_kind?: string
          p_method?: string
          p_page?: number
          p_page_size?: number
          p_staff?: string
          p_to?: string
        }
        Returns: {
          allocations: string
          at: string
          balance_after: string
          credit: string
          currency: string
          debit: string
          description: string
          id: string
          kind: string
          method: string
          method_details: Json
          paper_ref: Json
          payer_kind: string
          payer_name: string
          payer_relation: string
          payment_id: string
          reason: string
          ref: string
          staff_name: string
          total: number
        }[]
      }
      customer_statement_totals: {
        Args: { p_customer: string }
        Returns: {
          balance: string
          credit: string
          currency: string
          due: string
          first_payment_at: string
          last_payment_at: string
          paid: string
          payments: number
          remaining: string
          reversals: number
        }[]
      }
      customer_timeline: { Args: { p_customer: string }; Returns: Json }
      document_list: {
        Args: { p_id: string; p_kind: string }
        Returns: {
          created_at: string
          created_by_name: string
          file_name: string
          id: string
          mime: string
          size_bytes: number
        }[]
      }
      effective_permissions: {
        Args: { p_extra: string[]; p_revoked: string[]; p_role: string }
        Returns: string[]
      }
      escalate_late_followups: { Args: { p_day?: string }; Returns: number }
      expiring_board: {
        Args: {
          p_days?: number
          p_filter?: string
          p_page?: number
          p_page_size?: number
        }
        Returns: {
          answer: string
          customer_id: string
          customer_name: string
          days_left: number
          detail: string
          expires_on: string
          kind_label: string
          messages_sent: number
          new_expires_on: string
          renewed_on: string
          replied: boolean
          status: string
          subject_id: string
          subject_type: string
          task_id: string
          task_status: string
          total: number
        }[]
      }
      expiring_board_stats: {
        Args: { p_days?: number }
        Returns: {
          expired: number
          needs_call: number
          renewed: number
          soon: number
          unconfirmed: number
        }[]
      }
      finance_stats: {
        Args: never
        Returns: {
          collected_month: string
          currency: string
          due_week_total: string
          open_count: number
          open_total: string
          overdue_customers: number
          overdue_total: string
          payments_today: number
        }[]
      }
      find_customers_by_identity: {
        Args: { p_number: string }
        Returns: string[]
      }
      find_similar_customers: {
        Args: {
          p_exclude?: string
          p_identity?: string
          p_name?: string
          p_phones?: string[]
        }
        Returns: {
          area: string
          full_name: string
          id: string
          number: string
          phone: string
          reason: string
          score: number
        }[]
      }
      followup_priority: {
        Args: {
          p_days_left: number
          p_renewal_requested: boolean
          p_unanswered: number
        }
        Returns: number
      }
      followup_queue: {
        Args: {
          p_filter?: string
          p_mine?: boolean
          p_page?: number
          p_page_size?: number
        }
        Returns: {
          assigned_name: string
          assigned_to: string
          customer_id: string
          customer_name: string
          customer_number: string
          days_left: number
          detail: string
          expires_on: string
          id: string
          kind_label: string
          last_contact_at: string
          last_outcome: string
          manager_escalated: boolean
          messages_sent: number
          phone: string
          priority: number
          renewal_requested: boolean
          replied: boolean
          status: string
          subject_id: string
          subject_type: string
          total: number
          unanswered: number
          whatsapp_consent: boolean
        }[]
      }
      followup_stats: {
        Args: never
        Returns: {
          due_expired: number
          due_today: number
          escalated: number
          expiring: number
          expiring_7_licenses: number
          expiring_7_policies: number
          mine: number
          no_reply: number
          renew: number
        }[]
      }
      generate_reminders: { Args: { p_day?: string }; Returns: Json }
      has_permission: { Args: { p: string }; Returns: boolean }
      identity_hash: { Args: { p_number: string }; Returns: string }
      identity_key: { Args: never; Returns: string }
      import_auto_decide: { Args: { p_job: string }; Returns: Json }
      import_check_access: { Args: never; Returns: undefined }
      import_check_row: {
        Args: {
          p_fixes: Json
          p_job: string
          p_mapping: Json
          p_raw: Json
          p_raw_hash: string
          p_row_no: number
        }
        Returns: Json
      }
      import_commit_access: { Args: never; Returns: undefined }
      import_commit_finish: { Args: { p_job: string }; Returns: Json }
      import_commit_one: { Args: { p_row: string }; Returns: Json }
      import_commit_rows: {
        Args: { p_after?: number; p_job: string; p_limit?: number }
        Returns: Json
      }
      import_commit_start: { Args: { p_job: string }; Returns: Json }
      import_fields: { Args: never; Returns: string[] }
      import_find_phones: { Args: { p: string }; Returns: string[] }
      import_fix_row: { Args: { p_fixes: Json; p_row: string }; Returns: Json }
      import_looks_phone: { Args: { p: string }; Returns: boolean }
      import_money: {
        Args: { p_paid: string; p_premium: string; p_remaining: string }
        Returns: Json
      }
      import_name: {
        Args: { p_fixes: Json; p_mapping: Json; p_raw: Json }
        Returns: string
      }
      import_note_value: { Args: { p: string }; Returns: string }
      import_notes: {
        Args: { p_fixes: Json; p_mapping: Json; p_raw: Json }
        Returns: string
      }
      import_parse_amount: {
        Args: { p: string }
        Returns: Record<string, unknown>
      }
      import_parse_currency: { Args: { p: string }; Returns: string }
      import_parse_date: {
        Args: { p: string }
        Returns: Record<string, unknown>
      }
      import_parse_phones: {
        Args: { p1: string; p2: string }
        Returns: Record<string, unknown>
      }
      import_resolve_row: {
        Args: { p_resolution: string; p_row: string }
        Returns: undefined
      }
      import_skip_waiting: { Args: { p_job: string }; Returns: number }
      import_row_phones: {
        Args: { p_fixes: Json; p_mapping: Json; p_raw: Json }
        Returns: Record<string, unknown>
      }
      import_split_name: {
        Args: { p: string }
        Returns: Record<string, unknown>
      }
      import_store_check: { Args: { p_row: string }; Returns: Json }
      import_validate: {
        Args: { p_after?: number; p_job: string; p_limit?: number }
        Returns: Json
      }
      import_value: {
        Args: { p_field: string; p_fixes: Json; p_mapping: Json; p_raw: Json }
        Returns: string
      }
      invite_lookup: {
        Args: { p_token: string }
        Returns: {
          expires_at: string
          name: string
          staff_id: string
          username: string
        }[]
      }
      invite_token_hash: { Args: { p_token: string }; Returns: string }
      is_e164: { Args: { p: string }; Returns: boolean }
      ledger_list: {
        Args: { p_all?: boolean }
        Returns: {
          archived_at: string
          ended_on: string
          id: string
          kind: string
          label: string
          last_page: number
          notes: string
          number: number
          refs: number
          started_on: string
        }[]
      }
      license_detail: { Args: { p_id: string; p_kind: string }; Returns: Json }
      license_list: {
        Args: {
          p_kind?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
          p_state?: string
        }
        Returns: {
          customer_id: string
          customer_name: string
          customer_number: string
          days_left: number
          detail: string
          expires_on: string
          id: string
          number_last4: string
          policy_id: string
          policy_number: string
          responsible: string
          state: string
          subject: string
          total: number
        }[]
      }
      license_stats: {
        Args: { p_kind?: string }
        Returns: {
          active: number
          expired: number
          expiring: number
          personal_total: number
          renewed_this_month: number
          vehicle_total: number
        }[]
      }
      log_export: {
        Args: {
          p_filters: Json
          p_format: string
          p_report: string
          p_rows: number
        }
        Returns: boolean
      }
      login_key: { Args: { p_login: string }; Returns: string }
      login_locked_until: {
        Args: { p_login: string; p_staff?: string }
        Returns: string
      }
      mark_whatsapp_sent: { Args: { p_attempt: string }; Returns: Json }
      may_manage_staff: { Args: { p_staff: string }; Returns: boolean }
      may_see_linked: {
        Args: {
          p_customer: string
          p_paper_ref: string
          p_payment: string
          p_personal_license: string
          p_policy: string
          p_receivable: string
          p_vehicle_license: string
        }
        Returns: boolean
      }
      merge_customers: {
        Args: { p_keep: string; p_merge: string; p_reason: string }
        Returns: Json
      }
      merge_preview: {
        Args: { p_keep: string; p_merge: string }
        Returns: Json
      }
      message_list: {
        Args: {
          p_days?: number
          p_filter?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
        }
        Returns: {
          answer: string
          assigned_name: string
          customer_id: string
          customer_name: string
          detail: string
          expires_on: string
          follow_up_id: string
          id: string
          kind_label: string
          scheduled_for: string
          sent_at: string
          status: string
          step_key: string
          task_replied: boolean
          task_status: string
          total: number
        }[]
      }
      message_stats: {
        Args: { p_days?: number }
        Returns: {
          answered: number
          escalated: number
          ready: number
          renew: number
          sent: number
        }[]
      }
      my_permissions: { Args: never; Returns: string[] }
      my_sign_in_state: {
        Args: never
        Returns: {
          can_sign_in: boolean
          mfa_required: boolean
          name: string
          role: string
          staff_id: string
          username: string
        }[]
      }
      next_customer_number: { Args: never; Returns: string }
      next_payment_number: { Args: never; Returns: string }
      next_receivable_number: { Args: never; Returns: string }
      normalize_ar: { Args: { p: string }; Returns: string }
      normalize_identity: { Args: { p: string }; Returns: string }
      normalize_phone: { Args: { p: string }; Returns: string }
      normalize_plate: { Args: { p: string }; Returns: string }
      office_manager_id: { Args: never; Returns: string }
      overview_stats: { Args: never; Returns: Json }
      paper_ref_search: {
        Args: {
          p_customer?: string
          p_ledger?: string
          p_page?: number
          p_page_no?: number
          p_page_size?: number
          p_receipt?: string
        }
        Returns: {
          amount: string
          currency: string
          customer_id: string
          customer_name: string
          customer_number: string
          entry_date: string
          id: string
          kind: string
          ledger_id: string
          ledger_kind: string
          ledger_label: string
          ledger_number: number
          line: number
          note: string
          page: number
          photo_id: string
          receipt_no: string
          record_id: string
          record_ref: string
          reversed: boolean
          total: number
        }[]
      }
      payment_detail: { Args: { p_payment: string }; Returns: Json }
      policy_detail: { Args: { p_id: string }; Returns: Json }
      policy_list: {
        Args: {
          p_company?: string
          p_dir?: string
          p_expires_before?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
          p_sort?: string
          p_staff?: string
          p_state?: string
          p_type?: string
        }
        Returns: {
          company_name: string
          currency: string
          customer_id: string
          customer_name: string
          customer_number: string
          days_left: number
          expires_on: string
          id: string
          number: string
          premium: string
          remaining: string
          state: string
          subject: string
          total: number
          type_name: string
        }[]
      }
      policy_state_counts: {
        Args: never
        Returns: {
          n: number
          state: string
        }[]
      }
      portal_open: { Args: { p_token: string }; Returns: Json }
      portal_renew: {
        Args: { p_id: string; p_kind: string; p_token: string }
        Returns: Json
      }
      receivable_detail: { Args: { p_receivable: string }; Returns: Json }
      receivable_left: {
        Args: { p_ignore_payment?: string; p_receivable: string }
        Returns: number
      }
      receivable_list: {
        Args: {
          p_filter?: string
          p_page?: number
          p_page_size?: number
          p_q?: string
          p_sort?: string
        }
        Returns: {
          amount: string
          currency: string
          customer_id: string
          customer_name: string
          customer_number: string
          description: string
          due_on: string
          id: string
          number: string
          overdue_days: number
          paid: string
          policy_id: string
          remaining: string
          status: string
          total: number
        }[]
      }
      record_payment: {
        Args: {
          p_allocations?: Json
          p_amount: number
          p_as_credit?: boolean
          p_currency: string
          p_customer: string
          p_method: string
          p_method_details?: Json
          p_note?: string
          p_paid_at?: string
          p_paper_ref?: Json
          p_payer?: Json
          p_preview?: boolean
          p_received_by?: string
          p_replace_reason?: string
          p_replaces?: string
        }
        Returns: Json
      }
      record_sign_in: {
        Args: {
          p_ip?: string
          p_login: string
          p_reason: string
          p_staff: string
          p_success: boolean
          p_user_agent?: string
        }
        Returns: string
      }
      reminder_text: {
        Args: {
          p_day: string
          p_expires: string
          p_name: string
          p_office: string
          p_title: string
        }
        Returns: string
      }
      renew_policy: { Args: { p: Json; p_old: string }; Returns: Json }
      report_args: {
        Args: { p: Json }
        Returns: {
          company_id: string
          d_from: string
          d_to: string
          page_no: number
          size: number
          staff: string
          state: string
          type_id: string
        }[]
      }
      report_by_company: { Args: { p: Json }; Returns: Json }
      report_contacts: { Args: { p: Json }; Returns: Json }
      report_customers: { Args: { p: Json }; Returns: Json }
      report_licenses: { Args: { p: Json }; Returns: Json }
      report_no_reply: { Args: { p: Json }; Returns: Json }
      report_payments: { Args: { p: Json }; Returns: Json }
      report_payments_by_staff: { Args: { p: Json }; Returns: Json }
      report_policies: { Args: { p: Json }; Returns: Json }
      report_receivables: { Args: { p: Json }; Returns: Json }
      report_renewals: { Args: { p: Json }; Returns: Json }
      reset_lookup: {
        Args: { p_token: string }
        Returns: {
          expires_at: string
          name: string
          staff_id: string
          username: string
        }[]
      }
      reveal_identity: { Args: { p_customer: string }; Returns: Json }
      reveal_license_number: {
        Args: { p_id: string; p_kind: string }
        Returns: Json
      }
      reverse_payment: {
        Args: { p_payment: string; p_reason: string }
        Returns: string
      }
      revoke_portal_link: { Args: { p_customer: string }; Returns: Json }
      role_permissions: { Args: { p_role: string }; Returns: string[] }
      run_reminders_if_due: { Args: never; Returns: Json }
      save_contact_result: { Args: { p: Json }; Returns: Json }
      save_customer: {
        Args: { p: Json; p_confirm_new?: boolean }
        Returns: Json
      }
      save_license: { Args: { p: Json }; Returns: Json }
      search_all: {
        Args: { p_q: string }
        Returns: {
          id: string
          kind: string
          page: number
          subtitle: string
          target: string
          title: string
        }[]
      }
      send_portal_link: { Args: { p_customer: string }; Returns: Json }
      set_identity: {
        Args: { p_customer: string; p_number: string; p_type: string }
        Returns: string
      }
      set_license_number: {
        Args: { p_id: string; p_kind: string; p_number: string }
        Returns: boolean
      }
      set_staff_active: {
        Args: { p_active: boolean; p_reason: string; p_staff: string }
        Returns: boolean
      }
      setup_data_table: {
        Args: { p_hidden?: string[]; p_table: unknown }
        Returns: undefined
      }
      sign_in_lookup: {
        Args: { p_login: string }
        Returns: {
          auth_email: string
          can_sign_in: boolean
          locked_until: string
          mfa_required: boolean
          staff_id: string
        }[]
      }
      staff_auth_email: { Args: { p_staff: string }; Returns: string }
      staff_ids_named: { Args: { p_text: string }; Returns: string[] }
      staff_list: {
        Args: never
        Returns: {
          access: string
          activated: boolean
          email: string
          extra_permissions: string[]
          id: string
          invite_expires_at: string
          is_active: boolean
          last_login_at: string
          mfa_required: boolean
          name: string
          permissions: string[]
          phone: string
          revoked_permissions: string[]
          role: string
          username: string
        }[]
      }
      staff_name: { Args: { p_staff: string }; Returns: string }
      staff_options: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      staff_role: { Args: never; Returns: string }
      start_whatsapp: {
        Args: { p_follow_up: string; p_kind: string }
        Returns: Json
      }
      subject_customer: {
        Args: { p_id: string; p_type: string }
        Returns: string
      }
      tidy_receipt_no: { Args: { p: string }; Returns: string }
      today_hebron: { Args: never; Returns: string }
      use_password_reset: { Args: { p_token: string }; Returns: string }
      use_staff_invite: {
        Args: { p_token: string; p_user: string }
        Returns: boolean
      }
      wipe_counts: { Args: never; Returns: Json }
      wipe_office_data: { Args: { p_confirm: string }; Returns: Json }
      wipe_tables: { Args: never; Returns: string[] }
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
