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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      active_unload_batches: {
        Row: {
          completed_at: string | null
          created_at: string
          dried_plant_batch_id: string
          dryer_id: string
          id: string
          started_at: string
          status: string
          unload_quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          dried_plant_batch_id: string
          dryer_id: string
          id?: string
          started_at?: string
          status?: string
          unload_quantity?: number
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          dried_plant_batch_id?: string
          dryer_id?: string
          id?: string
          started_at?: string
          status?: string
          unload_quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "active_unload_batches_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "active_unload_batches_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      active_unload_destinations: {
        Row: {
          active_unload_batch_id: string
          created_at: string
          id: string
          lot_number: string | null
          quantity: number
          target_silo_id: string
        }
        ComputedFields: never
        Insert: {
          active_unload_batch_id: string
          created_at?: string
          id?: string
          lot_number?: string | null
          quantity?: number
          target_silo_id: string
        }
        Update: {
          active_unload_batch_id?: string
          created_at?: string
          id?: string
          lot_number?: string | null
          quantity?: number
          target_silo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "active_unload_destinations_active_unload_batch_id_fkey"
            columns: ["active_unload_batch_id"]
            isOneToOne: false
            referencedRelation: "active_unload_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "active_unload_destinations_target_silo_id_fkey"
            columns: ["target_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      adjustment_reasons: {
        Row: {
          direction: string
          reasons: string[]
          source_type: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          direction: string
          reasons?: string[]
          source_type: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          direction?: string
          reasons?: string[]
          source_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      analysis_records: {
        Row: {
          analysis_group_key: string | null
          analysis_scope: string
          broken: number | null
          created_at: string
          created_by: string | null
          discolour_grain: number | null
          dried_plant_batch_id: string | null
          drying_session_id: string | null
          id: string
          moisture: number | null
          output_batch_id: string | null
          pending_load_key: string | null
          plant_batch_id: string | null
          processing_load_id: string | null
          remaining: number | null
          rice: number | null
          stage: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_group_key?: string | null
          analysis_scope?: string
          broken?: number | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          dried_plant_batch_id?: string | null
          drying_session_id?: string | null
          id?: string
          moisture?: number | null
          output_batch_id?: string | null
          pending_load_key?: string | null
          plant_batch_id?: string | null
          processing_load_id?: string | null
          remaining?: number | null
          rice?: number | null
          stage: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          analysis_group_key?: string | null
          analysis_scope?: string
          broken?: number | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          dried_plant_batch_id?: string | null
          drying_session_id?: string | null
          id?: string
          moisture?: number | null
          output_batch_id?: string | null
          pending_load_key?: string | null
          plant_batch_id?: string | null
          processing_load_id?: string | null
          remaining?: number | null
          rice?: number | null
          stage?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "analysis_records_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analysis_records_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      badge_presets: {
        Row: {
          items: NonNullable<Json>
          preset_key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          items?: NonNullable<Json>
          preset_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          items?: NonNullable<Json>
          preset_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      batch_audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_roles: string | null
          batch_id: string | null
          created_at: string
          details: Json | null
          entity: string
          id: string
          summary: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string | null
          batch_id?: string | null
          created_at?: string
          details?: Json | null
          entity: string
          id?: string
          summary?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string | null
          batch_id?: string | null
          created_at?: string
          details?: Json | null
          entity?: string
          id?: string
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "batch_audit_log_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "batch_audit_log_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "batch_audit_log_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      collections: {
        Row: {
          amount: number
          batch_id: string | null
          collection_category: Database["public"]["Enums"]["collection_category"]
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          notes: string | null
          party_id: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          receipt_date: string
          reference: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          batch_id?: string | null
          collection_category?: Database["public"]["Enums"]["collection_category"]
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          receipt_date?: string
          reference?: string | null
          updated_at?: string | null
        }
        Update: {
          amount?: number
          batch_id?: string | null
          collection_category?: Database["public"]["Enums"]["collection_category"]
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_mode?: Database["public"]["Enums"]["payment_mode"]
          receipt_date?: string
          reference?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "collections_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "collections_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "collections_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collections_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collections_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      cooked_plant_batch_sources: {
        Row: {
          cooked_plant_batch_id: string
          created_at: string
          dried_plant_batch_id: string | null
          id: string
          paddy_batch_id: string | null
          plant_batch_id: string | null
          quantity: number
          source_paddy_silo_id: string
        }
        ComputedFields: never
        Insert: {
          cooked_plant_batch_id: string
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          paddy_batch_id?: string | null
          plant_batch_id?: string | null
          quantity: number
          source_paddy_silo_id: string
        }
        Update: {
          cooked_plant_batch_id?: string
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          paddy_batch_id?: string | null
          plant_batch_id?: string | null
          quantity?: number
          source_paddy_silo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooked_plant_batch_sources_cooked_plant_batch_id_fkey"
            columns: ["cooked_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooked_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batch_sources_source_paddy_silo_id_fkey"
            columns: ["source_paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      cooked_plant_batches: {
        Row: {
          batch_number: number
          cooker_operation_id: string
          cooker_plant_batch_id: string | null
          created_at: string
          dried_plant_batch_id: string | null
          id: string
          lifecycle_version: string | null
          paddy_batch_id: string | null
          process: string
          process_done: string | null
          remaining_quantity: number
          source_load_id: string | null
          status: string
          total_quantity: number
          unloaded_quantity: number
          updated_at: string
          variety: string
        }
        ComputedFields: never
        Insert: {
          batch_number: number
          cooker_operation_id: string
          cooker_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          lifecycle_version?: string | null
          paddy_batch_id?: string | null
          process: string
          process_done?: string | null
          remaining_quantity: number
          source_load_id?: string | null
          status?: string
          total_quantity: number
          unloaded_quantity?: number
          updated_at?: string
          variety: string
        }
        Update: {
          batch_number?: number
          cooker_operation_id?: string
          cooker_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          lifecycle_version?: string | null
          paddy_batch_id?: string | null
          process?: string
          process_done?: string | null
          remaining_quantity?: number
          source_load_id?: string | null
          status?: string
          total_quantity?: number
          unloaded_quantity?: number
          updated_at?: string
          variety?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooked_plant_batches_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batches_cooker_plant_batch_id_fkey"
            columns: ["cooker_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooker_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batches_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooked_plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooked_plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooked_plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_analysis_records: {
        Row: {
          analysis_scope: string
          broken: number | null
          cooked_plant_batch_id: string | null
          cooker_operation_id: string | null
          cooker_plant_batch_id: string | null
          created_at: string
          created_by: string | null
          discolour_grain: number | null
          id: string
          moisture: number | null
          output_batch_id: string | null
          pending_load_key: string | null
          processing_load_id: string | null
          remaining: number | null
          rice: number | null
          stage: string
        }
        ComputedFields: never
        Insert: {
          analysis_scope?: string
          broken?: number | null
          cooked_plant_batch_id?: string | null
          cooker_operation_id?: string | null
          cooker_plant_batch_id?: string | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          id?: string
          moisture?: number | null
          output_batch_id?: string | null
          pending_load_key?: string | null
          processing_load_id?: string | null
          remaining?: number | null
          rice?: number | null
          stage: string
        }
        Update: {
          analysis_scope?: string
          broken?: number | null
          cooked_plant_batch_id?: string | null
          cooker_operation_id?: string | null
          cooker_plant_batch_id?: string | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          id?: string
          moisture?: number | null
          output_batch_id?: string | null
          pending_load_key?: string | null
          processing_load_id?: string | null
          remaining?: number | null
          rice?: number | null
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooker_analysis_records_cooked_plant_batch_id_fkey"
            columns: ["cooked_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooked_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_analysis_records_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_analysis_records_cooker_plant_batch_id_fkey"
            columns: ["cooker_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooker_plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_holding_entries: {
        Row: {
          closed_at: string | null
          cooker_id: string
          created_at: string
          entered_at: string
          id: string
          plant_batch_id: string
          quantity: number
          status: string
          transferred_at: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          cooker_id: string
          created_at?: string
          entered_at?: string
          id?: string
          plant_batch_id: string
          quantity: number
          status?: string
          transferred_at?: string | null
        }
        Update: {
          closed_at?: string | null
          cooker_id?: string
          created_at?: string
          entered_at?: string
          id?: string
          plant_batch_id?: string
          quantity?: number
          status?: string
          transferred_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cooker_holding_entries_cooker_id_fkey"
            columns: ["cooker_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_holding_entries_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_operation_destinations: {
        Row: {
          cooker_operation_id: string
          created_at: string
          destination_silo_id: string
          id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          cooker_operation_id: string
          created_at?: string
          destination_silo_id: string
          id?: string
          quantity: number
        }
        Update: {
          cooker_operation_id?: string
          created_at?: string
          destination_silo_id?: string
          id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "cooker_operation_destinations_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_destinations_destination_silo_id_fkey"
            columns: ["destination_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_operation_sources: {
        Row: {
          cooker_operation_id: string
          created_at: string
          dried_plant_batch_id: string | null
          id: string
          paddy_batch_id: string | null
          paddy_issued_for_production_id: string | null
          plant_batch_id: string | null
          quantity: number
          source_paddy_silo_id: string
        }
        ComputedFields: never
        Insert: {
          cooker_operation_id: string
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          quantity: number
          source_paddy_silo_id: string
        }
        Update: {
          cooker_operation_id?: string
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          quantity?: number
          source_paddy_silo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooker_operation_sources_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operation_sources_source_paddy_silo_id_fkey"
            columns: ["source_paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_operations: {
        Row: {
          actual_duration_seconds: number | null
          batch_number: number | null
          cooker_id: string
          cooking_completed_at: string | null
          cooking_started_at: string | null
          created_at: string
          dried_plant_batch_id: string | null
          id: string
          issued_at: string
          lifecycle_version: string | null
          paddy_batch_id: string | null
          paddy_issued_for_production_id: string | null
          plant_batch_id: string | null
          process: string
          process_done: string | null
          quantity: number
          source_paddy_silo_id: string
          source_process: string | null
          source_variety: string | null
          status: string
          target_duration_seconds: number | null
          transfer_completed_at: string | null
          unload_completed_at: string | null
          unload_started_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actual_duration_seconds?: number | null
          batch_number?: number | null
          cooker_id: string
          cooking_completed_at?: string | null
          cooking_started_at?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          issued_at?: string
          lifecycle_version?: string | null
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          process: string
          process_done?: string | null
          quantity: number
          source_paddy_silo_id: string
          source_process?: string | null
          source_variety?: string | null
          status?: string
          target_duration_seconds?: number | null
          transfer_completed_at?: string | null
          unload_completed_at?: string | null
          unload_started_at?: string | null
          updated_at?: string
        }
        Update: {
          actual_duration_seconds?: number | null
          batch_number?: number | null
          cooker_id?: string
          cooking_completed_at?: string | null
          cooking_started_at?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          issued_at?: string
          lifecycle_version?: string | null
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          process?: string
          process_done?: string | null
          quantity?: number
          source_paddy_silo_id?: string
          source_process?: string | null
          source_variety?: string | null
          status?: string
          target_duration_seconds?: number | null
          transfer_completed_at?: string | null
          unload_completed_at?: string | null
          unload_started_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooker_operations_cooker_id_fkey"
            columns: ["cooker_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operations_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operations_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooker_operations_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "cooker_operations_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operations_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operations_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_operations_source_paddy_silo_id_fkey"
            columns: ["source_paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_plant_batches: {
        Row: {
          batch_number: number
          cooker_operation_id: string
          created_at: string
          id: string
          process: string
          process_done: string
          remaining_quantity: number
          status: string
          total_quantity: number
          updated_at: string
          variety: string
        }
        ComputedFields: never
        Insert: {
          batch_number?: number
          cooker_operation_id: string
          created_at?: string
          id?: string
          process: string
          process_done: string
          remaining_quantity: number
          status?: string
          total_quantity: number
          updated_at?: string
          variety: string
        }
        Update: {
          batch_number?: number
          cooker_operation_id?: string
          created_at?: string
          id?: string
          process?: string
          process_done?: string
          remaining_quantity?: number
          status?: string
          total_quantity?: number
          updated_at?: string
          variety?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooker_plant_batches_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: true
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_runs: {
        Row: {
          cooker_operation_id: string
          created_at: string
          ended_at: string | null
          id: string
          lineage_key: string | null
          process_cycle_number: number | null
          process_done: string | null
          run_number: number
          started_at: string
          target_duration_seconds: number | null
        }
        ComputedFields: never
        Insert: {
          cooker_operation_id: string
          created_at?: string
          ended_at?: string | null
          id?: string
          lineage_key?: string | null
          process_cycle_number?: number | null
          process_done?: string | null
          run_number: number
          started_at?: string
          target_duration_seconds?: number | null
        }
        Update: {
          cooker_operation_id?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          lineage_key?: string | null
          process_cycle_number?: number | null
          process_done?: string | null
          run_number?: number
          started_at?: string
          target_duration_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cooker_runs_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_unload_batches: {
        Row: {
          completed_at: string | null
          cooked_plant_batch_id: string
          cooker_id: string
          cooker_operation_id: string
          created_at: string
          id: string
          started_at: string
          status: string
          unload_quantity: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          cooked_plant_batch_id: string
          cooker_id: string
          cooker_operation_id: string
          created_at?: string
          id?: string
          started_at?: string
          status?: string
          unload_quantity: number
        }
        Update: {
          completed_at?: string | null
          cooked_plant_batch_id?: string
          cooker_id?: string
          cooker_operation_id?: string
          created_at?: string
          id?: string
          started_at?: string
          status?: string
          unload_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "cooker_unload_batches_cooked_plant_batch_id_fkey"
            columns: ["cooked_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooked_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_unload_batches_cooker_id_fkey"
            columns: ["cooker_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_unload_batches_cooker_operation_id_fkey"
            columns: ["cooker_operation_id"]
            isOneToOne: false
            referencedRelation: "cooker_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      cooker_unload_destinations: {
        Row: {
          cooker_unload_batch_id: string
          created_at: string
          id: string
          quantity: number
          target_silo_id: string
        }
        ComputedFields: never
        Insert: {
          cooker_unload_batch_id: string
          created_at?: string
          id?: string
          quantity: number
          target_silo_id: string
        }
        Update: {
          cooker_unload_batch_id?: string
          created_at?: string
          id?: string
          quantity?: number
          target_silo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cooker_unload_destinations_cooker_unload_batch_id_fkey"
            columns: ["cooker_unload_batch_id"]
            isOneToOne: false
            referencedRelation: "cooker_unload_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cooker_unload_destinations_target_silo_id_fkey"
            columns: ["target_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          created_at: string
          gstin: string | null
          id: string
          name: string
          outstanding: number
          party_category: Database["public"]["Enums"]["party_category"] | null
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          gstin?: string | null
          id?: string
          name: string
          outstanding?: number
          party_category?: Database["public"]["Enums"]["party_category"] | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          gstin?: string | null
          id?: string
          name?: string
          outstanding?: number
          party_category?: Database["public"]["Enums"]["party_category"] | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      dried_plant_batch_sources: {
        Row: {
          cooked_plant_batch_id: string | null
          created_at: string
          dried_plant_batch_id: string | null
          dried_source_batch_id: string | null
          dryer_run_id: string | null
          id: string
          plant_batch_id: string | null
          source_quantity: number
        }
        ComputedFields: never
        Insert: {
          cooked_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          dried_source_batch_id?: string | null
          dryer_run_id?: string | null
          id?: string
          plant_batch_id?: string | null
          source_quantity?: number
        }
        Update: {
          cooked_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          dried_source_batch_id?: string | null
          dryer_run_id?: string | null
          id?: string
          plant_batch_id?: string | null
          source_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "dried_plant_batch_sources_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dried_plant_batch_sources_dryer_run_id_fkey"
            columns: ["dryer_run_id"]
            isOneToOne: false
            referencedRelation: "dryer_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dried_plant_batch_sources_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      dried_plant_batches: {
        Row: {
          batch_number: number
          completed_at: string | null
          created_at: string
          dryer_id: string
          dryer_run_id: string | null
          id: string
          lifecycle_version: string | null
          process: string | null
          remaining_quantity: number | null
          source_load_id: string | null
          started_at: string
          status: string
          total_quantity: number
          transfer_completed_at: string | null
          transfer_pending_at: string | null
          unloaded_quantity: number | null
          updated_at: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          batch_number: number
          completed_at?: string | null
          created_at?: string
          dryer_id: string
          dryer_run_id?: string | null
          id?: string
          lifecycle_version?: string | null
          process?: string | null
          remaining_quantity?: number | null
          source_load_id?: string | null
          started_at?: string
          status?: string
          total_quantity?: number
          transfer_completed_at?: string | null
          transfer_pending_at?: string | null
          unloaded_quantity?: number | null
          updated_at?: string
          variety?: string | null
        }
        Update: {
          batch_number?: number
          completed_at?: string | null
          created_at?: string
          dryer_id?: string
          dryer_run_id?: string | null
          id?: string
          lifecycle_version?: string | null
          process?: string | null
          remaining_quantity?: number | null
          source_load_id?: string | null
          started_at?: string
          status?: string
          total_quantity?: number
          transfer_completed_at?: string | null
          transfer_pending_at?: string | null
          unloaded_quantity?: number | null
          updated_at?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dried_plant_batches_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dried_plant_batches_dryer_run_id_fkey"
            columns: ["dryer_run_id"]
            isOneToOne: false
            referencedRelation: "dryer_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      dryer_holding_entries: {
        Row: {
          closed_at: string | null
          created_at: string
          dryer_id: string
          entered_at: string
          id: string
          plant_batch_id: string
          quantity: number
          status: string
          transferred_at: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          dryer_id: string
          entered_at?: string
          id?: string
          plant_batch_id: string
          quantity: number
          status?: string
          transferred_at?: string | null
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          dryer_id?: string
          entered_at?: string
          id?: string
          plant_batch_id?: string
          quantity?: number
          status?: string
          transferred_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dryer_holding_entries_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dryer_holding_entries_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      dryer_runs: {
        Row: {
          actual_duration_seconds: number | null
          batch_number: number | null
          created_at: string
          dried_plant_batch_id: string | null
          dryer_id: string
          ended_at: string | null
          id: string
          lifecycle_version: string | null
          lineage_key: string | null
          plant_batch_id: string | null
          process_cycle_number: number | null
          run_number: number | null
          started_at: string
          target_duration_seconds: number | null
        }
        ComputedFields: never
        Insert: {
          actual_duration_seconds?: number | null
          batch_number?: number | null
          created_at?: string
          dried_plant_batch_id?: string | null
          dryer_id: string
          ended_at?: string | null
          id?: string
          lifecycle_version?: string | null
          lineage_key?: string | null
          plant_batch_id?: string | null
          process_cycle_number?: number | null
          run_number?: number | null
          started_at?: string
          target_duration_seconds?: number | null
        }
        Update: {
          actual_duration_seconds?: number | null
          batch_number?: number | null
          created_at?: string
          dried_plant_batch_id?: string | null
          dryer_id?: string
          ended_at?: string | null
          id?: string
          lifecycle_version?: string | null
          lineage_key?: string | null
          plant_batch_id?: string | null
          process_cycle_number?: number | null
          run_number?: number | null
          started_at?: string
          target_duration_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "dryer_runs_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dryer_runs_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dryer_runs_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      dryer_source_allocations: {
        Row: {
          created_at: string
          drying_session_id: string
          id: string
          plant_batch_id: string | null
          quantity: number
          source_batch_id: string
          source_silo_id: string
          source_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          drying_session_id: string
          id?: string
          plant_batch_id?: string | null
          quantity: number
          source_batch_id: string
          source_silo_id: string
          source_type: string
        }
        Update: {
          created_at?: string
          drying_session_id?: string
          id?: string
          plant_batch_id?: string | null
          quantity?: number
          source_batch_id?: string
          source_silo_id?: string
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "dryer_source_allocations_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      drying_events: {
        Row: {
          cooked_plant_batch_id: string | null
          created_at: string
          destination_place_id: string | null
          dried_plant_batch_id: string | null
          dryer_id: string | null
          dryer_selection_order: number | null
          drying_session_id: string | null
          id: string
          issued_group_key: string | null
          paddy_issued_for_production_id: string | null
          paddy_silo_id: string | null
          plant_batch_id: string | null
          process: string | null
          process_done: string | null
          qty: number
          rice_stage: string | null
          sale_id: string | null
          silo_selection_order: number | null
          source_place_id: string | null
          status: string
          unload_silo_id: string | null
          unloaded_at: string | null
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          cooked_plant_batch_id?: string | null
          created_at?: string
          destination_place_id?: string | null
          dried_plant_batch_id?: string | null
          dryer_id?: string | null
          dryer_selection_order?: number | null
          drying_session_id?: string | null
          id?: string
          issued_group_key?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          plant_batch_id?: string | null
          process?: string | null
          process_done?: string | null
          qty?: number
          rice_stage?: string | null
          sale_id?: string | null
          silo_selection_order?: number | null
          source_place_id?: string | null
          status?: string
          unload_silo_id?: string | null
          unloaded_at?: string | null
          variety?: string | null
        }
        Update: {
          cooked_plant_batch_id?: string | null
          created_at?: string
          destination_place_id?: string | null
          dried_plant_batch_id?: string | null
          dryer_id?: string | null
          dryer_selection_order?: number | null
          drying_session_id?: string | null
          id?: string
          issued_group_key?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          plant_batch_id?: string | null
          process?: string | null
          process_done?: string | null
          qty?: number
          rice_stage?: string | null
          sale_id?: string | null
          silo_selection_order?: number | null
          source_place_id?: string | null
          status?: string
          unload_silo_id?: string | null
          unloaded_at?: string | null
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drying_events_cooked_plant_batch_id_fkey"
            columns: ["cooked_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooked_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_destination_place_id_fkey"
            columns: ["destination_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_paddy_silo_id_fkey"
            columns: ["paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_source_place_id_fkey"
            columns: ["source_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_unload_silo_id_fkey"
            columns: ["unload_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          batch_id: string | null
          category: Database["public"]["Enums"]["expense_category"]
          created_at: string
          created_by: string | null
          expense_date: string
          id: string
          notes: string | null
          party_id: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          batch_id?: string | null
          category?: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          created_by?: string | null
          expense_date?: string
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          updated_at?: string | null
        }
        Update: {
          amount?: number
          batch_id?: string | null
          category?: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          created_by?: string | null
          expense_date?: string
          id?: string
          notes?: string | null
          party_id?: string | null
          payment_mode?: Database["public"]["Enums"]["payment_mode"]
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "expenses_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "expenses_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_arrival_plans: {
        Row: {
          created_at: string
          created_by: string | null
          godown_id: string
          id: string
          lot_number: string
          paddy_batch_id: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity: number
          source: string
          variety: string | null
          workflow_id: string | null
          workflow_type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          godown_id: string
          id?: string
          lot_number: string
          paddy_batch_id?: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity?: number
          source?: string
          variety?: string | null
          workflow_id?: string | null
          workflow_type?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          godown_id?: string
          id?: string
          lot_number?: string
          paddy_batch_id?: string | null
          product?: Database["public"]["Enums"]["product_type"]
          quantity?: number
          source?: string
          variety?: string | null
          workflow_id?: string | null
          workflow_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_arrival_plans_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_arrival_plans_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_arrival_plans_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_arrival_plans_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_batch_counters: {
        Row: {
          last_number: number
          product: Database["public"]["Enums"]["product_type"]
        }
        ComputedFields: never
        Insert: {
          last_number?: number
          product: Database["public"]["Enums"]["product_type"]
        }
        Update: {
          last_number?: number
          product?: Database["public"]["Enums"]["product_type"]
        }
        Relationships: []
      }
      godown_batches: {
        Row: {
          batch_number: string
          created_at: string
          created_by: string | null
          godown_id: string
          id: string
          lot_number: string
          paddy_batch_id: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity: number
          source: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          created_at?: string
          created_by?: string | null
          godown_id: string
          id?: string
          lot_number: string
          paddy_batch_id?: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity?: number
          source?: string
          variety?: string | null
        }
        Update: {
          batch_number?: string
          created_at?: string
          created_by?: string | null
          godown_id?: string
          id?: string
          lot_number?: string
          paddy_batch_id?: string | null
          product?: Database["public"]["Enums"]["product_type"]
          quantity?: number
          source?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_batches_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_lot_inventory: {
        Row: {
          created_at: string
          godown_id: string
          id: string
          lot_number: string
          product: Database["public"]["Enums"]["product_type"] | null
          quantity_qtl: number
          updated_at: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          godown_id: string
          id?: string
          lot_number: string
          product?: Database["public"]["Enums"]["product_type"] | null
          quantity_qtl?: number
          updated_at?: string
          variety?: string | null
        }
        Update: {
          created_at?: string
          godown_id?: string
          id?: string
          lot_number?: string
          product?: Database["public"]["Enums"]["product_type"] | null
          quantity_qtl?: number
          updated_at?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_lot_inventory_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_lots: {
        Row: {
          batch_id: string | null
          created_at: string
          id: string
          lot_number: string
          quantity: number
          source_event_id: string | null
          storage_place_id: string
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          created_at?: string
          id?: string
          lot_number: string
          quantity?: number
          source_event_id?: string | null
          storage_place_id: string
        }
        Update: {
          batch_id?: string | null
          created_at?: string
          id?: string
          lot_number?: string
          quantity?: number
          source_event_id?: string | null
          storage_place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "godown_lots_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_lots_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "godown_lots_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_lots_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "dryer_transfer_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_lots_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "drying_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_lots_storage_place_id_fkey"
            columns: ["storage_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      govt_agencies: {
        Row: {
          contact: string | null
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          contact?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          contact?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      govt_obligations: {
        Row: {
          agency_id: string | null
          batch_id: string | null
          created_at: string
          id: string
          paddy_received_qtl: number
          rice_due_qtl: number
          rice_returned_qtl: number
        }
        ComputedFields: never
        Insert: {
          agency_id?: string | null
          batch_id?: string | null
          created_at?: string
          id?: string
          paddy_received_qtl: number
          rice_due_qtl: number
          rice_returned_qtl?: number
        }
        Update: {
          agency_id?: string | null
          batch_id?: string | null
          created_at?: string
          id?: string
          paddy_received_qtl?: number
          rice_due_qtl?: number
          rice_returned_qtl?: number
        }
        Relationships: [
          {
            foreignKeyName: "govt_obligations_agency_id_fkey"
            columns: ["agency_id"]
            isOneToOne: false
            referencedRelation: "govt_agencies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "govt_obligations_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "govt_obligations_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "govt_obligations_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      grain_mismatch_events: {
        Row: {
          created_at: string
          created_by: string
          created_by_name: string
          destination_name: string
          destination_place_id: string | null
          id: string
          incoming: string[]
          inside: string[]
          kinds: string[]
          movement: string
          notified: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          created_by_name?: string
          destination_name: string
          destination_place_id?: string | null
          id?: string
          incoming?: string[]
          inside?: string[]
          kinds?: string[]
          movement: string
          notified?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string
          created_by_name?: string
          destination_name?: string
          destination_place_id?: string | null
          id?: string
          incoming?: string[]
          inside?: string[]
          kinds?: string[]
          movement?: string
          notified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "grain_mismatch_events_destination_place_id_fkey"
            columns: ["destination_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      holding_movements: {
        Row: {
          created_at: string
          destination_location_id: string | null
          holding_id: string
          id: string
          movement_time: string
          movement_type: string
          note: string | null
          operator_id: string | null
          operator_name: string | null
          qty: number
          source_location_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          destination_location_id?: string | null
          holding_id: string
          id?: string
          movement_time?: string
          movement_type: string
          note?: string | null
          operator_id?: string | null
          operator_name?: string | null
          qty?: number
          source_location_id?: string | null
        }
        Update: {
          created_at?: string
          destination_location_id?: string | null
          holding_id?: string
          id?: string
          movement_time?: string
          movement_type?: string
          note?: string | null
          operator_id?: string | null
          operator_name?: string | null
          qty?: number
          source_location_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "holding_movements_holding_id_fkey"
            columns: ["holding_id"]
            isOneToOne: false
            referencedRelation: "holdings"
            referencedColumns: ["id"]
          },
        ]
      }
      holdings: {
        Row: {
          batch_number: string | null
          created_at: string
          created_by: string | null
          current_location_id: string | null
          id: string
          load_time: string
          parent_batch_id: string | null
          quantity_loaded: number
          quantity_unloaded_total: number
          remaining_quantity: number
          source_location_id: string | null
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          batch_number?: string | null
          created_at?: string
          created_by?: string | null
          current_location_id?: string | null
          id?: string
          load_time?: string
          parent_batch_id?: string | null
          quantity_loaded?: number
          quantity_unloaded_total?: number
          remaining_quantity?: number
          source_location_id?: string | null
          variety?: string | null
        }
        Update: {
          batch_number?: string | null
          created_at?: string
          created_by?: string | null
          current_location_id?: string | null
          id?: string
          load_time?: string
          parent_batch_id?: string | null
          quantity_loaded?: number
          quantity_unloaded_total?: number
          remaining_quantity?: number
          source_location_id?: string | null
          variety?: string | null
        }
        Relationships: []
      }
      input_batch_timeline: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string | null
          details: Json | null
          id: string
          paddy_issued_id: string
          summary: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string | null
          details?: Json | null
          id?: string
          paddy_issued_id: string
          summary?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string | null
          details?: Json | null
          id?: string
          paddy_issued_id?: string
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "input_batch_timeline_paddy_issued_id_fkey"
            columns: ["paddy_issued_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
        ]
      }
      intake_drafts: {
        Row: {
          data: NonNullable<Json>
          draft_key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          draft_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          data?: NonNullable<Json>
          draft_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      interest_calculations: {
        Row: {
          created_at: string
          created_by: string | null
          due_date: string
          id: string
          interest_amount: number
          interest_rate: number
          loan_id: string
          notes: string | null
          paid_at: string | null
          principal_amount: number
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          due_date: string
          id?: string
          interest_amount: number
          interest_rate: number
          loan_id: string
          notes?: string | null
          paid_at?: string | null
          principal_amount: number
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          due_date?: string
          id?: string
          interest_amount?: number
          interest_rate?: number
          loan_id?: string
          notes?: string | null
          paid_at?: string | null
          principal_amount?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "interest_calculations_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          product: Database["public"]["Enums"]["product_type"]
          quantity_qtl: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          product: Database["public"]["Enums"]["product_type"]
          quantity_qtl?: number
          updated_at?: string
        }
        Update: {
          product?: Database["public"]["Enums"]["product_type"]
          quantity_qtl?: number
          updated_at?: string
        }
        Relationships: []
      }
      loans: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          interest_rate: number
          loan_date: string
          notes: string | null
          party_id: string | null
          party_name: string
          party_type: Database["public"]["Enums"]["loan_party_type"]
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          interest_rate?: number
          loan_date?: string
          notes?: string | null
          party_id?: string | null
          party_name: string
          party_type: Database["public"]["Enums"]["loan_party_type"]
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          updated_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          interest_rate?: number
          loan_date?: string
          notes?: string | null
          party_id?: string | null
          party_name?: string
          party_type?: Database["public"]["Enums"]["loan_party_type"]
          payment_mode?: Database["public"]["Enums"]["payment_mode"]
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loans_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      mill_analysis_records: {
        Row: {
          broken: number | null
          created_at: string
          created_by: string | null
          discolour_grain: number | null
          id: string
          mill_transfer_id: string
          moisture: number | null
          rice: number | null
          stage: string
        }
        ComputedFields: never
        Insert: {
          broken?: number | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          id?: string
          mill_transfer_id: string
          moisture?: number | null
          rice?: number | null
          stage: string
        }
        Update: {
          broken?: number | null
          created_at?: string
          created_by?: string | null
          discolour_grain?: number | null
          id?: string
          mill_transfer_id?: string
          moisture?: number | null
          rice?: number | null
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "mill_analysis_records_mill_transfer_id_fkey"
            columns: ["mill_transfer_id"]
            isOneToOne: false
            referencedRelation: "mill_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      mill_batch_destinations: {
        Row: {
          arrival_event_id: string | null
          created_at: string
          id: string
          mill_transfer_id: string
          quantity: number
          storage_place_id: string
        }
        ComputedFields: never
        Insert: {
          arrival_event_id?: string | null
          created_at?: string
          id?: string
          mill_transfer_id: string
          quantity: number
          storage_place_id: string
        }
        Update: {
          arrival_event_id?: string | null
          created_at?: string
          id?: string
          mill_transfer_id?: string
          quantity?: number
          storage_place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mill_batch_destinations_arrival_event_id_fkey"
            columns: ["arrival_event_id"]
            isOneToOne: false
            referencedRelation: "dryer_transfer_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_destinations_arrival_event_id_fkey"
            columns: ["arrival_event_id"]
            isOneToOne: false
            referencedRelation: "drying_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_destinations_mill_transfer_id_fkey"
            columns: ["mill_transfer_id"]
            isOneToOne: false
            referencedRelation: "mill_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_destinations_storage_place_id_fkey"
            columns: ["storage_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      mill_batch_sources: {
        Row: {
          batch_name: string | null
          cooked_plant_batch_id: string | null
          created_at: string
          dried_plant_batch_id: string | null
          id: string
          lot_number: string | null
          mill_transfer_id: string
          paddy_batch_id: string | null
          paddy_issued_for_production_id: string | null
          plant_batch_id: string | null
          process: string | null
          process_done: string | null
          quantity: number
          source_event_id: string | null
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          batch_name?: string | null
          cooked_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          lot_number?: string | null
          mill_transfer_id: string
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          process?: string | null
          process_done?: string | null
          quantity: number
          source_event_id?: string | null
          variety?: string | null
        }
        Update: {
          batch_name?: string | null
          cooked_plant_batch_id?: string | null
          created_at?: string
          dried_plant_batch_id?: string | null
          id?: string
          lot_number?: string | null
          mill_transfer_id?: string
          paddy_batch_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          process?: string | null
          process_done?: string | null
          quantity?: number
          source_event_id?: string | null
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mill_batch_sources_cooked_plant_batch_id_fkey"
            columns: ["cooked_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "cooked_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_dried_plant_batch_id_fkey"
            columns: ["dried_plant_batch_id"]
            isOneToOne: false
            referencedRelation: "dried_plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_mill_transfer_id_fkey"
            columns: ["mill_transfer_id"]
            isOneToOne: false
            referencedRelation: "mill_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "mill_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "mill_batch_sources_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "dryer_transfer_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_batch_sources_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "drying_events"
            referencedColumns: ["id"]
          },
        ]
      }
      mill_processes: {
        Row: {
          aliases: string[]
          created_at: string
          first_dry_optional: boolean
          id: string
          is_active: boolean
          name: string
          needs_cooking: boolean
          process_key: string
          route: NonNullable<Json>
          route_times: NonNullable<Json>
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          created_at?: string
          first_dry_optional?: boolean
          id?: string
          is_active?: boolean
          name: string
          needs_cooking?: boolean
          process_key: string
          route?: NonNullable<Json>
          route_times?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          aliases?: string[]
          created_at?: string
          first_dry_optional?: boolean
          id?: string
          is_active?: boolean
          name?: string
          needs_cooking?: boolean
          process_key?: string
          route?: NonNullable<Json>
          route_times?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      mill_settings: {
        Row: {
          alert_process_done_mismatch: boolean
          alert_process_mismatch: boolean
          alert_route_departure: boolean
          alert_variety_mismatch: boolean
          first_dry_matters: boolean
          id: number
          issue_to_production_kinds: string[]
          opening_balances_set: boolean
          opening_bank: number
          opening_cash: number
          sell_unpolished_rice: boolean
          set_at: string | null
          time_check_boil: boolean
          time_check_dry: boolean
          time_check_steam: boolean
          time_tolerance_boil_min: number
          time_tolerance_dry_min: number
          time_tolerance_steam_min: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_process_done_mismatch?: boolean
          alert_process_mismatch?: boolean
          alert_route_departure?: boolean
          alert_variety_mismatch?: boolean
          first_dry_matters?: boolean
          id?: number
          issue_to_production_kinds?: string[]
          opening_balances_set?: boolean
          opening_bank?: number
          opening_cash?: number
          sell_unpolished_rice?: boolean
          set_at?: string | null
          time_check_boil?: boolean
          time_check_dry?: boolean
          time_check_steam?: boolean
          time_tolerance_boil_min?: number
          time_tolerance_dry_min?: number
          time_tolerance_steam_min?: number
          updated_at?: string
        }
        Update: {
          alert_process_done_mismatch?: boolean
          alert_process_mismatch?: boolean
          alert_route_departure?: boolean
          alert_variety_mismatch?: boolean
          first_dry_matters?: boolean
          id?: number
          issue_to_production_kinds?: string[]
          opening_balances_set?: boolean
          opening_bank?: number
          opening_cash?: number
          sell_unpolished_rice?: boolean
          set_at?: string | null
          time_check_boil?: boolean
          time_check_dry?: boolean
          time_check_steam?: boolean
          time_tolerance_boil_min?: number
          time_tolerance_dry_min?: number
          time_tolerance_steam_min?: number
          updated_at?: string
        }
        Relationships: []
      }
      mill_transfers: {
        Row: {
          batch_number: string
          completed_at: string | null
          created_at: string
          id: string
          issued_at: string
          mb_number: number | null
          paddy_batch_id: string
          paddy_issued_for_production_id: string
          process: string
          quantity: number
          source_event_id: string
          source_silo_id: string
          status: string
          variety: string
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          completed_at?: string | null
          created_at?: string
          id?: string
          issued_at?: string
          mb_number?: number | null
          paddy_batch_id: string
          paddy_issued_for_production_id: string
          process: string
          quantity: number
          source_event_id: string
          source_silo_id: string
          status?: string
          variety: string
        }
        Update: {
          batch_number?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          issued_at?: string
          mb_number?: number | null
          paddy_batch_id?: string
          paddy_issued_for_production_id?: string
          process?: string
          quantity?: number
          source_event_id?: string
          source_silo_id?: string
          status?: string
          variety?: string
        }
        Relationships: [
          {
            foreignKeyName: "mill_transfers_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "mill_transfers_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "mill_transfers_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_transfers_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_transfers_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "dryer_transfer_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_transfers_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "drying_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mill_transfers_source_silo_id_fkey"
            columns: ["source_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      paddy_batches: {
        Row: {
          bag_size: string | null
          batch_number: string
          created_at: string
          deduction_pct: number | null
          govt_agency_id: string | null
          id: string
          location: string | null
          moisture_pct: number | null
          net_quantity_qtl: number
          owner_name: string
          owner_party_id: string | null
          owner_type: Database["public"]["Enums"]["owner_type"]
          process: string | null
          production_request_by: string | null
          production_request_date: string | null
          production_request_quantity: number | null
          production_request_remaining: number
          remaining_qtl: number
          status: Database["public"]["Enums"]["batch_status"]
          storage_choice: Database["public"]["Enums"]["storage_choice"]
          storage_image_url: string | null
          total_issued_qty: number
          total_used_qty: number
          updated_at: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          bag_size?: string | null
          batch_number: string
          created_at?: string
          deduction_pct?: number | null
          govt_agency_id?: string | null
          id?: string
          location?: string | null
          moisture_pct?: number | null
          net_quantity_qtl: number
          owner_name: string
          owner_party_id?: string | null
          owner_type: Database["public"]["Enums"]["owner_type"]
          process?: string | null
          production_request_by?: string | null
          production_request_date?: string | null
          production_request_quantity?: number | null
          production_request_remaining?: number
          remaining_qtl: number
          status?: Database["public"]["Enums"]["batch_status"]
          storage_choice: Database["public"]["Enums"]["storage_choice"]
          storage_image_url?: string | null
          total_issued_qty?: number
          total_used_qty?: number
          updated_at?: string
          variety?: string | null
        }
        Update: {
          bag_size?: string | null
          batch_number?: string
          created_at?: string
          deduction_pct?: number | null
          govt_agency_id?: string | null
          id?: string
          location?: string | null
          moisture_pct?: number | null
          net_quantity_qtl?: number
          owner_name?: string
          owner_party_id?: string | null
          owner_type?: Database["public"]["Enums"]["owner_type"]
          process?: string | null
          production_request_by?: string | null
          production_request_date?: string | null
          production_request_quantity?: number | null
          production_request_remaining?: number
          remaining_qtl?: number
          status?: Database["public"]["Enums"]["batch_status"]
          storage_choice?: Database["public"]["Enums"]["storage_choice"]
          storage_image_url?: string | null
          total_issued_qty?: number
          total_used_qty?: number
          updated_at?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paddy_batches_govt_agency_id_fkey"
            columns: ["govt_agency_id"]
            isOneToOne: false
            referencedRelation: "govt_agencies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_batches_owner_party_id_fkey"
            columns: ["owner_party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      paddy_intakes: {
        Row: {
          bag_size: string | null
          batch_id: string
          batti_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          created_by: string | null
          deduction_qtl: number
          gross_weight_qtl: number
          id: string
          intake_date: string
          issue_number: number
          lot_number: string | null
          moisture_pct: number | null
          net_quantity_qtl: number
          number_of_bags: number | null
          paddy_silo_id: string | null
          photo_urls: string[] | null
          purchase_rate_qtl: number | null
          remarks: string | null
          tare_weight_qtl: number
          truck_number: string | null
          truck_owner_name: string | null
          truck_owner_number: string | null
          truck_owner_party_id: string | null
          truck_sheet_number: string | null
          unload_completed_at: string | null
          unload_destinations: Json | null
          unload_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          bag_size?: string | null
          batch_id: string
          batti_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          deduction_qtl?: number
          gross_weight_qtl: number
          id?: string
          intake_date?: string
          issue_number?: number
          lot_number?: string | null
          moisture_pct?: number | null
          net_quantity_qtl: number
          number_of_bags?: number | null
          paddy_silo_id?: string | null
          photo_urls?: string[] | null
          purchase_rate_qtl?: number | null
          remarks?: string | null
          tare_weight_qtl?: number
          truck_number?: string | null
          truck_owner_name?: string | null
          truck_owner_number?: string | null
          truck_owner_party_id?: string | null
          truck_sheet_number?: string | null
          unload_completed_at?: string | null
          unload_destinations?: Json | null
          unload_started_at?: string | null
        }
        Update: {
          bag_size?: string | null
          batch_id?: string
          batti_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          deduction_qtl?: number
          gross_weight_qtl?: number
          id?: string
          intake_date?: string
          issue_number?: number
          lot_number?: string | null
          moisture_pct?: number | null
          net_quantity_qtl?: number
          number_of_bags?: number | null
          paddy_silo_id?: string | null
          photo_urls?: string[] | null
          purchase_rate_qtl?: number | null
          remarks?: string | null
          tare_weight_qtl?: number
          truck_number?: string | null
          truck_owner_name?: string | null
          truck_owner_number?: string | null
          truck_owner_party_id?: string | null
          truck_sheet_number?: string | null
          unload_completed_at?: string | null
          unload_destinations?: Json | null
          unload_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paddy_intakes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_intakes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_intakes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_intakes_batti_id_fkey"
            columns: ["batti_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_intakes_paddy_silo_id_fkey"
            columns: ["paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_intakes_truck_owner_party_id_fkey"
            columns: ["truck_owner_party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      paddy_issued_for_production: {
        Row: {
          auto_issued: boolean | null
          batch_id: string
          created_at: string | null
          deleted_action: string | null
          deleted_at: string | null
          deleted_by: string | null
          deleted_by_email: string | null
          drying_event_id: string | null
          id: string
          is_deleted: boolean
          is_reversed: boolean | null
          issue_name: string | null
          issued_at: string | null
          issued_by: string | null
          issued_by_email: string | null
          issued_date: string
          issued_qty: number
          process: string | null
          status: string | null
          updated_at: string | null
          used_qty: number
        }
        ComputedFields: never
        Insert: {
          auto_issued?: boolean | null
          batch_id: string
          created_at?: string | null
          deleted_action?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_by_email?: string | null
          drying_event_id?: string | null
          id?: string
          is_deleted?: boolean
          is_reversed?: boolean | null
          issue_name?: string | null
          issued_at?: string | null
          issued_by?: string | null
          issued_by_email?: string | null
          issued_date: string
          issued_qty: number
          process?: string | null
          status?: string | null
          updated_at?: string | null
          used_qty?: number
        }
        Update: {
          auto_issued?: boolean | null
          batch_id?: string
          created_at?: string | null
          deleted_action?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deleted_by_email?: string | null
          drying_event_id?: string | null
          id?: string
          is_deleted?: boolean
          is_reversed?: boolean | null
          issue_name?: string | null
          issued_at?: string | null
          issued_by?: string | null
          issued_by_email?: string | null
          issued_date?: string
          issued_qty?: number
          process?: string | null
          status?: string | null
          updated_at?: string | null
          used_qty?: number
        }
        Relationships: [
          {
            foreignKeyName: "paddy_issued_for_production_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_issued_for_production_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_issued_for_production_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_issued_for_production_drying_event_id_fkey"
            columns: ["drying_event_id"]
            isOneToOne: false
            referencedRelation: "dryer_transfer_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paddy_issued_for_production_drying_event_id_fkey"
            columns: ["drying_event_id"]
            isOneToOne: false
            referencedRelation: "drying_events"
            referencedColumns: ["id"]
          },
        ]
      }
      paddy_issued_for_production_delete_actions: {
        Row: {
          action: string
          deleted_at: string
          deleted_by: string | null
          deleted_by_email: string | null
          id: string
          paddy_issued_for_production_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_email?: string | null
          id?: string
          paddy_issued_for_production_id: string
        }
        Update: {
          action?: string
          deleted_at?: string
          deleted_by?: string | null
          deleted_by_email?: string | null
          id?: string
          paddy_issued_for_production_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paddy_issued_for_production_d_paddy_issued_for_production__fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
        ]
      }
      paddy_production_issues: {
        Row: {
          batch_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          quantity_qtl: number
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          quantity_qtl: number
        }
        Update: {
          batch_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          quantity_qtl?: number
        }
        Relationships: [
          {
            foreignKeyName: "paddy_production_issues_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_production_issues_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "paddy_production_issues_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      parties: {
        Row: {
          created_at: string
          default_collection_category: Database["public"]["Enums"]["collection_category"]
          default_expense_category: Database["public"]["Enums"]["expense_category"]
          id: string
          name: string
          party_category: Database["public"]["Enums"]["party_category"]
          phone: string | null
          truck_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_collection_category?: Database["public"]["Enums"]["collection_category"]
          default_expense_category?: Database["public"]["Enums"]["expense_category"]
          id?: string
          name: string
          party_category?: Database["public"]["Enums"]["party_category"]
          phone?: string | null
          truck_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          default_collection_category?: Database["public"]["Enums"]["collection_category"]
          default_expense_category?: Database["public"]["Enums"]["expense_category"]
          id?: string
          name?: string
          party_category?: Database["public"]["Enums"]["party_category"]
          phone?: string | null
          truck_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pending_issue_activity_states: {
        Row: {
          created_at: string | null
          drying_session_id: string
          id: string
          previous_activity_status: string | null
          previous_drying_status: string | null
          storage_place_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          drying_session_id: string
          id?: string
          previous_activity_status?: string | null
          previous_drying_status?: string | null
          storage_place_id: string
        }
        Update: {
          created_at?: string | null
          drying_session_id?: string
          id?: string
          previous_activity_status?: string | null
          previous_drying_status?: string | null
          storage_place_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_storage_place"
            columns: ["storage_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      plant_batch_source_allocations: {
        Row: {
          created_at: string
          id: string
          plant_batch_id: string
          quantity: number
          source_batch_id: string | null
          source_batch_type: string
          source_issue_id: string | null
          source_silo_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          plant_batch_id: string
          quantity: number
          source_batch_id?: string | null
          source_batch_type: string
          source_issue_id?: string | null
          source_silo_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          plant_batch_id?: string
          quantity?: number
          source_batch_id?: string | null
          source_batch_type?: string
          source_issue_id?: string | null
          source_silo_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plant_batch_source_allocations_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plant_batch_source_allocations_source_issue_id_fkey"
            columns: ["source_issue_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plant_batch_source_allocations_source_silo_id_fkey"
            columns: ["source_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      plant_batches: {
        Row: {
          allocation_identity_key: string | null
          created_at: string
          drying_session_id: string
          id: string
          issued_quantity: number | null
          lifecycle_version: string | null
          originating_issue_id: string | null
          paddy_batch_id: string | null
          plant_batch_number: number
          process: string | null
          source_batch_id: string | null
          source_batch_type: string | null
          updated_at: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          allocation_identity_key?: string | null
          created_at?: string
          drying_session_id: string
          id?: string
          issued_quantity?: number | null
          lifecycle_version?: string | null
          originating_issue_id?: string | null
          paddy_batch_id?: string | null
          plant_batch_number: number
          process?: string | null
          source_batch_id?: string | null
          source_batch_type?: string | null
          updated_at?: string
          variety?: string | null
        }
        Update: {
          allocation_identity_key?: string | null
          created_at?: string
          drying_session_id?: string
          id?: string
          issued_quantity?: number | null
          lifecycle_version?: string | null
          originating_issue_id?: string | null
          paddy_batch_id?: string | null
          plant_batch_number?: number
          process?: string | null
          source_batch_id?: string | null
          source_batch_type?: string | null
          updated_at?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "plant_batches_paddy_batch_id_fkey"
            columns: ["paddy_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      polishing_batch_destinations: {
        Row: {
          created_at: string
          final_rice_silo_id: string
          id: string
          polishing_batch_id: string
          quantity_qtl: number | null
          remaining_qty_qtl: number | null
          sequence_no: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          final_rice_silo_id: string
          id?: string
          polishing_batch_id: string
          quantity_qtl?: number | null
          remaining_qty_qtl?: number | null
          sequence_no?: number
        }
        Update: {
          created_at?: string
          final_rice_silo_id?: string
          id?: string
          polishing_batch_id?: string
          quantity_qtl?: number | null
          remaining_qty_qtl?: number | null
          sequence_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "polishing_batch_destinations_final_rice_silo_id_fkey"
            columns: ["final_rice_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_batch_destinations_polishing_batch_id_fkey"
            columns: ["polishing_batch_id"]
            isOneToOne: false
            referencedRelation: "polishing_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      polishing_batch_polishers: {
        Row: {
          created_at: string
          id: string
          polisher_id: string
          polishing_batch_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          polisher_id: string
          polishing_batch_id: string
        }
        Update: {
          created_at?: string
          id?: string
          polisher_id?: string
          polishing_batch_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "polishing_batch_polishers_polisher_id_fkey"
            columns: ["polisher_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_batch_polishers_polishing_batch_id_fkey"
            columns: ["polishing_batch_id"]
            isOneToOne: false
            referencedRelation: "polishing_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      polishing_batches: {
        Row: {
          batch_number: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          input_qty_qtl: number
          output_qty_qtl: number | null
          rice_batch_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          input_qty_qtl: number
          output_qty_qtl?: number | null
          rice_batch_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          batch_number?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          input_qty_qtl?: number
          output_qty_qtl?: number | null
          rice_batch_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "polishing_batches_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_batches_rice_batch_id_fkey"
            columns: ["rice_batch_id"]
            isOneToOne: false
            referencedRelation: "rice_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      polishing_runs: {
        Row: {
          created_at: string | null
          id: string
          input_rice_qty: number
          notes: string | null
          output_polished_rice_qty: number | null
          polishing_batch_id: string | null
          polishing_recovery_pct: number | null
          process: string | null
          process_date: string
          production_run_id: string | null
          rice_batch_id: string | null
          rice_silo_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          input_rice_qty: number
          notes?: string | null
          output_polished_rice_qty?: number | null
          polishing_batch_id?: string | null
          polishing_recovery_pct?: number | null
          process?: string | null
          process_date: string
          production_run_id?: string | null
          rice_batch_id?: string | null
          rice_silo_id?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          input_rice_qty?: number
          notes?: string | null
          output_polished_rice_qty?: number | null
          polishing_batch_id?: string | null
          polishing_recovery_pct?: number | null
          process?: string | null
          process_date?: string
          production_run_id?: string | null
          rice_batch_id?: string | null
          rice_silo_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "polishing_runs_polishing_batch_id_fkey"
            columns: ["polishing_batch_id"]
            isOneToOne: false
            referencedRelation: "polishing_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_runs_production_run_id_fkey"
            columns: ["production_run_id"]
            isOneToOne: false
            referencedRelation: "production_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_runs_rice_batch_id_fkey"
            columns: ["rice_batch_id"]
            isOneToOne: false
            referencedRelation: "rice_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polishing_runs_rice_silo_id_fkey"
            columns: ["rice_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      process_cycle_history: {
        Row: {
          cooker_run_id: string | null
          created_at: string
          cycle_number: number
          dryer_run_id: string | null
          ended_at: string | null
          id: string
          lineage_key: string
          physical_place_id: string | null
          process_name: string
          process_type: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          cooker_run_id?: string | null
          created_at?: string
          cycle_number: number
          dryer_run_id?: string | null
          ended_at?: string | null
          id?: string
          lineage_key: string
          physical_place_id?: string | null
          process_name: string
          process_type: string
          started_at: string
        }
        Update: {
          cooker_run_id?: string | null
          created_at?: string
          cycle_number?: number
          dryer_run_id?: string | null
          ended_at?: string | null
          id?: string
          lineage_key?: string
          physical_place_id?: string | null
          process_name?: string
          process_type?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "process_cycle_history_cooker_run_id_fkey"
            columns: ["cooker_run_id"]
            isOneToOne: true
            referencedRelation: "cooker_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "process_cycle_history_dryer_run_id_fkey"
            columns: ["dryer_run_id"]
            isOneToOne: true
            referencedRelation: "dryer_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "process_cycle_history_physical_place_id_fkey"
            columns: ["physical_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      procurements: {
        Row: {
          batch_id: string
          created_at: string
          created_by: string | null
          due_date: string | null
          id: string
          notes: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          purchase_rate: number
          supplier_id: string
          total_amount: number
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          purchase_rate: number
          supplier_id: string
          total_amount: number
        }
        Update: {
          batch_id?: string
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          payment_mode?: Database["public"]["Enums"]["payment_mode"]
          purchase_rate?: number
          supplier_id?: string
          total_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "procurements_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "procurements_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "procurements_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procurements_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      production_runs: {
        Row: {
          arrived_at: string | null
          arrived_qtl: number | null
          batch_id: string
          batti_id: string | null
          bran_qtl: number
          broken_rice_qtl: number
          created_at: string
          created_by: string | null
          husk_qtl: number
          id: string
          loading_place_id: string | null
          loading_workflow_id: string | null
          notes: string | null
          paddy_issued_for_production_id: string | null
          paddy_silo_id: string | null
          paddy_used_qtl: number
          process: string | null
          recovery_pct: number | null
          rice_qtl: number
          rice_silo_id: string | null
          run_date: string
        }
        ComputedFields: never
        Insert: {
          arrived_at?: string | null
          arrived_qtl?: number | null
          batch_id: string
          batti_id?: string | null
          bran_qtl?: number
          broken_rice_qtl?: number
          created_at?: string
          created_by?: string | null
          husk_qtl?: number
          id?: string
          loading_place_id?: string | null
          loading_workflow_id?: string | null
          notes?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          paddy_used_qtl: number
          process?: string | null
          recovery_pct?: never
          rice_qtl?: number
          rice_silo_id?: string | null
          run_date?: string
        }
        Update: {
          arrived_at?: string | null
          arrived_qtl?: number | null
          batch_id?: string
          batti_id?: string | null
          bran_qtl?: number
          broken_rice_qtl?: number
          created_at?: string
          created_by?: string | null
          husk_qtl?: number
          id?: string
          loading_place_id?: string | null
          loading_workflow_id?: string | null
          notes?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          paddy_used_qtl?: number
          process?: string | null
          recovery_pct?: never
          rice_qtl?: number
          rice_silo_id?: string | null
          run_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_runs_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "production_runs_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "production_runs_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_runs_batti_id_fkey"
            columns: ["batti_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_runs_loading_place_id_fkey"
            columns: ["loading_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_runs_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_runs_paddy_silo_id_fkey"
            columns: ["paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_runs_rice_silo_id_fkey"
            columns: ["rice_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          role_name: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          role_name?: string | null
          username?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          role_name?: string | null
          username?: string | null
        }
        Relationships: []
      }
      push_alarm_deliveries: {
        Row: {
          delivered_at: string
          run_key: string
        }
        ComputedFields: never
        Insert: {
          delivered_at?: string
          run_key: string
        }
        Update: {
          delivered_at?: string
          run_key?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rice_batches: {
        Row: {
          batch_number: string
          created_at: string
          current_silo_id: string | null
          grade: string | null
          id: string
          lot_number: string | null
          mill_issued_id: string | null
          movement_history: NonNullable<Json>
          polish_count: number
          polish_history: NonNullable<Json>
          polish_status: string
          process: string | null
          quantity_qtl: number
          remaining_qtl: number
          rice_silo_id: string | null
          source_mill_batch_id: string | null
          source_production_run_id: string | null
          source_rice_batch_id: string | null
          status: Database["public"]["Enums"]["batch_status"]
          updated_at: string
          variety: string | null
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          created_at?: string
          current_silo_id?: string | null
          grade?: string | null
          id?: string
          lot_number?: string | null
          mill_issued_id?: string | null
          movement_history?: NonNullable<Json>
          polish_count?: number
          polish_history?: NonNullable<Json>
          polish_status?: string
          process?: string | null
          quantity_qtl: number
          remaining_qtl: number
          rice_silo_id?: string | null
          source_mill_batch_id?: string | null
          source_production_run_id?: string | null
          source_rice_batch_id?: string | null
          status?: Database["public"]["Enums"]["batch_status"]
          updated_at?: string
          variety?: string | null
        }
        Update: {
          batch_number?: string
          created_at?: string
          current_silo_id?: string | null
          grade?: string | null
          id?: string
          lot_number?: string | null
          mill_issued_id?: string | null
          movement_history?: NonNullable<Json>
          polish_count?: number
          polish_history?: NonNullable<Json>
          polish_status?: string
          process?: string | null
          quantity_qtl?: number
          remaining_qtl?: number
          rice_silo_id?: string | null
          source_mill_batch_id?: string | null
          source_production_run_id?: string | null
          source_rice_batch_id?: string | null
          status?: Database["public"]["Enums"]["batch_status"]
          updated_at?: string
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rice_batches_current_silo_id_fkey"
            columns: ["current_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_batches_mill_issued_id_fkey"
            columns: ["mill_issued_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_batches_rice_silo_id_fkey"
            columns: ["rice_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_batches_source_mill_batch_id_fkey"
            columns: ["source_mill_batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_batches_source_production_run_id_fkey"
            columns: ["source_production_run_id"]
            isOneToOne: false
            referencedRelation: "production_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_batches_source_rice_batch_id_fkey"
            columns: ["source_rice_batch_id"]
            isOneToOne: false
            referencedRelation: "rice_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      rice_sales: {
        Row: {
          created_at: string | null
          id: string
          notes: string | null
          party_id: string | null
          production_run_id: string
          quantity: number
          sale_date: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          notes?: string | null
          party_id?: string | null
          production_run_id: string
          quantity: number
          sale_date: string
          user_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          notes?: string | null
          party_id?: string | null
          production_run_id?: string
          quantity?: number
          sale_date?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rice_sales_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rice_sales_production_run_id_fkey"
            columns: ["production_run_id"]
            isOneToOne: false
            referencedRelation: "production_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      route_departure_events: {
        Row: {
          batch_ids: string[]
          created_at: string
          created_by: string
          created_by_name: string
          id: string
          muted: boolean
          next_step: string
          notices: string[]
          notified: boolean
        }
        ComputedFields: never
        Insert: {
          batch_ids?: string[]
          created_at?: string
          created_by: string
          created_by_name?: string
          id?: string
          muted?: boolean
          next_step: string
          notices?: string[]
          notified?: boolean
        }
        Update: {
          batch_ids?: string[]
          created_at?: string
          created_by?: string
          created_by_name?: string
          id?: string
          muted?: boolean
          next_step?: string
          notices?: string[]
          notified?: boolean
        }
        Relationships: []
      }
      sales: {
        Row: {
          agency_id: string | null
          batch_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          dispatch_type: Database["public"]["Enums"]["dispatch_type"]
          id: string
          notes: string | null
          party_id: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity_qtl: number
          rate: number
          sale_date: string
          source_place_id: string | null
          source_place_name: string | null
          total_amount: number
          truck_number: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          agency_id?: string | null
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          dispatch_type: Database["public"]["Enums"]["dispatch_type"]
          id?: string
          notes?: string | null
          party_id?: string | null
          product: Database["public"]["Enums"]["product_type"]
          quantity_qtl: number
          rate?: number
          sale_date?: string
          source_place_id?: string | null
          source_place_name?: string | null
          total_amount?: number
          truck_number?: string | null
          updated_at?: string | null
        }
        Update: {
          agency_id?: string | null
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          dispatch_type?: Database["public"]["Enums"]["dispatch_type"]
          id?: string
          notes?: string | null
          party_id?: string | null
          product?: Database["public"]["Enums"]["product_type"]
          quantity_qtl?: number
          rate?: number
          sale_date?: string
          source_place_id?: string | null
          source_place_name?: string | null
          total_amount?: number
          truck_number?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_agency_id_fkey"
            columns: ["agency_id"]
            isOneToOne: false
            referencedRelation: "govt_agencies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "sales_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "sales_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_source_place_id_fkey"
            columns: ["source_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_activity_events: {
        Row: {
          created_at: string
          created_by: string | null
          destination_place_id: string | null
          event_at: string
          event_type: string
          id: string
          metadata: NonNullable<Json>
          output_batch_id: string | null
          physical_place_id: string
          plant_batch_id: string | null
          processing_load_id: string | null
          quantity: number | null
          source_place_id: string | null
          unit: string | null
          workflow_id: string | null
          workflow_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          destination_place_id?: string | null
          event_at: string
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          output_batch_id?: string | null
          physical_place_id: string
          plant_batch_id?: string | null
          processing_load_id?: string | null
          quantity?: number | null
          source_place_id?: string | null
          unit?: string | null
          workflow_id?: string | null
          workflow_type: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          destination_place_id?: string | null
          event_at?: string
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          output_batch_id?: string | null
          physical_place_id?: string
          plant_batch_id?: string | null
          processing_load_id?: string | null
          quantity?: number | null
          source_place_id?: string | null
          unit?: string | null
          workflow_id?: string | null
          workflow_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "storage_activity_events_destination_place_id_fkey"
            columns: ["destination_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storage_activity_events_physical_place_id_fkey"
            columns: ["physical_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storage_activity_events_plant_batch_id_fkey"
            columns: ["plant_batch_id"]
            isOneToOne: false
            referencedRelation: "plant_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storage_activity_events_source_place_id_fkey"
            columns: ["source_place_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_location_locks: {
        Row: {
          created_at: string
          state: string
          storage_place_id: string
          workflow_id: string
          workflow_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          state: string
          storage_place_id: string
          workflow_id: string
          workflow_type: string
        }
        Update: {
          created_at?: string
          state?: string
          storage_place_id?: string
          workflow_id?: string
          workflow_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "storage_location_locks_storage_place_id_fkey"
            columns: ["storage_place_id"]
            isOneToOne: true
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_places: {
        Row: {
          activity_status: string | null
          capacity: number | null
          created_at: string | null
          dryer_operating_status: string | null
          drying_completed_at: string | null
          drying_completed_by: string | null
          drying_qty: number | null
          drying_session_id: string | null
          drying_started_at: string | null
          drying_started_by: string | null
          drying_status: string | null
          id: string
          loaded_at: string | null
          loading_batti_id: string | null
          loading_completed_by: string | null
          loading_ended_at: string | null
          loading_issue_id: string | null
          loading_process: string | null
          loading_qty_qtl: number | null
          loading_started_at: string | null
          loading_started_by: string | null
          loading_variety: string | null
          name: string
          quantity: number | null
          remarks: string | null
          type: string
          unloading_ended_at: string | null
          unloading_qty: number | null
          unloading_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          activity_status?: string | null
          capacity?: number | null
          created_at?: string | null
          dryer_operating_status?: string | null
          drying_completed_at?: string | null
          drying_completed_by?: string | null
          drying_qty?: number | null
          drying_session_id?: string | null
          drying_started_at?: string | null
          drying_started_by?: string | null
          drying_status?: string | null
          id?: string
          loaded_at?: string | null
          loading_batti_id?: string | null
          loading_completed_by?: string | null
          loading_ended_at?: string | null
          loading_issue_id?: string | null
          loading_process?: string | null
          loading_qty_qtl?: number | null
          loading_started_at?: string | null
          loading_started_by?: string | null
          loading_variety?: string | null
          name: string
          quantity?: number | null
          remarks?: string | null
          type: string
          unloading_ended_at?: string | null
          unloading_qty?: number | null
          unloading_started_at?: string | null
        }
        Update: {
          activity_status?: string | null
          capacity?: number | null
          created_at?: string | null
          dryer_operating_status?: string | null
          drying_completed_at?: string | null
          drying_completed_by?: string | null
          drying_qty?: number | null
          drying_session_id?: string | null
          drying_started_at?: string | null
          drying_started_by?: string | null
          drying_status?: string | null
          id?: string
          loaded_at?: string | null
          loading_batti_id?: string | null
          loading_completed_by?: string | null
          loading_ended_at?: string | null
          loading_issue_id?: string | null
          loading_process?: string | null
          loading_qty_qtl?: number | null
          loading_started_at?: string | null
          loading_started_by?: string | null
          loading_variety?: string | null
          name?: string
          quantity?: number | null
          remarks?: string | null
          type?: string
          unloading_ended_at?: string | null
          unloading_qty?: number | null
          unloading_started_at?: string | null
        }
        Relationships: []
      }
      supplier_payments: {
        Row: {
          amount: number
          batch_id: string | null
          created_at: string
          created_by: string | null
          id: string
          payment_date: string
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          reference: string | null
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          payment_date?: string
          payment_mode: Database["public"]["Enums"]["payment_mode"]
          reference?: string | null
          supplier_id: string
        }
        Update: {
          amount?: number
          batch_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          payment_date?: string
          payment_mode?: Database["public"]["Enums"]["payment_mode"]
          reference?: string | null
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_payments_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_payables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "supplier_payments_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batch_receivables"
            referencedColumns: ["batch_id"]
          },
          {
            foreignKeyName: "supplier_payments_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "paddy_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          created_at: string
          gstin: string | null
          id: string
          name: string
          outstanding: number
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          gstin?: string | null
          id?: string
          name: string
          outstanding?: number
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          gstin?: string | null
          id?: string
          name?: string
          outstanding?: number
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      transaction_audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_roles: string[] | null
          created_at: string
          entity: string
          id: string
          new_values: Json | null
          old_values: Json | null
          record_id: string
          record_type: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string[] | null
          created_at?: string
          entity: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          record_id: string
          record_type: string
          summary: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string[] | null
          created_at?: string
          entity?: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          record_id?: string
          record_type?: string
          summary?: string
        }
        Relationships: []
      }
      transfer_adjustments: {
        Row: {
          applied_at: string | null
          base_quantity: number | null
          cooked_plant_batch_id: string | null
          cooker_operation_id: string | null
          created_at: string
          created_by: string | null
          destination_place_id: string
          direction: string
          dried_plant_batch_id: string | null
          id: string
          mill_transfer_id: string | null
          paddy_issued_for_production_id: string | null
          plant_batch_id: string | null
          quantity: number
          reason: string
          received_quantity: number | null
          source_place_id: string | null
          status: string
          workflow_id: string
          workflow_type: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          base_quantity?: number | null
          cooked_plant_batch_id?: string | null
          cooker_operation_id?: string | null
          created_at?: string
          created_by?: string | null
          destination_place_id: string
          direction: string
          dried_plant_batch_id?: string | null
          id?: string
          mill_transfer_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          quantity: number
          reason: string
          received_quantity?: number | null
          source_place_id?: string | null
          status?: string
          workflow_id: string
          workflow_type: string
        }
        Update: {
          applied_at?: string | null
          base_quantity?: number | null
          cooked_plant_batch_id?: string | null
          cooker_operation_id?: string | null
          created_at?: string
          created_by?: string | null
          destination_place_id?: string
          direction?: string
          dried_plant_batch_id?: string | null
          id?: string
          mill_transfer_id?: string | null
          paddy_issued_for_production_id?: string | null
          plant_batch_id?: string | null
          quantity?: number
          reason?: string
          received_quantity?: number | null
          source_place_id?: string | null
          status?: string
          workflow_id?: string
          workflow_type?: string
        }
        Relationships: []
      }
      transfer_destination_rules: {
        Row: {
          destination_types: string[]
          excluded_ids: string[]
          source_type: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          destination_types?: string[]
          excluded_ids?: string[]
          source_type: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          destination_types?: string[]
          excluded_ids?: string[]
          source_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      uploaded_rows_archive: {
        Row: {
          archive_id: number
          archived_at: string
          row_data: NonNullable<Json>
          source_table: string
        }
        ComputedFields: never
        Insert: {
          archive_id?: never
          archived_at?: string
          row_data: NonNullable<Json>
          source_table: string
        }
        Update: {
          archive_id?: never
          archived_at?: string
          row_data?: NonNullable<Json>
          source_table?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_tab_permissions: {
        Row: {
          created_at: string
          tab_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tab_path: string
          user_id: string
        }
        Update: {
          created_at?: string
          tab_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_tab_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      batch_payables: {
        Row: {
          batch_date: string | null
          batch_id: string | null
          batch_number: string | null
          due_date: string | null
          net_quantity_qtl: number | null
          outstanding: number | null
          owner_name: string | null
          owner_type: Database["public"]["Enums"]["owner_type"] | null
          paid_amount: number | null
          payment_mode: Database["public"]["Enums"]["payment_mode"] | null
          procurement_date: string | null
          procurement_pending: boolean | null
          purchase_rate: number | null
          supplier_id: string | null
          supplier_name: string | null
          total_amount: number | null
          variety: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "procurements_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      batch_receivables: {
        Row: {
          batch_id: string | null
          batch_number: string | null
          collected_amount: number | null
          customer_id: string | null
          customer_name: string | null
          last_sale_date: string | null
          outstanding: number | null
          owner_name: string | null
          sale_pending: boolean | null
          sold_amount: number | null
          variety: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movements: {
        Row: {
          amount: number | null
          direction: string | null
          dt: string | null
          payment_mode: Database["public"]["Enums"]["payment_mode"] | null
          source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dryer_transfer_events: {
        Row: {
          created_at: string | null
          dryer_id: string | null
          dryer_selection_order: number | null
          drying_session_id: string | null
          id: string | null
          issued_group_key: string | null
          paddy_issued_for_production_id: string | null
          paddy_silo_id: string | null
          qty: number | null
          silo_selection_order: number | null
          status: string | null
          unload_silo_id: string | null
          unloaded_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dryer_id?: string | null
          dryer_selection_order?: number | null
          drying_session_id?: string | null
          id?: string | null
          issued_group_key?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          qty?: number | null
          silo_selection_order?: number | null
          status?: string | null
          unload_silo_id?: string | null
          unloaded_at?: string | null
        }
        Update: {
          created_at?: string | null
          dryer_id?: string | null
          dryer_selection_order?: number | null
          drying_session_id?: string | null
          id?: string | null
          issued_group_key?: string | null
          paddy_issued_for_production_id?: string | null
          paddy_silo_id?: string | null
          qty?: number | null
          silo_selection_order?: number | null
          status?: string | null
          unload_silo_id?: string | null
          unloaded_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drying_events_dryer_id_fkey"
            columns: ["dryer_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_paddy_issued_for_production_id_fkey"
            columns: ["paddy_issued_for_production_id"]
            isOneToOne: false
            referencedRelation: "paddy_issued_for_production"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_paddy_silo_id_fkey"
            columns: ["paddy_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drying_events_unload_silo_id_fkey"
            columns: ["unload_silo_id"]
            isOneToOne: false
            referencedRelation: "storage_places"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      acquire_storage_location_lock: {
        Args: {
          p_state: string
          p_storage_place_id: string
          p_workflow_id: string
          p_workflow_type: string
        }
        Returns: undefined
      }
      assert_place_can_receive_load: {
        Args: { p_place_id: string; p_quantity: number }
        Returns: undefined
      }
      assert_storage_locations_available: {
        Args: { p_storage_place_ids: string[] }
        Returns: boolean
      }
      batch_history: { Args: { p_batch_id: string }; Returns: Json }
      batch_history_stage_node: {
        Args: { p_batch_id: string; p_depth: number }
        Returns: Record<string, unknown>
      }
      batch_history_stages: {
        Args: { p_batch_id: string; p_depth?: number }
        Returns: Json[]
      }
      batch_lineage_ids: {
        Args: { p_batch_id: string; p_depth?: number }
        Returns: string[]
      }
      batch_lineage_node: {
        Args: { p_batch_id: string }
        Returns: Record<string, unknown>
      }
      batch_process_node: {
        Args: { p_batch_id: string }
        Returns: Record<string, unknown>
      }
      batch_process_seconds: {
        Args: { p_batch_id: string; p_depth?: number }
        Returns: {
          boil_seconds: number
          dry_seconds: number
          steam_seconds: number
        }[]
      }
      batch_process_summary: {
        Args: { p_batch_ids: string[] }
        Returns: {
          batch_id: string
          boil_seconds: number
          dry_seconds: number
          steam_seconds: number
        }[]
      }
      calculate_combined_cooker_analysis: {
        Args: { p_cooker_operation_id: string; p_stage?: string }
        Returns: {
          broken: number
          discolour_grain: number
          moisture: number
          rice: number
          source_count: number
          stage: string
          total_quantity: number
        }[]
      }
      calculate_combined_dryer_analysis: {
        Args: { p_dried_plant_batch_id: string; p_stage?: string }
        Returns: {
          broken: number
          discolour_grain: number
          moisture: number
          rice: number
          source_count: number
          stage: string
          total_quantity: number
        }[]
      }
      cancel_cooker_unload: {
        Args: { p_cooker_operation_id: string }
        Returns: boolean
      }
      cancel_issue_holding: {
        Args: { p_holding_entry_id: string }
        Returns: boolean
      }
      cancel_paddy_unload: {
        Args: { p_intake_id: string; p_reason?: string }
        Returns: undefined
      }
      cancel_silo_loading: {
        Args: { p_expected_issue_id?: string; p_place_id: string }
        Returns: number
      }
      cancel_unload_batch: {
        Args: { p_active_batch_id: string }
        Returns: boolean
      }
      complete_clean_cooker_transfer: {
        Args: { p_holding_entry_id: string }
        Returns: boolean
      }
      complete_clean_cooker_transfer_base: {
        Args: { p_holding_entry_id: string }
        Returns: boolean
      }
      complete_clean_dryer_transfer: {
        Args: { p_holding_entry_id: string }
        Returns: boolean
      }
      complete_cooker_issue: {
        Args: { p_cooker_operation_id: string }
        Returns: boolean
      }
      complete_cooking: {
        Args: { p_cooker_operation_id: string }
        Returns: boolean
      }
      complete_drying_batch: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      complete_mill_batch: {
        Args: { p_destinations: Json; p_mill_transfer_id: string }
        Returns: boolean
      }
      complete_mill_batch_with_godown_plans: {
        Args: {
          p_destinations: Json
          p_godown_plans?: Json
          p_mill_transfer_id: string
        }
        Returns: boolean
      }
      complete_mill_transfer: {
        Args: { p_mill_transfer_id: string }
        Returns: boolean
      }
      complete_paddy_intake: {
        Args: {
          p_bag_size?: string
          p_batti_id?: string
          p_deduction: number
          p_godown_plans?: Json
          p_intake_id: string
          p_lot_number?: string
          p_number_of_bags?: number
          p_paddy_silo_id?: string
          p_process?: string
          p_purchase_rate?: number
          p_remarks?: string
          p_set_purchase_rate?: boolean
          p_start_location_id?: string
          p_storage_image_url?: string
          p_tare: number
        }
        Returns: Json
      }
      complete_silo_loading: {
        Args: { expected_issue_id?: string; silo_id: string }
        Returns: undefined
      }
      complete_unload_batch: {
        Args: { p_active_batch_id: string }
        Returns: boolean
      }
      complete_unload_cooker: {
        Args: { p_cooker_operation_id: string }
        Returns: boolean
      }
      consolidate_cooker_operations: {
        Args: { p_cooker_id: string }
        Returns: string
      }
      consume_from_holdings: {
        Args: {
          dest_id?: string
          loc_id: string
          op_id?: string
          op_name?: string
          req_qty: number
        }
        Returns: {
          holding_id: string
          moved_qty: number
          movement_id: string
          movement_time: string
          operator_id: string
          operator_name: string
        }[]
      }
      create_clean_issue_holding: {
        Args: {
          p_allocations: Json
          p_dryer_source_allocations?: Json
          p_equipment_id: string
          p_equipment_type: string
          p_process_done?: string
        }
        Returns: string
      }
      create_dried_plant_batch: {
        Args: {
          p_dryer_id: string
          p_dryer_run_id: string
          p_plant_batch_ids: string[]
        }
        Returns: string
      }
      default_process_key: { Args: Record<PropertyKey, never>; Returns: string }
      dryer_holding_metadata: {
        Args: { p_dryer_id: string; p_include_holding_id?: string }
        Returns: {
          process: string
          variety: string
        }[]
      }
      email_for_username: { Args: { _username: string }; Returns: string }
      ensure_allocation_plant_batch: {
        Args: {
          p_allocation_key: string
          p_drying_session_id: string
          p_paddy_batch_id: string
        }
        Returns: string
      }
      ensure_global_plant_batch: {
        Args: { p_drying_session_id?: string; p_paddy_batch_id?: string }
        Returns: string
      }
      ensure_plant_batch_for_allocation: {
        Args: {
          p_allocation_identity_key: string
          p_drying_session_id?: string
          p_paddy_batch_id?: string
        }
        Returns: string
      }
      ensure_plant_batch_for_input: {
        Args: { p_drying_session_id?: string; p_paddy_batch_id: string }
        Returns: string
      }
      ensure_plant_batch_for_session: {
        Args: { p_drying_session_id: string }
        Returns: string
      }
      export_master_reset_backup: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      format_process_done: {
        Args: { p_batch_id: string; p_done?: string }
        Returns: string
      }
      generate_polish_batch_number: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_batch_remaining: { Args: { batch_id: string }; Returns: number }
      get_dried_batch_processes_and_varieties: {
        Args: { p_dried_batch_id: string }
        Returns: {
          processes: string[]
          varieties: string[]
        }[]
      }
      get_dried_batch_sources: {
        Args: { p_dried_batch_id: string }
        Returns: {
          plant_batch_id: string
          plant_batch_number: number
          process: string
          source_quantity: number
          variety: string
        }[]
      }
      get_latest_storage_activity: {
        Args: { place_ids: string[] }
        Returns: {
          created_at: string
          destination_place_id: string
          event_at: string
          event_type: string
          metadata: Json
          physical_place_id: string
          quantity: number
          source_place_id: string
          unit: string
          workflow_id: string
          workflow_type: string
        }[]
      }
      get_next_input_batch_name: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_owner: { Args: { _user_id: string }; Returns: boolean }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      issue_batch_to_production_manager: {
        Args: { p_batch_id: string; p_notes?: string; p_quantity: number }
        Returns: string
      }
      issue_lot_to_production_manager: {
        Args: { p_batch_ids: string[]; p_process?: string; p_quantity: number }
        Returns: string
      }
      issue_mill_batch: {
        Args: { p_lots: Json; p_source_silo_id: string }
        Returns: string
      }
      issue_to_cooker: {
        Args: { p_allocations: Json; p_cooker_id: string; p_process: string }
        Returns: string
      }
      issue_to_cooker_create_operation: {
        Args: { p_allocations: Json; p_cooker_id: string; p_process: string }
        Returns: string
      }
      issue_to_cooker_load: {
        Args: { p_allocations: Json; p_cooker_id: string; p_process: string }
        Returns: string
      }
      issue_to_machines: {
        Args: {
          p_equipment_type: string
          p_issues: Json
          p_process_done?: string
        }
        Returns: string[]
      }
      issue_to_mill: {
        Args: { p_source_event_id: string; p_source_silo_id: string }
        Returns: string
      }
      issue_truck_to_unload: {
        Args: {
          p_deduction_pct?: number
          p_govt_agency_id?: string
          p_gross_weight: number
          p_intake_date?: string
          p_issue_number?: number
          p_moisture_pct?: number
          p_owner_name: string
          p_owner_party_id?: string
          p_owner_type: Database["public"]["Enums"]["owner_type"]
          p_purchase_rate?: number
          p_remarks?: string
          p_storage_choice: Database["public"]["Enums"]["storage_choice"]
          p_truck_number?: string
          p_truck_owner_party_id?: string
          p_truck_sheet_number?: string
          p_variety?: string
        }
        Returns: Json
      }
      join_distinct_labels: { Args: { p_values: string[] }; Returns: string }
      land_intake_in_place: {
        Args: {
          p_batch_id: string
          p_issue_id: string
          p_lot: string
          p_place_id: string
          p_process: string
          p_qty: number
          p_reserved?: number
          p_variety: string
        }
        Returns: undefined
      }
      master_reset: { Args: Record<PropertyKey, never>; Returns: undefined }
      master_reset_legacy: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      mill_process_token: { Args: { p_value: string }; Returns: string }
      mill_process_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          process_key: string
          record_count: number
        }[]
      }
      move_stock_between_storage: {
        Args: {
          p_adjustments?: Json
          p_destination_id: string
          p_lots: Json
          p_remarks?: string
          p_source_id: string
        }
        Returns: number
      }
      move_stock_with_godown_plans: {
        Args: {
          p_adjustments?: Json
          p_destination_id: string
          p_godown_plans?: Json
          p_lots: Json
          p_remarks?: string
          p_source_id: string
        }
        Returns: number
      }
      next_batch_number: { Args: Record<PropertyKey, never>; Returns: string }
      next_dryer_run_number: {
        Args: { p_dried_plant_batch_id: string; p_dryer_id: string }
        Returns: number
      }
      next_godown_batch_number: {
        Args: { p_product: Database["public"]["Enums"]["product_type"] }
        Returns: string
      }
      next_issue_to_unload_number: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      owner_exists: { Args: Record<PropertyKey, never>; Returns: boolean }
      peek_issue_to_unload_number: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      peek_next_input_batch_name: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      plan_godown_arrival: {
        Args: {
          p_godown_id: string
          p_lot_number: string
          p_paddy_batch_id?: string
          p_product: Database["public"]["Enums"]["product_type"]
          p_quantity?: number
          p_source?: string
          p_variety: string
        }
        Returns: undefined
      }
      receive_into_machine: {
        Args: {
          p_event_at?: string
          p_machine_id: string
          p_quantity: number
          p_source_batch_id: string
          p_source_batch_type: string
          p_source_place_id: string
        }
        Returns: string
      }
      reconcile_dryer_storage_quantity: {
        Args: { p_dryer_id: string }
        Returns: undefined
      }
      record_batch_analysis: {
        Args: {
          p_broken: number
          p_discolour_grain: number
          p_drying_session_id: string
          p_moisture?: number
          p_rice: number
          p_stage: string
        }
        Returns: string
      }
      record_combined_cooker_analysis: {
        Args: {
          p_broken: number
          p_cooked_plant_batch_id: string
          p_cooker_plant_batch_id: string
          p_discolour_grain: number
          p_moisture: number
          p_rice: number
          p_stage: string
        }
        Returns: string
      }
      record_cooker_analysis: {
        Args: {
          p_broken: number
          p_cooked_plant_batch_id: string
          p_discolour_grain: number
          p_moisture: number
          p_rice: number
          p_stage: string
        }
        Returns: string
      }
      record_cooker_plant_analysis: {
        Args: {
          p_broken: number
          p_cooker_plant_batch_id: string
          p_discolour_grain: number
          p_moisture: number
          p_rice: number
          p_stage: string
        }
        Returns: string
      }
      record_final_rice_sale: {
        Args: {
          _agency_id: string
          _customer_id: string
          _destination_ids: string[]
          _destination_qtys: number[]
          _dispatch_type: Database["public"]["Enums"]["dispatch_type"]
          _final_rice_silo_id: string
          _notes: string
          _party_id: string
          _product: Database["public"]["Enums"]["product_type"]
          _quantity_qtl: number
          _rate: number
          _sale_date: string
          _total_amount: number
          _truck_number: string
        }
        Returns: {
          sale_id: string
        }[]
      }
      record_input_batch_event: {
        Args: {
          action: string
          details?: Json
          paddy_issued_id: string
          summary: string
        }
        Returns: undefined
      }
      record_mill_analysis: {
        Args: {
          p_broken: number
          p_discolour_grain: number
          p_mill_transfer_id: string
          p_moisture: number
          p_rice: number
          p_stage: string
        }
        Returns: string
      }
      record_rice_sale: {
        Args: {
          _agency_id: string
          _customer_id: string
          _dispatch_type: Database["public"]["Enums"]["dispatch_type"]
          _lots: Json
          _notes: string
          _party_id: string
          _quantity_qtl: number
          _rate: number
          _sale_date: string
          _source_place_id: string
          _total_amount: number
          _truck_number: string
        }
        Returns: string
      }
      release_place_loading: {
        Args: { p_place_id: string; p_qty: number }
        Returns: undefined
      }
      release_storage_location_lock: {
        Args: {
          p_storage_place_id: string
          p_workflow_id: string
          p_workflow_type: string
        }
        Returns: undefined
      }
      replace_user_tab_permissions: {
        Args: { p_tab_paths: string[]; p_user_id: string }
        Returns: undefined
      }
      resolve_dryer_plant_batch: {
        Args: { p_dryer_id: string }
        Returns: string
      }
      resolve_plant_batch_for_source: {
        Args: { p_source_id: string; p_source_type: string }
        Returns: string
      }
      resolve_process_lineage_key: {
        Args: { p_batch_id: string }
        Returns: string
      }
      resolve_source_batch_metadata: {
        Args: { p_batch_id: string; p_issue_id?: string }
        Returns: {
          process: string
          variety: string
        }[]
      }
      route_muted_batches: {
        Args: { p_batch_ids: string[] }
        Returns: string[]
      }
      save_transfer_adjustments: {
        Args: { p_rows: Json; p_workflow: string; p_workflow_id: string }
        Returns: number
      }
      start_cooker_unload: {
        Args: {
          p_allocations: Json
          p_cooker_operation_id: string
          p_godown_plans?: Json
        }
        Returns: boolean
      }
      start_cooking: {
        Args: {
          p_cooker_operation_id: string
          p_process_done?: string
          p_target_duration_seconds?: number
        }
        Returns: string
      }
      start_cooking_load: {
        Args: {
          p_cooker_id: string
          p_process_done?: string
          p_target_duration_seconds?: number
        }
        Returns: string
      }
      start_direct_to_plant_unload: {
        Args: {
          p_batti_id?: string
          p_intake_id: string
          p_lot_number?: string
          p_place_ids: string[]
          p_process?: string
        }
        Returns: Json
      }
      start_dryer_load: {
        Args: { p_dryer_id: string; p_target_duration_seconds?: number }
        Returns: string
      }
      start_dryer_run:
        | {
            Args: { p_dryer_id: string }
            Returns: {
              dried_plant_batch_id: string
              dryer_id: string
              ended_at: string
              plant_batch_id: string
              run_number: number
              started_at: string
            }[]
          }
        | {
            Args: { p_dryer_id: string; p_target_duration_seconds?: number }
            Returns: string
          }
      start_dryer_unloads: {
        Args: { p_batches: Json; p_godown_plans?: Json }
        Returns: string[]
      }
      start_drying_batch: {
        Args: {
          p_dryer_ids: string[]
          p_dryer_orders: number[]
          p_dryer_quantities: number[]
          p_paddy_issued_for_production_id?: string
          p_session_id: string
          p_silo_ids: string[]
          p_silo_orders: number[]
          p_silo_quantities: number[]
          p_source_allocations?: Json
        }
        Returns: string
      }
      start_drying_run: { Args: { p_session_id: string }; Returns: string }
      start_issue_to_production: {
        Args: {
          p_batti_id: string
          p_godown_plans?: Json
          p_process: string
          p_run_date: string
          p_shares: Json
          p_variety: string
        }
        Returns: undefined
      }
      start_legacy_dryer_run: {
        Args: { p_dryer_id: string }
        Returns: {
          dried_plant_batch_id: string
          dryer_id: string
          ended_at: string
          plant_batch_id: string
          run_number: number
          started_at: string
        }[]
      }
      start_stored_unload: {
        Args: { p_intake_id: string; p_lot_number?: string; p_place_id: string }
        Returns: undefined
      }
      start_unload_batch: {
        Args: {
          p_allocations: Json
          p_dried_batch_id: string
          p_unload_quantity: number
        }
        Returns: string
      }
      start_unload_cooker: {
        Args: { p_allocations: Json; p_cooker_operation_id: string }
        Returns: boolean
      }
      stop_cooking: {
        Args: { p_cooker_operation_id: string }
        Returns: boolean
      }
      stop_dryer_run: {
        Args: { p_dryer_id: string }
        Returns: {
          dried_plant_batch_id: string
          dryer_id: string
          ended_at: string
          plant_batch_id: string
          run_number: number
          started_at: string
        }[]
      }
      storage_place_reserved: { Args: { p_place_id: string }; Returns: number }
      take_from_godown_lots: {
        Args: { p_godown_id: string; p_quantity: number }
        Returns: undefined
      }
      take_stock_out_of_storage: {
        Args: { p_lots: Json; p_remarks?: string; p_source_id: string }
        Returns: number
      }
      take_transfer_adjustments: {
        Args: {
          p_destination: string
          p_links?: Json
          p_quantity: number
          p_workflow: string
          p_workflow_id: string
        }
        Returns: number
      }
      transfer_destination_allowed: {
        Args: { p_destination_id: string; p_source_type: string }
        Returns: boolean
      }
      unload_from_dried_batch: {
        Args: { p_dried_batch_id: string; p_unload_quantity: number }
        Returns: boolean
      }
      write_batch_audit: {
        Args: {
          _action: string
          _batch_id: string
          _details: Json
          _entity: string
          _summary: string
        }
        Returns: undefined
      }
      write_transaction_audit: {
        Args: {
          p_action: string
          p_entity: string
          p_new_values?: Json
          p_old_values?: Json
          p_record_id: string
          p_record_type: string
          p_summary: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "owner"
        | "intake_clerk"
        | "procurement_manager"
        | "production_operator"
        | "sales_executive"
        | "accounts"
      batch_status: "available" | "drying" | "in_production" | "consumed"
      collection_category:
        | "rice_sale"
        | "byproduct_sale"
        | "advance_received"
        | "refund_settlement"
        | "loan_repayment"
        | "other"
      dispatch_type: "sale" | "government_return"
      expense_category:
        | "labour"
        | "raw_materials"
        | "diesel"
        | "electricity"
        | "maintenance"
        | "transport"
        | "packaging"
        | "processing"
        | "utilities"
        | "miscellaneous"
      loan_party_type: "borrower" | "lender"
      owner_type: "government" | "private"
      party_category:
        | "supplier"
        | "customer"
        | "service_provider"
        | "government"
        | "own"
        | "truck_owner"
      payment_mode: "cash" | "bank" | "upi" | "cheque" | "credit"
      product_type: "paddy" | "rice" | "bran" | "broken_rice" | "husk"
      storage_choice: "stored" | "drying" | "direct_production"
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
    Enums: {
      app_role: [
        "owner",
        "intake_clerk",
        "procurement_manager",
        "production_operator",
        "sales_executive",
        "accounts",
      ],
      batch_status: ["available", "drying", "in_production", "consumed"],
      collection_category: [
        "rice_sale",
        "byproduct_sale",
        "advance_received",
        "refund_settlement",
        "loan_repayment",
        "other",
      ],
      dispatch_type: ["sale", "government_return"],
      expense_category: [
        "labour",
        "raw_materials",
        "diesel",
        "electricity",
        "maintenance",
        "transport",
        "packaging",
        "processing",
        "utilities",
        "miscellaneous",
      ],
      loan_party_type: ["borrower", "lender"],
      owner_type: ["government", "private"],
      party_category: [
        "supplier",
        "customer",
        "service_provider",
        "government",
        "own",
        "truck_owner",
      ],
      payment_mode: ["cash", "bank", "upi", "cheque", "credit"],
      product_type: ["paddy", "rice", "bran", "broken_rice", "husk"],
      storage_choice: ["stored", "drying", "direct_production"],
    },
  },
} as const
