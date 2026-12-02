export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          operationName?: string
          query?: string
          variables?: Json
          extensions?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      access_grants: {
        Row: {
          employee_id: string
          granted_by: string | null
          granted_on: string
          id: string
          justification: string | null
          notes: string | null
          permission_level: string | null
          production_patient_data: boolean
          revoked_by: string | null
          revoked_on: string | null
          system: Database["public"]["Enums"]["access_system"]
          system_label: string | null
        }
        Insert: {
          employee_id: string
          granted_by?: string | null
          granted_on?: string
          id?: string
          justification?: string | null
          notes?: string | null
          permission_level?: string | null
          production_patient_data?: boolean
          revoked_by?: string | null
          revoked_on?: string | null
          system: Database["public"]["Enums"]["access_system"]
          system_label?: string | null
        }
        Update: {
          employee_id?: string
          granted_by?: string | null
          granted_on?: string
          id?: string
          justification?: string | null
          notes?: string | null
          permission_level?: string | null
          production_patient_data?: boolean
          revoked_by?: string | null
          revoked_on?: string | null
          system?: Database["public"]["Enums"]["access_system"]
          system_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_grants_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      app_users: {
        Row: {
          created_at: string
          discord_linked_at: string | null
          discord_user_id: string | null
          display_tz: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["user_role"]
          self_password_changes_used: number
          status: Database["public"]["Enums"]["account_status"]
          status_before_suspension:
            | Database["public"]["Enums"]["account_status"]
            | null
          updated_at: string
          username: string
        }
        Insert: {
          created_at?: string
          discord_linked_at?: string | null
          discord_user_id?: string | null
          display_tz?: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["user_role"]
          self_password_changes_used?: number
          status?: Database["public"]["Enums"]["account_status"]
          status_before_suspension?:
            | Database["public"]["Enums"]["account_status"]
            | null
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          discord_linked_at?: string | null
          discord_user_id?: string | null
          display_tz?: string
          full_name?: string
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
          self_password_changes_used?: number
          status?: Database["public"]["Enums"]["account_status"]
          status_before_suspension?:
            | Database["public"]["Enums"]["account_status"]
            | null
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      attendance_corrections: {
        Row: {
          actor_id: string
          after_value: string | null
          before_value: string | null
          break_id: string | null
          created_at: string
          field: string
          id: string
          reason: string
          shift_id: string | null
        }
        Insert: {
          actor_id: string
          after_value?: string | null
          before_value?: string | null
          break_id?: string | null
          created_at?: string
          field: string
          id?: string
          reason: string
          shift_id?: string | null
        }
        Update: {
          actor_id?: string
          after_value?: string | null
          before_value?: string | null
          break_id?: string | null
          created_at?: string
          field?: string
          id?: string
          reason?: string
          shift_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_corrections_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_break_id_fkey"
            columns: ["break_id"]
            isOneToOne: false
            referencedRelation: "breaks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_day_versions: {
        Row: {
          approval_mode: string | null
          approved_at: string | null
          approved_by: string | null
          break_min: number | null
          employee_id: string
          evaluated_at: string
          id: string
          net_min: number | null
          rule_results: Json
          scheduled_min: number | null
          status: Database["public"]["Enums"]["attendance_day_status"]
          work_date: string
        }
        Insert: {
          approval_mode?: string | null
          approved_at?: string | null
          approved_by?: string | null
          break_min?: number | null
          employee_id: string
          evaluated_at?: string
          id?: string
          net_min?: number | null
          rule_results?: Json
          scheduled_min?: number | null
          status: Database["public"]["Enums"]["attendance_day_status"]
          work_date: string
        }
        Update: {
          approval_mode?: string | null
          approved_at?: string | null
          approved_by?: string | null
          break_min?: number | null
          employee_id?: string
          evaluated_at?: string
          id?: string
          net_min?: number | null
          rule_results?: Json
          scheduled_min?: number | null
          status?: Database["public"]["Enums"]["attendance_day_status"]
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_day_versions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_day_versions_employee_id_work_date_fkey"
            columns: ["employee_id", "work_date"]
            isOneToOne: false
            referencedRelation: "attendance_days"
            referencedColumns: ["employee_id", "work_date"]
          },
        ]
      }
      attendance_days: {
        Row: {
          current_version_id: string | null
          employee_id: string
          eval_generation: number
          needs_evaluation: boolean
          status: Database["public"]["Enums"]["attendance_day_status"]
          work_date: string
        }
        Insert: {
          current_version_id?: string | null
          employee_id: string
          eval_generation?: number
          needs_evaluation?: boolean
          status?: Database["public"]["Enums"]["attendance_day_status"]
          work_date: string
        }
        Update: {
          current_version_id?: string | null
          employee_id?: string
          eval_generation?: number
          needs_evaluation?: boolean
          status?: Database["public"]["Enums"]["attendance_day_status"]
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_days_current_version_id_fkey"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "attendance_day_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_days_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_events: {
        Row: {
          action: string
          created_at: string
          employee_id: string
          id: string
          idempotency_key: string
          result: Json
        }
        Insert: {
          action: string
          created_at?: string
          employee_id: string
          id?: string
          idempotency_key: string
          result: Json
        }
        Update: {
          action?: string
          created_at?: string
          employee_id?: string
          id?: string
          idempotency_key?: string
          result?: Json
        }
        Relationships: [
          {
            foreignKeyName: "attendance_events_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          changes: Json
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
        }
        Insert: {
          action: string
          actor_id?: string | null
          changes?: Json
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          changes?: Json
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: never
        }
        Relationships: []
      }
      auth_tokens: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          kind: Database["public"]["Enums"]["token_kind"]
          token_hash: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          kind: Database["public"]["Enums"]["token_kind"]
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["token_kind"]
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auth_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_requests: {
        Row: {
          created_at: string
          created_by: string
          id: string
          message: string | null
          period_end: string
          period_start: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          message?: string | null
          period_end: string
          period_start: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          message?: string | null
          period_end?: string
          period_start?: string
        }
        Relationships: []
      }
      availability_submissions: {
        Row: {
          created_at: string
          employee_id: string
          entry_tz: string
          id: string
          period_end: string
          period_start: string
          request_id: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewer_id: string | null
          status: Database["public"]["Enums"]["availability_status"]
        }
        Insert: {
          created_at?: string
          employee_id: string
          entry_tz: string
          id?: string
          period_end: string
          period_start: string
          request_id?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          status?: Database["public"]["Enums"]["availability_status"]
        }
        Update: {
          created_at?: string
          employee_id?: string
          entry_tz?: string
          id?: string
          period_end?: string
          period_start?: string
          request_id?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          status?: Database["public"]["Enums"]["availability_status"]
        }
        Relationships: [
          {
            foreignKeyName: "availability_submissions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_submissions_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "availability_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_windows: {
        Row: {
          ends_at: string | null
          id: string
          starts_at: string | null
          submission_id: string
          unavailable: boolean
          work_date: string
        }
        Insert: {
          ends_at?: string | null
          id?: string
          starts_at?: string | null
          submission_id: string
          unavailable?: boolean
          work_date: string
        }
        Update: {
          ends_at?: string | null
          id?: string
          starts_at?: string | null
          submission_id?: string
          unavailable?: boolean
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "availability_windows_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "availability_submissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_windows_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "effective_availability"
            referencedColumns: ["submission_id"]
          },
        ]
      }
      bank_detail_changes: {
        Row: {
          ciphertext: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          employee_id: string
          id: string
          last4: string
          requested_at: string
          requested_by: string | null
          status: string
        }
        Insert: {
          ciphertext: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id: string
          id?: string
          last4: string
          requested_at?: string
          requested_by?: string | null
          status?: string
        }
        Update: {
          ciphertext?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          employee_id?: string
          id?: string
          last4?: string
          requested_at?: string
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_detail_changes_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_detail_changes_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_detail_changes_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_details: {
        Row: {
          approved_at: string
          approved_by: string | null
          ciphertext: string
          employee_id: string
          last4: string
        }
        Insert: {
          approved_at?: string
          approved_by?: string | null
          ciphertext: string
          employee_id: string
          last4: string
        }
        Update: {
          approved_at?: string
          approved_by?: string | null
          ciphertext?: string
          employee_id?: string
          last4?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_details_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_details_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      breaks: {
        Row: {
          end_at: string | null
          id: string
          original_end_at: string | null
          original_start_at: string
          shift_id: string
          start_at: string
        }
        Insert: {
          end_at?: string | null
          id?: string
          original_end_at?: string | null
          original_start_at: string
          shift_id: string
          start_at: string
        }
        Update: {
          end_at?: string | null
          id?: string
          original_end_at?: string | null
          original_start_at?: string
          shift_id?: string
          start_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "breaks_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      compliance_items: {
        Row: {
          confirmed_by: string | null
          employee_id: string
          evidence_document_version_id: string | null
          expires_on: string | null
          id: string
          item: Database["public"]["Enums"]["compliance_item"]
          notes: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["compliance_status"]
          updated_at: string
        }
        Insert: {
          confirmed_by?: string | null
          employee_id: string
          evidence_document_version_id?: string | null
          expires_on?: string | null
          id?: string
          item: Database["public"]["Enums"]["compliance_item"]
          notes?: string | null
          reviewed_at?: string | null
          status?: Database["public"]["Enums"]["compliance_status"]
          updated_at?: string
        }
        Update: {
          confirmed_by?: string | null
          employee_id?: string
          evidence_document_version_id?: string | null
          expires_on?: string | null
          id?: string
          item?: Database["public"]["Enums"]["compliance_item"]
          notes?: string | null
          reviewed_at?: string | null
          status?: Database["public"]["Enums"]["compliance_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "compliance_items_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_items_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_items_evidence_document_version_id_fkey"
            columns: ["evidence_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      departments: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      discord_channels: {
        Row: {
          ciphertext: string
          purpose: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          ciphertext: string
          purpose: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ciphertext?: string
          purpose?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      drive_folders: {
        Row: {
          folder_id: string
          path: string
        }
        Insert: {
          folder_id: string
          path: string
        }
        Update: {
          folder_id?: string
          path?: string
        }
        Relationships: []
      }
      drive_sync_jobs: {
        Row: {
          attempts: number
          claimed_until: string | null
          destination: string | null
          document_version_id: string | null
          id: string
          last_error_code: string | null
          meta: Json
          next_attempt_at: string
          status: string
          work_update_id: string | null
        }
        Insert: {
          attempts?: number
          claimed_until?: string | null
          destination?: string | null
          document_version_id?: string | null
          id?: string
          last_error_code?: string | null
          meta?: Json
          next_attempt_at?: string
          status?: string
          work_update_id?: string | null
        }
        Update: {
          attempts?: number
          claimed_until?: string | null
          destination?: string | null
          document_version_id?: string | null
          id?: string
          last_error_code?: string | null
          meta?: Json
          next_attempt_at?: string
          status?: string
          work_update_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drive_sync_jobs_document_version_id_fkey"
            columns: ["document_version_id"]
            isOneToOne: true
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drive_sync_jobs_work_update_id_fkey"
            columns: ["work_update_id"]
            isOneToOne: true
            referencedRelation: "work_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          body_md: string
          key: string
          subject: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          body_md: string
          key: string
          subject: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_md?: string
          key?: string
          subject?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      employee_document_versions: {
        Row: {
          created_at: string
          document_id: string
          id: string
          mime_type: string
          size_bytes: number
          storage_path: string
          uploaded_by: string
          version_no: number
        }
        Insert: {
          created_at?: string
          document_id: string
          id?: string
          mime_type: string
          size_bytes: number
          storage_path: string
          uploaded_by: string
          version_no: number
        }
        Update: {
          created_at?: string
          document_id?: string
          id?: string
          mime_type?: string
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_document_versions_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "employee_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_documents: {
        Row: {
          created_at: string
          created_by: string | null
          current_version_id: string | null
          employee_id: string
          id: string
          title: string
          type: Database["public"]["Enums"]["document_type"]
          updated_at: string
          visible_to_employee: boolean
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          employee_id: string
          id?: string
          title: string
          type: Database["public"]["Enums"]["document_type"]
          updated_at?: string
          visible_to_employee?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          employee_id?: string
          id?: string
          title?: string
          type?: Database["public"]["Enums"]["document_type"]
          updated_at?: string
          visible_to_employee?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "employee_documents_current_version_fkey"
            columns: ["id", "current_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["document_id", "id"]
          },
          {
            foreignKeyName: "employee_documents_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          agreement_reference: string | null
          avatar_path: string | null
          business_name: string | null
          business_status: Database["public"]["Enums"]["business_status"] | null
          city: string | null
          compensation_amount: number | null
          compensation_currency: string
          compensation_period:
            | Database["public"]["Enums"]["compensation_period"]
            | null
          country: string | null
          created_at: string
          date_of_birth: string | null
          department_id: string
          employee_code: string
          employment_type: Database["public"]["Enums"]["employment_type"] | null
          end_date: string | null
          engagement_type: Database["public"]["Enums"]["engagement_type"]
          id: string
          job_title: string
          legal_name: string | null
          linkedin_url: string | null
          onboarding_correction_note: string | null
          onboarding_draft: Json
          onboarding_submitted_at: string | null
          phone: string | null
          portfolio_url: string | null
          postcode: string | null
          preferred_name: string | null
          preferred_payment_method:
            | Database["public"]["Enums"]["payment_method"]
            | null
          probation_months: number | null
          service_scope: string | null
          service_title: string | null
          start_date: string
          state_region: string | null
          tax_identifiers: Json
          tax_residency: string | null
          updated_at: string
          weekly_hours: number | null
        }
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          agreement_reference?: string | null
          avatar_path?: string | null
          business_name?: string | null
          business_status?:
            | Database["public"]["Enums"]["business_status"]
            | null
          city?: string | null
          compensation_amount?: number | null
          compensation_currency?: string
          compensation_period?:
            | Database["public"]["Enums"]["compensation_period"]
            | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          department_id: string
          employee_code: string
          employment_type?:
            | Database["public"]["Enums"]["employment_type"]
            | null
          end_date?: string | null
          engagement_type?: Database["public"]["Enums"]["engagement_type"]
          id: string
          job_title: string
          legal_name?: string | null
          linkedin_url?: string | null
          onboarding_correction_note?: string | null
          onboarding_draft?: Json
          onboarding_submitted_at?: string | null
          phone?: string | null
          portfolio_url?: string | null
          postcode?: string | null
          preferred_name?: string | null
          preferred_payment_method?:
            | Database["public"]["Enums"]["payment_method"]
            | null
          probation_months?: number | null
          service_scope?: string | null
          service_title?: string | null
          start_date: string
          state_region?: string | null
          tax_identifiers?: Json
          tax_residency?: string | null
          updated_at?: string
          weekly_hours?: number | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          agreement_reference?: string | null
          avatar_path?: string | null
          business_name?: string | null
          business_status?:
            | Database["public"]["Enums"]["business_status"]
            | null
          city?: string | null
          compensation_amount?: number | null
          compensation_currency?: string
          compensation_period?:
            | Database["public"]["Enums"]["compensation_period"]
            | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          department_id?: string
          employee_code?: string
          employment_type?:
            | Database["public"]["Enums"]["employment_type"]
            | null
          end_date?: string | null
          engagement_type?: Database["public"]["Enums"]["engagement_type"]
          id?: string
          job_title?: string
          legal_name?: string | null
          linkedin_url?: string | null
          onboarding_correction_note?: string | null
          onboarding_draft?: Json
          onboarding_submitted_at?: string | null
          phone?: string | null
          portfolio_url?: string | null
          postcode?: string | null
          preferred_name?: string | null
          preferred_payment_method?:
            | Database["public"]["Enums"]["payment_method"]
            | null
          probation_months?: number | null
          service_scope?: string | null
          service_title?: string | null
          start_date?: string
          state_region?: string | null
          tax_identifiers?: Json
          tax_residency?: string | null
          updated_at?: string
          weekly_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_credentials: {
        Row: {
          ciphertext: string
          config: Json
          provider: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          ciphertext: string
          config?: Json
          provider: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ciphertext?: string
          config?: Json
          provider?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "integration_credentials_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_adjustments: {
        Row: {
          amount: number
          created_at: string
          id: string
          invoice_id: string
          reason: string
          recorded_by: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          invoice_id: string
          reason: string
          recorded_by?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          reason?: string
          recorded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_adjustments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_adjustments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_events: {
        Row: {
          actor_id: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["invoice_status"] | null
          id: string
          invoice_id: string
          line_id: string | null
          note: string | null
          to_status: Database["public"]["Enums"]["invoice_status"]
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["invoice_status"] | null
          id?: string
          invoice_id: string
          line_id?: string | null
          note?: string | null
          to_status: Database["public"]["Enums"]["invoice_status"]
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["invoice_status"] | null
          id?: string
          invoice_id?: string
          line_id?: string | null
          note?: string | null
          to_status?: Database["public"]["Enums"]["invoice_status"]
        }
        Relationships: [
          {
            foreignKeyName: "invoice_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_events_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_events_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "invoice_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_lines: {
        Row: {
          amount: number
          description: string
          hours: number | null
          id: string
          invoice_id: string
          kind: Database["public"]["Enums"]["invoice_line_kind"]
          position: number
          rate: number | null
          receipt_document_version_id: string | null
        }
        Insert: {
          amount: number
          description: string
          hours?: number | null
          id?: string
          invoice_id: string
          kind: Database["public"]["Enums"]["invoice_line_kind"]
          position: number
          rate?: number | null
          receipt_document_version_id?: string | null
        }
        Update: {
          amount?: number
          description?: string
          hours?: number | null
          id?: string
          invoice_id?: string
          kind?: Database["public"]["Enums"]["invoice_line_kind"]
          position?: number
          rate?: number | null
          receipt_document_version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_lines_receipt_document_version_id_fkey"
            columns: ["receipt_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_sequences: {
        Row: {
          employee_id: string
          last: number
          year_month: string
        }
        Insert: {
          employee_id: string
          last: number
          year_month: string
        }
        Update: {
          employee_id?: string
          last?: number
          year_month?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_sequences_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          agreement_version_id: string
          confirmed_at: string | null
          contractor_snapshot: Json | null
          created_at: string
          created_by: string | null
          currency: string
          document_version_id: string | null
          due_date: string | null
          employee_id: string
          entity_snapshot: Json | null
          external_number: string | null
          id: string
          idempotency_key: string
          kind: Database["public"]["Enums"]["invoice_kind"]
          number: string | null
          period_end: string
          period_start: string
          source: Database["public"]["Enums"]["invoice_source"]
          statement_document_version_id: string | null
          statement_snapshot: Json
          status: Database["public"]["Enums"]["invoice_status"]
          submitted_at: string | null
          supersedes_id: string | null
          total: number
          updated_at: string
          amount_due: string | null
          outstanding: string | null
        }
        Insert: {
          agreement_version_id: string
          confirmed_at?: string | null
          contractor_snapshot?: Json | null
          created_at?: string
          created_by?: string | null
          currency: string
          document_version_id?: string | null
          due_date?: string | null
          employee_id: string
          entity_snapshot?: Json | null
          external_number?: string | null
          id?: string
          idempotency_key: string
          kind?: Database["public"]["Enums"]["invoice_kind"]
          number?: string | null
          period_end: string
          period_start: string
          source?: Database["public"]["Enums"]["invoice_source"]
          statement_document_version_id?: string | null
          statement_snapshot: Json
          status?: Database["public"]["Enums"]["invoice_status"]
          submitted_at?: string | null
          supersedes_id?: string | null
          total: number
          updated_at?: string
        }
        Update: {
          agreement_version_id?: string
          confirmed_at?: string | null
          contractor_snapshot?: Json | null
          created_at?: string
          created_by?: string | null
          currency?: string
          document_version_id?: string | null
          due_date?: string | null
          employee_id?: string
          entity_snapshot?: Json | null
          external_number?: string | null
          id?: string
          idempotency_key?: string
          kind?: Database["public"]["Enums"]["invoice_kind"]
          number?: string | null
          period_end?: string
          period_start?: string
          source?: Database["public"]["Enums"]["invoice_source"]
          statement_document_version_id?: string | null
          statement_snapshot?: Json
          status?: Database["public"]["Enums"]["invoice_status"]
          submitted_at?: string | null
          supersedes_id?: string | null
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_agreement_version_id_fkey"
            columns: ["agreement_version_id"]
            isOneToOne: false
            referencedRelation: "offer_letter_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_document_version_id_fkey"
            columns: ["document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_statement_document_version_id_fkey"
            columns: ["statement_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      ip_contributions: {
        Row: {
          agreement_id: string | null
          component: string
          contributed_on: string
          created_at: string
          created_by: string | null
          description: string
          employee_id: string
          id: string
          pre_existing_ip: string | null
          project: string
          references: string[]
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          task_id: string | null
          third_party_materials: string | null
          work_update_id: string | null
        }
        Insert: {
          agreement_id?: string | null
          component: string
          contributed_on: string
          created_at?: string
          created_by?: string | null
          description: string
          employee_id: string
          id?: string
          pre_existing_ip?: string | null
          project: string
          references?: string[]
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          task_id?: string | null
          third_party_materials?: string | null
          work_update_id?: string | null
        }
        Update: {
          agreement_id?: string | null
          component?: string
          contributed_on?: string
          created_at?: string
          created_by?: string | null
          description?: string
          employee_id?: string
          id?: string
          pre_existing_ip?: string | null
          project?: string
          references?: string[]
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          task_id?: string | null
          third_party_materials?: string | null
          work_update_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ip_contributions_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ip_contributions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ip_contributions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ip_contributions_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ip_contributions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ip_contributions_work_update_id_fkey"
            columns: ["work_update_id"]
            isOneToOne: false
            referencedRelation: "work_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          dedupe_key: string
          id: string
          kind: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          created_at?: string
          dedupe_key: string
          id?: string
          kind: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_letter_drafts: {
        Row: {
          body_md: string
          offer_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          body_md: string
          offer_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_md?: string
          offer_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offer_letter_drafts_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: true
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_letter_templates: {
        Row: {
          agreement_type: Database["public"]["Enums"]["agreement_type"]
          body_md: string
          created_at: string
          id: string
          is_default: boolean
          name: string
          updated_at: string
        }
        Insert: {
          agreement_type?: Database["public"]["Enums"]["agreement_type"]
          body_md: string
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          agreement_type?: Database["public"]["Enums"]["agreement_type"]
          body_md?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      offer_letter_versions: {
        Row: {
          body_md: string
          checksum: string | null
          document_version_id: string
          entity_snapshot: Json | null
          id: string
          issued_at: string
          issued_by: string
          offer_id: string
          version_no: number
        }
        Insert: {
          body_md: string
          checksum?: string | null
          document_version_id: string
          entity_snapshot?: Json | null
          id?: string
          issued_at?: string
          issued_by: string
          offer_id: string
          version_no: number
        }
        Update: {
          body_md?: string
          checksum?: string | null
          document_version_id?: string
          entity_snapshot?: Json | null
          id?: string
          issued_at?: string
          issued_by?: string
          offer_id?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "offer_letter_versions_document_version_id_fkey"
            columns: ["document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_letter_versions_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_letters: {
        Row: {
          agreement_type: Database["public"]["Enums"]["agreement_type"]
          created_at: string
          created_by: string
          current_version_id: string | null
          employee_id: string
          id: string
          parent_id: string | null
          responded_at: string | null
          responded_version_id: string | null
          signed_document_version_id: string | null
          status: Database["public"]["Enums"]["offer_status"]
          title: string | null
          updated_at: string
        }
        Insert: {
          agreement_type?: Database["public"]["Enums"]["agreement_type"]
          created_at?: string
          created_by: string
          current_version_id?: string | null
          employee_id: string
          id?: string
          parent_id?: string | null
          responded_at?: string | null
          responded_version_id?: string | null
          signed_document_version_id?: string | null
          status?: Database["public"]["Enums"]["offer_status"]
          title?: string | null
          updated_at?: string
        }
        Update: {
          agreement_type?: Database["public"]["Enums"]["agreement_type"]
          created_at?: string
          created_by?: string
          current_version_id?: string | null
          employee_id?: string
          id?: string
          parent_id?: string | null
          responded_at?: string | null
          responded_version_id?: string | null
          signed_document_version_id?: string | null
          status?: Database["public"]["Enums"]["offer_status"]
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "offer_letters_current_version_fkey"
            columns: ["id", "current_version_id"]
            isOneToOne: false
            referencedRelation: "offer_letter_versions"
            referencedColumns: ["offer_id", "id"]
          },
          {
            foreignKeyName: "offer_letters_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_letters_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_letters_responded_version_fkey"
            columns: ["id", "responded_version_id"]
            isOneToOne: false
            referencedRelation: "offer_letter_versions"
            referencedColumns: ["offer_id", "id"]
          },
          {
            foreignKeyName: "offer_letters_signed_document_version_id_fkey"
            columns: ["signed_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_signatures: {
        Row: {
          id: string
          ip: string | null
          offer_id: string
          original_checksum: string | null
          signature_png: string
          signed_at: string
          signed_document_version_id: string | null
          signer_id: string
          typed_name: string
          user_agent: string | null
          version_id: string
        }
        Insert: {
          id?: string
          ip?: string | null
          offer_id: string
          original_checksum?: string | null
          signature_png: string
          signed_at?: string
          signed_document_version_id?: string | null
          signer_id: string
          typed_name: string
          user_agent?: string | null
          version_id: string
        }
        Update: {
          id?: string
          ip?: string | null
          offer_id?: string
          original_checksum?: string | null
          signature_png?: string
          signed_at?: string
          signed_document_version_id?: string | null
          signer_id?: string
          typed_name?: string
          user_agent?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "offer_signatures_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_signatures_signed_document_version_id_fkey"
            columns: ["signed_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_signatures_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offer_signatures_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: true
            referencedRelation: "offer_letter_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      org_compliance_assessments: {
        Row: {
          evidence_document_version_id: string | null
          notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["compliance_status"]
          topic: Database["public"]["Enums"]["org_assessment_topic"]
        }
        Insert: {
          evidence_document_version_id?: string | null
          notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["compliance_status"]
          topic: Database["public"]["Enums"]["org_assessment_topic"]
        }
        Update: {
          evidence_document_version_id?: string | null
          notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["compliance_status"]
          topic?: Database["public"]["Enums"]["org_assessment_topic"]
        }
        Relationships: [
          {
            foreignKeyName: "org_compliance_assessments_evidence_document_version_id_fkey"
            columns: ["evidence_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_compliance_assessments_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      org_settings: {
        Row: {
          abn: string | null
          acn: string | null
          attendance_rules: Json
          billing_email: string | null
          brand_accent: string
          company_address: string | null
          company_email: string | null
          company_phone: string | null
          default_payment_terms_days: number
          gst_status: Database["public"]["Enums"]["gst_status"]
          id: boolean
          invoice_number_pattern: string
          invoice_request_opens_days_before: number
          legal_name: string | null
          logo_path: string | null
          org_name: string
          registered_country: string | null
          reporting_currency: string
          reporting_tz: string
          signatory_name: string | null
          signatory_title: string | null
          updated_at: string | null
          updated_by: string | null
          website: string | null
        }
        Insert: {
          abn?: string | null
          acn?: string | null
          attendance_rules?: Json
          billing_email?: string | null
          brand_accent?: string
          company_address?: string | null
          company_email?: string | null
          company_phone?: string | null
          default_payment_terms_days?: number
          gst_status?: Database["public"]["Enums"]["gst_status"]
          id?: boolean
          invoice_number_pattern?: string
          invoice_request_opens_days_before?: number
          legal_name?: string | null
          logo_path?: string | null
          org_name?: string
          registered_country?: string | null
          reporting_currency?: string
          reporting_tz?: string
          signatory_name?: string | null
          signatory_title?: string | null
          updated_at?: string | null
          updated_by?: string | null
          website?: string | null
        }
        Update: {
          abn?: string | null
          acn?: string | null
          attendance_rules?: Json
          billing_email?: string | null
          brand_accent?: string
          company_address?: string | null
          company_email?: string | null
          company_phone?: string | null
          default_payment_terms_days?: number
          gst_status?: Database["public"]["Enums"]["gst_status"]
          id?: boolean
          invoice_number_pattern?: string
          invoice_request_opens_days_before?: number
          legal_name?: string | null
          logo_path?: string | null
          org_name?: string
          registered_country?: string | null
          reporting_currency?: string
          reporting_tz?: string
          signatory_name?: string | null
          signatory_title?: string | null
          updated_at?: string | null
          updated_by?: string | null
          website?: string | null
        }
        Relationships: []
      }
      outbound_messages: {
        Row: {
          attempts: number
          channel: string
          created_at: string
          dedupe_key: string
          id: string
          last_error_code: string | null
          next_attempt_at: string
          payload: Json
          status: string
          template_key: string
          to_user: string
        }
        Insert: {
          attempts?: number
          channel?: string
          created_at?: string
          dedupe_key: string
          id?: string
          last_error_code?: string | null
          next_attempt_at?: string
          payload?: Json
          status?: string
          template_key: string
          to_user: string
        }
        Update: {
          attempts?: number
          channel?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          last_error_code?: string | null
          next_attempt_at?: string
          payload?: Json
          status?: string
          template_key?: string
          to_user?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbound_messages_to_user_fkey"
            columns: ["to_user"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_received: number | null
          amount_sent: number
          aud_debited: number | null
          confirmation_document_version_id: string | null
          confirmation_no: string
          contractor_ack_at: string | null
          currency: string
          discrepancy_note: string | null
          fee_currency: string | null
          fees: number | null
          fx_rate: number | null
          id: string
          idempotency_key: string | null
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          notes: string | null
          paid_on: string
          receipt_document_version_id: string | null
          recipient_currency: string | null
          recorded_at: string
          recorded_by: string
          transaction_ref: string | null
          verification: Database["public"]["Enums"]["payment_verification"]
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          amount_received?: number | null
          amount_sent: number
          aud_debited?: number | null
          confirmation_document_version_id?: string | null
          confirmation_no: string
          contractor_ack_at?: string | null
          currency: string
          discrepancy_note?: string | null
          fee_currency?: string | null
          fees?: number | null
          fx_rate?: number | null
          id?: string
          idempotency_key?: string | null
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          paid_on: string
          receipt_document_version_id?: string | null
          recipient_currency?: string | null
          recorded_at?: string
          recorded_by?: string
          transaction_ref?: string | null
          verification?: Database["public"]["Enums"]["payment_verification"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount_received?: number | null
          amount_sent?: number
          aud_debited?: number | null
          confirmation_document_version_id?: string | null
          confirmation_no?: string
          contractor_ack_at?: string | null
          currency?: string
          discrepancy_note?: string | null
          fee_currency?: string | null
          fees?: number | null
          fx_rate?: number | null
          id?: string
          idempotency_key?: string | null
          invoice_id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          paid_on?: string
          receipt_document_version_id?: string | null
          recipient_currency?: string | null
          recorded_at?: string
          recorded_by?: string
          transaction_ref?: string | null
          verification?: Database["public"]["Enums"]["payment_verification"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_confirmation_document_version_id_fkey"
            columns: ["confirmation_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_receipt_document_version_id_fkey"
            columns: ["receipt_document_version_id"]
            isOneToOne: false
            referencedRelation: "employee_document_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        Insert: {
          count: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      request_attachments: {
        Row: {
          created_at: string
          created_by: string | null
          file_name: string
          id: string
          mime_type: string
          request_id: string
          size_bytes: number
          storage_path: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          file_name: string
          id?: string
          mime_type: string
          request_id: string
          size_bytes: number
          storage_path: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_name?: string
          id?: string
          mime_type?: string
          request_id?: string
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_attachments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "request_attachments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_messages: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          request_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          id?: string
          request_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "request_messages_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      requests: {
        Row: {
          body: string
          claimed_minutes: number | null
          created_at: string
          employee_id: string
          id: string
          requested_end: string | null
          requested_start: string | null
          status: Database["public"]["Enums"]["employee_request_status"]
          subject: string
          type: Database["public"]["Enums"]["request_type"]
          updated_at: string
          work_date: string | null
        }
        Insert: {
          body: string
          claimed_minutes?: number | null
          created_at?: string
          employee_id: string
          id?: string
          requested_end?: string | null
          requested_start?: string | null
          status?: Database["public"]["Enums"]["employee_request_status"]
          subject: string
          type: Database["public"]["Enums"]["request_type"]
          updated_at?: string
          work_date?: string | null
        }
        Update: {
          body?: string
          claimed_minutes?: number | null
          created_at?: string
          employee_id?: string
          id?: string
          requested_end?: string | null
          requested_start?: string | null
          status?: Database["public"]["Enums"]["employee_request_status"]
          subject?: string
          type?: Database["public"]["Enums"]["request_type"]
          updated_at?: string
          work_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "requests_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_policies: {
        Row: {
          legal_hold: boolean
          notes: string | null
          record_type: string
          years: number | null
        }
        Insert: {
          legal_hold?: boolean
          notes?: string | null
          record_type: string
          years?: number | null
        }
        Update: {
          legal_hold?: boolean
          notes?: string | null
          record_type?: string
          years?: number | null
        }
        Relationships: []
      }
      service_fee_terms: {
        Row: {
          additional_hours_policy: Database["public"]["Enums"]["additional_hours_policy"]
          additional_rate: number | null
          agreement_id: string | null
          created_at: string
          created_by: string | null
          currency: string
          effective_from: string
          employee_id: string
          hourly_rate: number | null
          id: string
          method: Database["public"]["Enums"]["fee_method"]
          monthly_fee: number | null
          monthly_target_hours: number | null
          payment_frequency: Database["public"]["Enums"]["payment_frequency"]
          payment_terms_days: number | null
          reason: string
          reimbursements_allowed: boolean
          target_basis: Database["public"]["Enums"]["fee_target_basis"]
          weekly_target_hours: number | null
        }
        Insert: {
          additional_hours_policy?: Database["public"]["Enums"]["additional_hours_policy"]
          additional_rate?: number | null
          agreement_id?: string | null
          created_at?: string
          created_by?: string | null
          currency: string
          effective_from: string
          employee_id: string
          hourly_rate?: number | null
          id?: string
          method: Database["public"]["Enums"]["fee_method"]
          monthly_fee?: number | null
          monthly_target_hours?: number | null
          payment_frequency?: Database["public"]["Enums"]["payment_frequency"]
          payment_terms_days?: number | null
          reason: string
          reimbursements_allowed?: boolean
          target_basis?: Database["public"]["Enums"]["fee_target_basis"]
          weekly_target_hours?: number | null
        }
        Update: {
          additional_hours_policy?: Database["public"]["Enums"]["additional_hours_policy"]
          additional_rate?: number | null
          agreement_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          effective_from?: string
          employee_id?: string
          hourly_rate?: number | null
          id?: string
          method?: Database["public"]["Enums"]["fee_method"]
          monthly_fee?: number | null
          monthly_target_hours?: number | null
          payment_frequency?: Database["public"]["Enums"]["payment_frequency"]
          payment_terms_days?: number | null
          reason?: string
          reimbursements_allowed?: boolean
          target_basis?: Database["public"]["Enums"]["fee_target_basis"]
          weekly_target_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "service_fee_terms_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "offer_letters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_fee_terms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_fee_terms_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      service_month_targets: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          month: string
          reason: string
          target_hours: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          month: string
          reason: string
          target_hours: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          month?: string
          reason?: string
          target_hours?: number
        }
        Relationships: [
          {
            foreignKeyName: "service_month_targets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_month_targets_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          clock_off_at: string | null
          clock_off_explanation: string | null
          clock_on_at: string
          clock_on_explanation: string | null
          created_at: string
          employee_id: string
          explanation_outstanding: boolean
          id: string
          original_clock_off_at: string | null
          original_clock_on_at: string
          source: string
          work_date: string
        }
        Insert: {
          clock_off_at?: string | null
          clock_off_explanation?: string | null
          clock_on_at: string
          clock_on_explanation?: string | null
          created_at?: string
          employee_id: string
          explanation_outstanding?: boolean
          id?: string
          original_clock_off_at?: string | null
          original_clock_on_at: string
          source?: string
          work_date: string
        }
        Update: {
          clock_off_at?: string | null
          clock_off_explanation?: string | null
          clock_on_at?: string
          clock_on_explanation?: string | null
          created_at?: string
          employee_id?: string
          explanation_outstanding?: boolean
          id?: string
          original_clock_off_at?: string | null
          original_clock_on_at?: string
          source?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      task_attachments: {
        Row: {
          created_at: string
          created_by: string | null
          file_name: string
          id: string
          mime_type: string
          size_bytes: number
          storage_path: string
          task_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          file_name: string
          id?: string
          mime_type: string
          size_bytes: number
          storage_path: string
          task_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_name?: string
          id?: string
          mime_type?: string
          size_bytes?: number
          storage_path?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_attachments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_attachments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          task_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          id?: string
          task_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_department_id: string | null
          assignee_employee_id: string | null
          created_at: string
          created_by: string | null
          description: string
          due_date: string | null
          id: string
          priority: Database["public"]["Enums"]["task_priority"]
          start_date: string | null
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        Insert: {
          assignee_department_id?: string | null
          assignee_employee_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["task_priority"]
          start_date?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assignee_department_id?: string | null
          assignee_employee_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["task_priority"]
          start_date?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_department_id_fkey"
            columns: ["assignee_department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_assignee_employee_id_fkey"
            columns: ["assignee_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      work_update_attachments: {
        Row: {
          created_at: string
          created_by: string | null
          drive_file_id: string | null
          file_name: string
          id: string
          mime_type: string
          size_bytes: number
          storage_path: string
          work_update_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          drive_file_id?: string | null
          file_name: string
          id?: string
          mime_type: string
          size_bytes: number
          storage_path: string
          work_update_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          drive_file_id?: string | null
          file_name?: string
          id?: string
          mime_type?: string
          size_bytes?: number
          storage_path?: string
          work_update_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_update_attachments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_update_attachments_work_update_id_fkey"
            columns: ["work_update_id"]
            isOneToOne: false
            referencedRelation: "work_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      work_update_revisions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          links: Json
          summary: string
          task_ids: string[]
          work_update_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          links: Json
          summary: string
          task_ids?: string[]
          work_update_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          links?: Json
          summary?: string
          task_ids?: string[]
          work_update_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_update_revisions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_update_revisions_work_update_id_fkey"
            columns: ["work_update_id"]
            isOneToOne: false
            referencedRelation: "work_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      work_update_tasks: {
        Row: {
          task_id: string
          work_update_id: string
        }
        Insert: {
          task_id: string
          work_update_id: string
        }
        Update: {
          task_id?: string
          work_update_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_update_tasks_task_fk"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_update_tasks_work_update_id_fkey"
            columns: ["work_update_id"]
            isOneToOne: false
            referencedRelation: "work_updates"
            referencedColumns: ["id"]
          },
        ]
      }
      work_updates: {
        Row: {
          created_at: string
          drive_folder_id: string | null
          drive_status: Database["public"]["Enums"]["drive_status"]
          drive_summary_file_id: string | null
          employee_id: string
          id: string
          links: Json
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["work_update_status"]
          submitted_at: string | null
          summary: string
          updated_at: string
          work_date: string
        }
        Insert: {
          created_at?: string
          drive_folder_id?: string | null
          drive_status?: Database["public"]["Enums"]["drive_status"]
          drive_summary_file_id?: string | null
          employee_id: string
          id?: string
          links?: Json
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["work_update_status"]
          submitted_at?: string | null
          summary?: string
          updated_at?: string
          work_date: string
        }
        Update: {
          created_at?: string
          drive_folder_id?: string | null
          drive_status?: Database["public"]["Enums"]["drive_status"]
          drive_summary_file_id?: string | null
          employee_id?: string
          id?: string
          links?: Json
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["work_update_status"]
          submitted_at?: string | null
          summary?: string
          updated_at?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_updates_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_updates_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      effective_availability: {
        Row: {
          employee_id: string | null
          ends_at: string | null
          starts_at: string | null
          submission_id: string | null
          work_date: string | null
        }
        Relationships: [
          {
            foreignKeyName: "availability_submissions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_flags: {
        Row: {
          record_date: string | null
          record_id: string | null
          record_type: string | null
          retain_until: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      acknowledge_payment: {
        Args: { p_id: string; p_ok: boolean; p_note?: string }
        Returns: undefined
      }
      add_request_message: {
        Args: { p_request: string; p_body: string }
        Returns: string
      }
      add_task_comment: {
        Args: { p_task: string; p_body: string }
        Returns: string
      }
      all_https_urls: {
        Args: { p_urls: string[] }
        Returns: boolean
      }
      amount_due: {
        Args: { "": Database["public"]["Tables"]["invoices"]["Row"] }
        Returns: string
      }
      approve_attendance_day: {
        Args: { p_employee: string; p_date: string }
        Returns: undefined
      }
      attach_signed_copy: {
        Args: { p_offer_id: string; p_version_id: string }
        Returns: undefined
      }
      attendance_correct: {
        Args: {
          p_shift_id: string
          p_field: string
          p_value: string
          p_reason: string
        }
        Returns: string
      }
      attendance_correct_break: {
        Args: {
          p_break_id: string
          p_field: string
          p_value: string
          p_reason: string
        }
        Returns: string
      }
      attendance_explain: {
        Args: { p_shift_id: string; p_kind: string; p_text: string }
        Returns: undefined
      }
      attendance_punch: {
        Args: { p_action: string; p_key: string; p_end_open_break?: boolean }
        Returns: Json
      }
      attendance_work_date: {
        Args: { p_at: string }
        Returns: string
      }
      au_fy_end: {
        Args: { p_date: string }
        Returns: string
      }
      auth_email_for_username: {
        Args: { p_username: string }
        Returns: {
          user_id: string
          email: string
          role: Database["public"]["Enums"]["user_role"]
          status: Database["public"]["Enums"]["account_status"]
        }[]
      }
      bank_details_masked: {
        Args: { p_employee: string }
        Returns: {
          last4: string
          approved_at: string
          approved_by: string
          pending_id: string
          pending_last4: string
          pending_requested_at: string
        }[]
      }
      can_see_task: {
        Args: { p_task: string }
        Returns: boolean
      }
      claim_drive_sync_job: {
        Args: { p_work_update?: string; p_document_version?: string }
        Returns: {
          attempts: number
          next_attempt_at: string
        }[]
      }
      create_request: {
        Args: {
          p_type: Database["public"]["Enums"]["request_type"]
          p_subject: string
          p_body: string
          p_work_date?: string
          p_start?: string
          p_end?: string
          p_claimed_minutes?: number
        }
        Returns: string
      }
      current_app_user_status: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["account_status"]
      }
      decide_bank_change: {
        Args: { p_id: string; p_approve: boolean; p_note?: string }
        Returns: undefined
      }
      document_current_version_no: {
        Args: { p_document: string }
        Returns: number
      }
      entity_issue_blockers: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      expire_compliance_items: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      finance_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          currency: string
          pending_count: number
          pending_total: string
          approved_count: number
          approved_total: string
          overdue_count: number
          overdue_total: string
          outstanding_total: string
          paid_this_month: string
        }[]
      }
      flag_missing_clock_offs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      invoice_amount_due: {
        Args: { p_invoice: string }
        Returns: number
      }
      invoice_outstanding: {
        Args: { p_invoice: string }
        Returns: number
      }
      invoice_request_check: {
        Args: { p_employee: string; p_start: string; p_end: string }
        Returns: string
      }
      is_active_user: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      link_signed_document: {
        Args: { p_signature: string; p_version: string }
        Returns: undefined
      }
      mark_attendance_day: {
        Args: { p_employee: string; p_date: string }
        Returns: undefined
      }
      my_bank_details: {
        Args: Record<PropertyKey, never>
        Returns: {
          last4: string
          approved_at: string
          pending_last4: string
          pending_requested_at: string
        }[]
      }
      my_department_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      next_invoice_number: {
        Args: { p_employee: string; p_period_end: string }
        Returns: string
      }
      notify: {
        Args: {
          p_user: string
          p_kind: string
          p_title: string
          p_link: string
          p_dedupe: string
        }
        Returns: string
      }
      outstanding: {
        Args: { "": Database["public"]["Tables"]["invoices"]["Row"] }
        Returns: string
      }
      payment_outstanding_after: {
        Args: { p_payment: string }
        Returns: number
      }
      prepare_invoice: {
        Args: {
          p_period_start: string
          p_period_end: string
          p_kind: Database["public"]["Enums"]["invoice_kind"]
          p_reimbursements?: Json
          p_idempotency?: string
        }
        Returns: string
      }
      rate_limit_hit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      record_attendance_evaluation: {
        Args: {
          p_employee: string
          p_date: string
          p_status: Database["public"]["Enums"]["attendance_day_status"]
          p_scheduled_min: number
          p_net_min: number
          p_break_min: number
          p_results: Json
          p_expected_generation?: number
          p_expected_version?: string
        }
        Returns: string
      }
      record_invoice_adjustment: {
        Args: { p_invoice: string; p_amount: number; p_reason: string }
        Returns: string
      }
      record_payment: {
        Args: {
          p_invoice: string
          p_paid_on: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_amount_sent: number
          p_currency: string
          p_amount_received?: number
          p_recipient_currency?: string
          p_aud_debited?: number
          p_fx_rate?: number
          p_fees?: number
          p_fee_currency?: string
          p_transaction_ref?: string
          p_notes?: string
          p_idempotency?: string
        }
        Returns: string
      }
      reject_attendance_day: {
        Args: { p_employee: string; p_date: string; p_reason: string }
        Returns: undefined
      }
      render_invoice_number: {
        Args: {
          p_pattern: string
          p_code: string
          p_period_end: string
          p_seq: number
        }
        Returns: string
      }
      report_aud_expenditure: {
        Args: { p_from: string; p_to: string }
        Returns: {
          payment_id: string
          confirmation_no: string
          paid_on: string
          employee_code: string
          contractor: string
          currency: string
          amount_sent: string
          aud_debited: string
          fees: string
          fee_currency: string
          implied_rate: string
        }[]
      }
      report_invoices: {
        Args: { p_from: string; p_to: string }
        Returns: {
          invoice_id: string
          number: string
          employee_code: string
          contractor: string
          kind: string
          status: string
          period_start: string
          period_end: string
          due_date: string
          currency: string
          total: string
          adjustments: string
          amount_due: string
          paid: string
          outstanding: string
        }[]
      }
      report_outstanding: {
        Args: { p_from: string; p_to: string }
        Returns: {
          invoice_id: string
          number: string
          employee_code: string
          contractor: string
          period_end: string
          due_date: string
          currency: string
          amount_due: string
          paid: string
          outstanding: string
        }[]
      }
      report_payments: {
        Args: { p_from: string; p_to: string }
        Returns: {
          payment_id: string
          confirmation_no: string
          paid_on: string
          invoice_number: string
          employee_code: string
          contractor: string
          method: string
          currency: string
          amount_sent: string
          amount_received: string
          recipient_currency: string
          aud_debited: string
          fx_rate: string
          fees: string
          fee_currency: string
          transaction_ref: string
          verification: string
        }[]
      }
      report_service_hours: {
        Args: { p_from: string; p_to: string }
        Returns: {
          employee_code: string
          contractor: string
          month: string
          currency: string
          approved_hours: string
          contracted_fee: string
          hourly_rate: string
          statement_total: string
          source: string
        }[]
      }
      report_totals: {
        Args: { p_from: string; p_to: string }
        Returns: {
          currency: string
          invoiced: string
          paid: string
          outstanding: string
          aud_debited: string
        }[]
      }
      request_attendance_correction: {
        Args: { p_employee: string; p_date: string; p_note: string }
        Returns: undefined
      }
      resolve_request: {
        Args: {
          p_request: string
          p_status: Database["public"]["Enums"]["employee_request_status"]
          p_body: string
        }
        Returns: undefined
      }
      respond_to_offer: {
        Args: { p_offer_id: string; p_version_id: string; p_accept: boolean }
        Returns: undefined
      }
      review_availability: {
        Args: {
          p_submission_id: string
          p_decision: Database["public"]["Enums"]["availability_status"]
          p_reason: string
        }
        Returns: undefined
      }
      review_invoice: {
        Args: {
          p_invoice: string
          p_action: Database["public"]["Enums"]["invoice_review_action"]
          p_note?: string
          p_line?: string
        }
        Returns: undefined
      }
      review_work_update: {
        Args: { p_id: string; p_decision: string; p_note: string }
        Returns: undefined
      }
      revoke_user_sessions: {
        Args: { p_user: string }
        Returns: undefined
      }
      save_onboarding_draft: {
        Args: { p: Json }
        Returns: undefined
      }
      save_work_update: {
        Args: {
          p_work_date: string
          p_summary: string
          p_links: Json
          p_task_ids?: string[]
          p_submit?: boolean
        }
        Returns: string
      }
      service_segments: {
        Args: { p_employee: string; p_start: string; p_end: string }
        Returns: {
          seg_start: string
          seg_end: string
          seg_days: number
          month_days: number
          term_id: string
          month_target: number
          target_missing: boolean
        }[]
      }
      service_statement: {
        Args: { p_employee: string; p_start: string; p_end: string }
        Returns: Json
      }
      set_display_tz: {
        Args: { p_tz: string }
        Returns: undefined
      }
      set_task_status: {
        Args: {
          p_task: string
          p_status: Database["public"]["Enums"]["task_status"]
          p_comment?: string
        }
        Returns: undefined
      }
      sign_offer: {
        Args: {
          p_offer: string
          p_version: string
          p_typed_name: string
          p_signature_png: string
          p_ip: string
          p_user_agent: string
        }
        Returns: string
      }
      submit_availability: {
        Args: {
          p_period_start: string
          p_period_end: string
          p_entry_tz: string
          p_windows: Json
          p_request_id: string
        }
        Returns: string
      }
      submit_compliance_evidence: {
        Args: {
          p_item: Database["public"]["Enums"]["compliance_item"]
          p_version: string
        }
        Returns: undefined
      }
      submit_invoice: {
        Args: {
          p_invoice: string
          p_statement_total: number
          p_external_number?: string
        }
        Returns: string
      }
      submit_onboarding: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      task_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      update_my_profile: {
        Args: { p: Json }
        Returns: undefined
      }
      verify_payment: {
        Args: { p_id: string }
        Returns: undefined
      }
      work_update_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
    }
    Enums: {
      access_system:
        | "github"
        | "figma"
        | "discord"
        | "google_drive"
        | "dev_infrastructure"
        | "staging_infrastructure"
        | "other"
      account_status:
        | "invited"
        | "onboarding"
        | "active"
        | "suspended"
        | "archived"
      additional_hours_policy:
        | "standard_rate"
        | "separate_rate"
        | "included"
        | "requires_approval"
      agreement_type:
        | "offer_letter"
        | "independent_contractor_agreement"
        | "statement_of_work"
        | "ip_assignment"
        | "nda"
        | "information_security_agreement"
        | "contractor_information_declaration"
        | "agreement_variation"
        | "termination_notice"
        | "comprehensive_service_agreement"
      attendance_day_status:
        | "in_progress"
        | "pending_review"
        | "approved"
        | "rejected"
        | "incomplete"
        | "correction_requested"
      availability_status:
        | "pending"
        | "approved"
        | "rejected"
        | "changes_requested"
      business_status: "individual" | "registered_business"
      compensation_period: "hourly" | "monthly" | "annual"
      compliance_item:
        | "classification_assessment"
        | "identity"
        | "tax_residency"
        | "signed_agreement"
        | "ip_assignment"
        | "confidentiality"
        | "information_security"
        | "statement_of_work"
        | "payment_details_verified"
        | "access_permissions"
        | "offboarding"
      compliance_status:
        | "pending"
        | "completed"
        | "requires_review"
        | "not_applicable"
        | "expired"
      document_type:
        | "resume"
        | "offer_letter"
        | "employment_agreement"
        | "contractor_agreement"
        | "nda"
        | "identification"
        | "other"
        | "signed_agreement"
        | "invoice"
        | "service_statement"
        | "payment_confirmation"
        | "transfer_receipt"
        | "compliance_evidence"
        | "reimbursement_receipt"
      drive_status: "not_configured" | "queued" | "synced" | "failed"
      employee_request_status:
        | "open"
        | "awaiting_response"
        | "resolved"
        | "rejected"
      employment_type:
        | "full_time"
        | "part_time"
        | "casual"
        | "contractor"
        | "intern"
      engagement_type: "employee" | "contractor"
      fee_method: "proportional_monthly" | "fixed_monthly" | "hourly"
      fee_target_basis: "fixed" | "calendar" | "agreed"
      gst_status: "unknown" | "registered" | "not_registered"
      invoice_kind: "standard" | "supplementary"
      invoice_line_kind: "base" | "additional" | "reimbursement"
      invoice_review_action:
        | "start_review"
        | "request_changes"
        | "approve"
        | "dispute_line"
        | "cancel"
      invoice_source: "generated" | "external"
      invoice_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "changes_requested"
        | "approved_for_payment"
        | "partially_paid"
        | "paid"
        | "cancelled"
      offer_status: "draft" | "issued" | "accepted" | "declined"
      org_assessment_topic:
        | "contractor_classification"
        | "au_employment_obligations"
        | "bd_employment_obligations"
        | "payg_withholding"
        | "superannuation"
        | "gst"
        | "tpar"
        | "overseas_taxation"
        | "international_payments"
        | "cross_border_privacy"
      payment_frequency: "monthly"
      payment_method: "bank_transfer" | "wise" | "other"
      payment_verification:
        | "recorded"
        | "verified"
        | "acknowledged"
        | "disputed"
      request_type:
        | "attendance_correction"
        | "availability_change"
        | "password_reset"
        | "document_request"
        | "general"
        | "payment"
      task_priority: "low" | "normal" | "high"
      task_status:
        | "upcoming"
        | "todo"
        | "in_progress"
        | "blocked"
        | "submitted"
        | "completed"
      token_kind: "activation" | "password_reset"
      user_role: "admin" | "employee"
      work_update_status:
        | "pending"
        | "submitted"
        | "changes_requested"
        | "reviewed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DefaultSchema = Database[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof Database },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof Database
  }
    ? keyof (Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        Database[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof Database }
  ? (Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      Database[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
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
    | { schema: keyof Database },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof Database
  }
    ? keyof Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof Database }
  ? Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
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
    | { schema: keyof Database },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof Database
  }
    ? keyof Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof Database }
  ? Database[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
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
    | { schema: keyof Database },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof Database
  }
    ? keyof Database[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof Database }
  ? Database[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof Database },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof Database
  }
    ? keyof Database[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof Database }
  ? Database[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      access_system: [
        "github",
        "figma",
        "discord",
        "google_drive",
        "dev_infrastructure",
        "staging_infrastructure",
        "other",
      ],
      account_status: [
        "invited",
        "onboarding",
        "active",
        "suspended",
        "archived",
      ],
      additional_hours_policy: [
        "standard_rate",
        "separate_rate",
        "included",
        "requires_approval",
      ],
      agreement_type: [
        "offer_letter",
        "independent_contractor_agreement",
        "statement_of_work",
        "ip_assignment",
        "nda",
        "information_security_agreement",
        "contractor_information_declaration",
        "agreement_variation",
        "termination_notice",
        "comprehensive_service_agreement",
      ],
      attendance_day_status: [
        "in_progress",
        "pending_review",
        "approved",
        "rejected",
        "incomplete",
        "correction_requested",
      ],
      availability_status: [
        "pending",
        "approved",
        "rejected",
        "changes_requested",
      ],
      business_status: ["individual", "registered_business"],
      compensation_period: ["hourly", "monthly", "annual"],
      compliance_item: [
        "classification_assessment",
        "identity",
        "tax_residency",
        "signed_agreement",
        "ip_assignment",
        "confidentiality",
        "information_security",
        "statement_of_work",
        "payment_details_verified",
        "access_permissions",
        "offboarding",
      ],
      compliance_status: [
        "pending",
        "completed",
        "requires_review",
        "not_applicable",
        "expired",
      ],
      document_type: [
        "resume",
        "offer_letter",
        "employment_agreement",
        "contractor_agreement",
        "nda",
        "identification",
        "other",
        "signed_agreement",
        "invoice",
        "service_statement",
        "payment_confirmation",
        "transfer_receipt",
        "compliance_evidence",
        "reimbursement_receipt",
      ],
      drive_status: ["not_configured", "queued", "synced", "failed"],
      employee_request_status: [
        "open",
        "awaiting_response",
        "resolved",
        "rejected",
      ],
      employment_type: [
        "full_time",
        "part_time",
        "casual",
        "contractor",
        "intern",
      ],
      engagement_type: ["employee", "contractor"],
      fee_method: ["proportional_monthly", "fixed_monthly", "hourly"],
      fee_target_basis: ["fixed", "calendar", "agreed"],
      gst_status: ["unknown", "registered", "not_registered"],
      invoice_kind: ["standard", "supplementary"],
      invoice_line_kind: ["base", "additional", "reimbursement"],
      invoice_review_action: [
        "start_review",
        "request_changes",
        "approve",
        "dispute_line",
        "cancel",
      ],
      invoice_source: ["generated", "external"],
      invoice_status: [
        "draft",
        "submitted",
        "under_review",
        "changes_requested",
        "approved_for_payment",
        "partially_paid",
        "paid",
        "cancelled",
      ],
      offer_status: ["draft", "issued", "accepted", "declined"],
      org_assessment_topic: [
        "contractor_classification",
        "au_employment_obligations",
        "bd_employment_obligations",
        "payg_withholding",
        "superannuation",
        "gst",
        "tpar",
        "overseas_taxation",
        "international_payments",
        "cross_border_privacy",
      ],
      payment_frequency: ["monthly"],
      payment_method: ["bank_transfer", "wise", "other"],
      payment_verification: [
        "recorded",
        "verified",
        "acknowledged",
        "disputed",
      ],
      request_type: [
        "attendance_correction",
        "availability_change",
        "password_reset",
        "document_request",
        "general",
        "payment",
      ],
      task_priority: ["low", "normal", "high"],
      task_status: [
        "upcoming",
        "todo",
        "in_progress",
        "blocked",
        "submitted",
        "completed",
      ],
      token_kind: ["activation", "password_reset"],
      user_role: ["admin", "employee"],
      work_update_status: [
        "pending",
        "submitted",
        "changes_requested",
        "reviewed",
      ],
    },
  },
} as const

