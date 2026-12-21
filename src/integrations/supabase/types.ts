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
      account_requests: {
        Row: {
          created_at: string
          id: string
          kind: string
          reason: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          reason?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          reason?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_requests_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      adjudication_acceptances: {
        Row: {
          accepted_at: string
          context: string
          id: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          context?: string
          id?: string
          user_id: string
          version: number
        }
        Update: {
          accepted_at?: string
          context?: string
          id?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "adjudication_acceptances_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "adjudication_acceptances_version_fkey"
            columns: ["version"]
            isOneToOne: false
            referencedRelation: "adjudication_terms"
            referencedColumns: ["version"]
          },
        ]
      }
      adjudication_terms: {
        Row: {
          body: string
          is_current: boolean
          published_at: string
          scope: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body: string
          is_current?: boolean
          published_at?: string
          scope: string
          title: string
          version: number
        }
        Update: {
          body?: string
          is_current?: boolean
          published_at?: string
          scope?: string
          title?: string
          version?: number
        }
        Relationships: []
      }
      agent_checkins: {
        Row: {
          agent_id: string
          created_at: string
          deal_id: string | null
          id: string
          latitude: number | null
          longitude: number | null
          note: string | null
          order_id: string
          status: Database["public"]["Enums"]["checkin_status"]
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          deal_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          note?: string | null
          order_id: string
          status: Database["public"]["Enums"]["checkin_status"]
        }
        Update: {
          agent_id?: string
          created_at?: string
          deal_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          note?: string | null
          order_id?: string
          status?: Database["public"]["Enums"]["checkin_status"]
        }
        Relationships: [
          {
            foreignKeyName: "agent_checkins_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_checkins_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_checkins_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_checkins_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "agent_checkins_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_checkins_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_profiles: {
        Row: {
          capabilities: string[]
          commission_default_pct: number
          created_at: string
          display_name: string
          is_available: boolean
          last_failure_at: string | null
          rating: number
          service_city: string | null
          service_radius_km: number | null
          total_accepted: number
          total_completed: number
          total_declined: number
          total_expired: number
          total_failed: number
          total_offered: number
          updated_at: string
          user_id: string
          vehicle_type: Database["public"]["Enums"]["vehicle_type"] | null
          verification_status: Database["public"]["Enums"]["verification_status"]
        }
        ComputedFields: never
        Insert: {
          capabilities?: string[]
          commission_default_pct?: number
          created_at?: string
          display_name: string
          is_available?: boolean
          last_failure_at?: string | null
          rating?: number
          service_city?: string | null
          service_radius_km?: number | null
          total_accepted?: number
          total_completed?: number
          total_declined?: number
          total_expired?: number
          total_failed?: number
          total_offered?: number
          updated_at?: string
          user_id: string
          vehicle_type?: Database["public"]["Enums"]["vehicle_type"] | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Update: {
          capabilities?: string[]
          commission_default_pct?: number
          created_at?: string
          display_name?: string
          is_available?: boolean
          last_failure_at?: string | null
          rating?: number
          service_city?: string | null
          service_radius_km?: number | null
          total_accepted?: number
          total_completed?: number
          total_declined?: number
          total_expired?: number
          total_failed?: number
          total_offered?: number
          updated_at?: string
          user_id?: string
          vehicle_type?: Database["public"]["Enums"]["vehicle_type"] | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Relationships: [
          {
            foreignKeyName: "agent_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          after_state: Json | null
          before_state: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: NonNullable<Json>
          prev_hash: string | null
          row_hash: string | null
          seq: number | null
          audit_log_row_hash: string | null
        }
        ComputedFields: "audit_log_row_hash"
        Insert: {
          action: string
          actor_user_id?: string | null
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: NonNullable<Json>
          prev_hash?: string | null
          row_hash?: string | null
          seq?: number | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: NonNullable<Json>
          prev_hash?: string | null
          row_hash?: string | null
          seq?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_recipients: {
        Row: {
          broadcast_id: string
          notified_at: string
          outcome: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          broadcast_id: string
          notified_at?: string
          outcome?: string
          role: string
          user_id: string
        }
        Update: {
          broadcast_id?: string
          notified_at?: string
          outcome?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_recipients_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "order_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_recipients_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      business_representatives: {
        Row: {
          authorization_document: string | null
          business_id: string
          is_owner: boolean
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          authorization_document?: string | null
          business_id: string
          is_owner?: boolean
          title: string
          user_id: string
        }
        Update: {
          authorization_document?: string | null
          business_id?: string
          is_owner?: boolean
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_representatives_authorization_document_fkey"
            columns: ["authorization_document"]
            isOneToOne: false
            referencedRelation: "verification_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_representatives_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_representatives_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          address: NonNullable<Json>
          created_at: string
          id: string
          legal_name: string
          owner_id: string
          registration_country: string
          registration_number: string | null
          status: string
          tax_id_last4: string | null
        }
        ComputedFields: never
        Insert: {
          address?: NonNullable<Json>
          created_at?: string
          id?: string
          legal_name: string
          owner_id: string
          registration_country: string
          registration_number?: string | null
          status?: string
          tax_id_last4?: string | null
        }
        Update: {
          address?: NonNullable<Json>
          created_at?: string
          id?: string
          legal_name?: string
          owner_id?: string
          registration_country?: string
          registration_number?: string | null
          status?: string
          tax_id_last4?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "businesses_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "businesses_registration_country_fkey"
            columns: ["registration_country"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["iso2"]
          },
        ]
      }
      buyer_profiles: {
        Row: {
          buyer_name: string
          country: string | null
          created_at: string
          default_currency: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          buyer_name: string
          country?: string | null
          created_at?: string
          default_currency?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          buyer_name?: string
          country?: string | null
          created_at?: string
          default_currency?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      call_sessions: {
        Row: {
          answered_at: string | null
          deal_id: string | null
          ended_at: string | null
          expires_at: string
          id: string
          kind: string
          order_id: string | null
          participants: string[]
          room_name: string
          started_at: string
          started_by: string
          status: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          deal_id?: string | null
          ended_at?: string | null
          expires_at: string
          id?: string
          kind: string
          order_id?: string | null
          participants: string[]
          room_name: string
          started_at?: string
          started_by: string
          status?: string
        }
        Update: {
          answered_at?: string | null
          deal_id?: string | null
          ended_at?: string | null
          expires_at?: string
          id?: string
          kind?: string
          order_id?: string | null
          participants?: string[]
          room_name?: string
          started_at?: string
          started_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_sessions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "call_sessions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sessions_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      calls: {
        Row: {
          channel: string
          conversation_id: string | null
          counterparty_id: string
          created_at: string
          deal_id: string | null
          duration_seconds: number | null
          id: string
          initiated_by: string
          logged_by: string
          note: string | null
          order_id: string | null
          outcome: Database["public"]["Enums"]["call_outcome"]
        }
        ComputedFields: never
        Insert: {
          channel: string
          conversation_id?: string | null
          counterparty_id: string
          created_at?: string
          deal_id?: string | null
          duration_seconds?: number | null
          id?: string
          initiated_by: string
          logged_by: string
          note?: string | null
          order_id?: string | null
          outcome: Database["public"]["Enums"]["call_outcome"]
        }
        Update: {
          channel?: string
          conversation_id?: string | null
          counterparty_id?: string
          created_at?: string
          deal_id?: string | null
          duration_seconds?: number | null
          id?: string
          initiated_by?: string
          logged_by?: string
          note?: string | null
          order_id?: string | null
          outcome?: Database["public"]["Enums"]["call_outcome"]
        }
        Relationships: [
          {
            foreignKeyName: "calls_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_counterparty_id_fkey"
            columns: ["counterparty_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_logged_by_fkey"
            columns: ["logged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "calls_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      category_schema_versions: {
        Row: {
          allow_custom_attributes: boolean
          category_id: string
          created_at: string
          created_by: string | null
          fields: NonNullable<Json>
          id: string
          label: string
          note: string
        }
        ComputedFields: never
        Insert: {
          allow_custom_attributes?: boolean
          category_id: string
          created_at?: string
          created_by?: string | null
          fields: NonNullable<Json>
          id?: string
          label: string
          note: string
        }
        Update: {
          allow_custom_attributes?: boolean
          category_id?: string
          created_at?: string
          created_by?: string | null
          fields?: NonNullable<Json>
          id?: string
          label?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_schema_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      category_schemas: {
        Row: {
          allow_custom_attributes: boolean
          fields: NonNullable<Json>
          id: string
          is_active: boolean
          label: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_custom_attributes?: boolean
          fields?: NonNullable<Json>
          id: string
          is_active?: boolean
          label: string
          updated_at?: string
        }
        Update: {
          allow_custom_attributes?: boolean
          fields?: NonNullable<Json>
          id?: string
          is_active?: boolean
          label?: string
          updated_at?: string
        }
        Relationships: []
      }
      channel_connections: {
        Row: {
          channel: Database["public"]["Enums"]["channel_type"]
          connected_at: string | null
          created_at: string
          disconnected_at: string | null
          external_account_id: string | null
          external_chat_id: string | null
          id: string
          metadata: NonNullable<Json>
          phone_number: string | null
          status: Database["public"]["Enums"]["channel_conn_status"]
          updated_at: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          channel: Database["public"]["Enums"]["channel_type"]
          connected_at?: string | null
          created_at?: string
          disconnected_at?: string | null
          external_account_id?: string | null
          external_chat_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          phone_number?: string | null
          status?: Database["public"]["Enums"]["channel_conn_status"]
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          channel?: Database["public"]["Enums"]["channel_type"]
          connected_at?: string | null
          created_at?: string
          disconnected_at?: string | null
          external_account_id?: string | null
          external_chat_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          phone_number?: string | null
          status?: Database["public"]["Enums"]["channel_conn_status"]
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_participant_agreements: {
        Row: {
          agreed: boolean
          agreed_at: string
          contract_version: number
          id: string
          order_id: string
          party: string
          term: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agreed: boolean
          agreed_at?: string
          contract_version?: number
          id?: string
          order_id: string
          party: string
          term: string
          user_id: string
        }
        Update: {
          agreed?: boolean
          agreed_at?: string
          contract_version?: number
          id?: string
          order_id?: string
          party?: string
          term?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_participant_agreements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "contract_participant_agreements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_participant_agreements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_participant_agreements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_versions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          order_id: string
          snapshot: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          order_id: string
          snapshot: NonNullable<Json>
          version: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          order_id?: string
          snapshot?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "contract_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_versions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "contract_versions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_versions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_participants: {
        Row: {
          conversation_id: string
          joined_at: string
          left_at: string | null
          participant_role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          joined_at?: string
          left_at?: string | null
          participant_role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          conversation_id?: string
          joined_at?: string
          left_at?: string | null
          participant_role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_participants_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          agent_id: string | null
          buyer_id: string | null
          created_at: string
          deal_id: string | null
          id: string
          last_message_at: string | null
          order_id: string | null
          seller_id: string | null
          status: string
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          buyer_id?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_message_at?: string | null
          order_id?: string | null
          seller_id?: string | null
          status?: string
          subject?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          buyer_id?: string | null
          created_at?: string
          deal_id?: string | null
          id?: string
          last_message_at?: string | null
          order_id?: string | null
          seller_id?: string | null
          status?: string
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "conversations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      countries: {
        Row: {
          address_fields: NonNullable<Json>
          data_retention: NonNullable<Json>
          default_currency: string
          default_timezone: string
          enabled: boolean
          features: NonNullable<Json>
          iso2: string
          languages: string[]
          locale: string
          name: string
          phone_code: string
          phone_pattern: string
          postal_pattern: string | null
          timezones: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_fields: NonNullable<Json>
          data_retention?: NonNullable<Json>
          default_currency: string
          default_timezone: string
          enabled?: boolean
          features?: NonNullable<Json>
          iso2: string
          languages: string[]
          locale: string
          name: string
          phone_code: string
          phone_pattern: string
          postal_pattern?: string | null
          timezones: string[]
          updated_at?: string
        }
        Update: {
          address_fields?: NonNullable<Json>
          data_retention?: NonNullable<Json>
          default_currency?: string
          default_timezone?: string
          enabled?: boolean
          features?: NonNullable<Json>
          iso2?: string
          languages?: string[]
          locale?: string
          name?: string
          phone_code?: string
          phone_pattern?: string
          postal_pattern?: string | null
          timezones?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "countries_default_currency_fkey"
            columns: ["default_currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      country_payment_methods: {
        Row: {
          country: string
          currency: string
          enabled: boolean
          max_minor: number | null
          method: string
          min_minor: number | null
          note: string | null
          provider: string
        }
        ComputedFields: never
        Insert: {
          country: string
          currency: string
          enabled?: boolean
          max_minor?: number | null
          method: string
          min_minor?: number | null
          note?: string | null
          provider: string
        }
        Update: {
          country?: string
          currency?: string
          enabled?: boolean
          max_minor?: number | null
          method?: string
          min_minor?: number | null
          note?: string | null
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "country_payment_methods_country_fkey"
            columns: ["country"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["iso2"]
          },
          {
            foreignKeyName: "country_payment_methods_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      currencies: {
        Row: {
          code: string
          enabled: boolean
          minor_units: number
          name: string
          symbol: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          enabled?: boolean
          minor_units?: number
          name: string
          symbol?: string | null
        }
        Update: {
          code?: string
          enabled?: boolean
          minor_units?: number
          name?: string
          symbol?: string | null
        }
        Relationships: []
      }
      deal_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          deal_id: string
          event_type: string
          id: string
          metadata: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          deal_id: string
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          deal_id?: string
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "deal_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_events_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_events_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          agent_id: string | null
          buyer_accepted_at: string | null
          buyer_id: string
          commission_amount: number | null
          commission_pct: number
          completed_at: string | null
          created_at: string
          currency: string
          estimated_value: number
          id: string
          initiated_by: string | null
          initiator_role: Database["public"]["Enums"]["user_role"] | null
          item_summary: string | null
          order_id: string | null
          seller_accepted_at: string | null
          seller_id: string
          status: Database["public"]["Enums"]["deal_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          buyer_accepted_at?: string | null
          buyer_id: string
          commission_amount?: number | null
          commission_pct: number
          completed_at?: string | null
          created_at?: string
          currency?: string
          estimated_value: number
          id?: string
          initiated_by?: string | null
          initiator_role?: Database["public"]["Enums"]["user_role"] | null
          item_summary?: string | null
          order_id?: string | null
          seller_accepted_at?: string | null
          seller_id: string
          status?: Database["public"]["Enums"]["deal_status"]
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          buyer_accepted_at?: string | null
          buyer_id?: string
          commission_amount?: number | null
          commission_pct?: number
          completed_at?: string | null
          created_at?: string
          currency?: string
          estimated_value?: number
          id?: string
          initiated_by?: string | null
          initiator_role?: Database["public"]["Enums"]["user_role"] | null
          item_summary?: string | null
          order_id?: string | null
          seller_accepted_at?: string | null
          seller_id?: string
          status?: Database["public"]["Enums"]["deal_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_evidence: {
        Row: {
          agent_id: string | null
          condition: string
          created_at: string
          damaged_flag: boolean
          delivered_at: string
          evidence: NonNullable<Json>
          id: string
          kind: string
          latitude: number | null
          location_accuracy_m: number | null
          longitude: number | null
          note: string | null
          order_id: string
          otp_verified: boolean
          photo_path: string | null
          quantity_delivered: number | null
          recipient_name: string | null
          recorded_by: string
          signature_data: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          condition?: string
          created_at?: string
          damaged_flag?: boolean
          delivered_at?: string
          evidence?: NonNullable<Json>
          id?: string
          kind: string
          latitude?: number | null
          location_accuracy_m?: number | null
          longitude?: number | null
          note?: string | null
          order_id: string
          otp_verified?: boolean
          photo_path?: string | null
          quantity_delivered?: number | null
          recipient_name?: string | null
          recorded_by: string
          signature_data?: string | null
        }
        Update: {
          agent_id?: string | null
          condition?: string
          created_at?: string
          damaged_flag?: boolean
          delivered_at?: string
          evidence?: NonNullable<Json>
          id?: string
          kind?: string
          latitude?: number | null
          location_accuracy_m?: number | null
          longitude?: number | null
          note?: string | null
          order_id?: string
          otp_verified?: boolean
          photo_path?: string | null
          quantity_delivered?: number | null
          recipient_name?: string | null
          recorded_by?: string
          signature_data?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_evidence_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_evidence_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "delivery_evidence_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_evidence_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_evidence_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_matches: {
        Row: {
          agent_id: string
          expires_at: string | null
          id: string
          offered_at: string
          order_id: string
          rank: number | null
          responded_at: string | null
          score: number | null
          status: Database["public"]["Enums"]["match_status"]
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          expires_at?: string | null
          id?: string
          offered_at?: string
          order_id: string
          rank?: number | null
          responded_at?: string | null
          score?: number | null
          status?: Database["public"]["Enums"]["match_status"]
        }
        Update: {
          agent_id?: string
          expires_at?: string | null
          id?: string
          offered_at?: string
          order_id?: string
          rank?: number | null
          responded_at?: string | null
          score?: number | null
          status?: Database["public"]["Enums"]["match_status"]
        }
        Relationships: [
          {
            foreignKeyName: "delivery_matches_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_receipt_confirmations: {
        Row: {
          buyer_id: string
          condition: string | null
          confirmed_at: string
          damaged_flag: boolean
          evidence: NonNullable<Json>
          id: string
          method: string
          note: string | null
          order_id: string
          photo_path: string | null
          quantity_confirmed: number | null
          signature_path: string | null
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          condition?: string | null
          confirmed_at?: string
          damaged_flag?: boolean
          evidence?: NonNullable<Json>
          id?: string
          method: string
          note?: string | null
          order_id: string
          photo_path?: string | null
          quantity_confirmed?: number | null
          signature_path?: string | null
        }
        Update: {
          buyer_id?: string
          condition?: string | null
          confirmed_at?: string
          damaged_flag?: boolean
          evidence?: NonNullable<Json>
          id?: string
          method?: string
          note?: string | null
          order_id?: string
          photo_path?: string | null
          quantity_confirmed?: number | null
          signature_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_receipt_confirmations_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_receipt_confirmations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "delivery_receipt_confirmations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_receipt_confirmations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_settings: {
        Row: {
          daily_limit_minor: number | null
          id: boolean
          review_threshold_minor: number
        }
        ComputedFields: never
        Insert: {
          daily_limit_minor?: number | null
          id?: boolean
          review_threshold_minor?: number
        }
        Update: {
          daily_limit_minor?: number | null
          id?: boolean
          review_threshold_minor?: number
        }
        Relationships: []
      }
      dispatch_scores: {
        Row: {
          breakdown: NonNullable<Json>
          computed_at: string
          id: string
          kind: string
          order_id: string | null
          request_id: string | null
          score: number
          subject_id: string
        }
        ComputedFields: never
        Insert: {
          breakdown?: NonNullable<Json>
          computed_at?: string
          id?: string
          kind: string
          order_id?: string | null
          request_id?: string | null
          score: number
          subject_id: string
        }
        Update: {
          breakdown?: NonNullable<Json>
          computed_at?: string
          id?: string
          kind?: string
          order_id?: string | null
          request_id?: string | null
          score?: number
          subject_id?: string
        }
        Relationships: []
      }
      dispatch_weight_configs: {
        Row: {
          acceptance_performance_weight: number
          active_workload_penalty: number
          availability_weight: number
          category_match_weight: number
          completion_performance_weight: number
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          note: string | null
          offer_timeout_minutes: number
          rating_weight: number
          recent_failure_penalty: number
          reliability_weight: number
          service_area_match_weight: number
        }
        ComputedFields: never
        Insert: {
          acceptance_performance_weight?: number
          active_workload_penalty?: number
          availability_weight?: number
          category_match_weight?: number
          completion_performance_weight?: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
          offer_timeout_minutes?: number
          rating_weight?: number
          recent_failure_penalty?: number
          reliability_weight?: number
          service_area_match_weight?: number
        }
        Update: {
          acceptance_performance_weight?: number
          active_workload_penalty?: number
          availability_weight?: number
          category_match_weight?: number
          completion_performance_weight?: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
          offer_timeout_minutes?: number
          rating_weight?: number
          recent_failure_penalty?: number
          reliability_weight?: number
          service_area_match_weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "dispatch_weight_configs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_bundle_items: {
        Row: {
          added_at: string
          added_by: string
          dispute_id: string
          evidence_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by: string
          dispute_id: string
          evidence_id: string
        }
        Update: {
          added_at?: string
          added_by?: string
          dispute_id?: string
          evidence_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_bundle_items_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_bundle_items_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_bundle_items_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "dispute_evidence"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_chat_restrictions: {
        Row: {
          created_at: string
          created_by: string
          dispute_id: string
          id: string
          lift_note: string | null
          lifted_at: string | null
          lifted_by: string | null
          reason: string
          review_due_at: string
          scope_id: string
          scope_type: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          dispute_id: string
          id?: string
          lift_note?: string | null
          lifted_at?: string | null
          lifted_by?: string | null
          reason: string
          review_due_at: string
          scope_id: string
          scope_type: string
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          dispute_id?: string
          id?: string
          lift_note?: string | null
          lifted_at?: string | null
          lifted_by?: string | null
          reason?: string
          review_due_at?: string
          scope_id?: string
          scope_type?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_chat_restrictions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_chat_restrictions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_chat_restrictions_lifted_by_fkey"
            columns: ["lifted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_entries: {
        Row: {
          asked_of: string | null
          author_id: string
          author_role: string
          body: string
          created_at: string
          evidence: NonNullable<Json>
          id: string
          kind: string
          order_id: string | null
          sourcing_request_id: string | null
        }
        ComputedFields: never
        Insert: {
          asked_of?: string | null
          author_id: string
          author_role: string
          body?: string
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          kind: string
          order_id?: string | null
          sourcing_request_id?: string | null
        }
        Update: {
          asked_of?: string | null
          author_id?: string
          author_role?: string
          body?: string
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          kind?: string
          order_id?: string | null
          sourcing_request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dispute_entries_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_entries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "dispute_entries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_entries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_entries_sourcing_request_id_fkey"
            columns: ["sourcing_request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_entry_reads: {
        Row: {
          entry_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          entry_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          entry_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_entry_reads_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "dispute_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_entry_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_events: {
        Row: {
          actor_id: string | null
          created_at: string
          detail: NonNullable<Json>
          dispute_id: string
          hash: string
          id: string
          kind: string
          prev_hash: string | null
          seq: number
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          dispute_id: string
          hash: string
          id?: string
          kind: string
          prev_hash?: string | null
          seq: number
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          dispute_id?: string
          hash?: string
          id?: string
          kind?: string
          prev_hash?: string | null
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "dispute_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_evidence: {
        Row: {
          attachments: NonNullable<Json>
          author_id: string | null
          body: string
          created_at: string
          dispute_id: string
          id: string
          kind: string
          source_ref: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          body?: string
          created_at?: string
          dispute_id: string
          id?: string
          kind: string
          source_ref?: string | null
        }
        Update: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          body?: string
          created_at?: string
          dispute_id?: string
          id?: string
          kind?: string
          source_ref?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dispute_evidence_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_execution_tasks: {
        Row: {
          amount_minor: number
          approved_at: string | null
          approved_by: string | null
          created_at: string
          currency: string | null
          dispute_id: string
          executed_at: string | null
          failure_reason: string | null
          id: string
          idempotency_key: string
          instruction: NonNullable<Json>
          kind: string
          needs_second_approval: boolean
          not_before: string | null
          provider_ref: string | null
          second_approved_at: string | null
          second_approved_by: string | null
          source_id: string
          source_type: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_minor?: number
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          currency?: string | null
          dispute_id: string
          executed_at?: string | null
          failure_reason?: string | null
          id?: string
          idempotency_key: string
          instruction: NonNullable<Json>
          kind: string
          needs_second_approval?: boolean
          not_before?: string | null
          provider_ref?: string | null
          second_approved_at?: string | null
          second_approved_by?: string | null
          source_id: string
          source_type: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          currency?: string | null
          dispute_id?: string
          executed_at?: string | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string
          instruction?: NonNullable<Json>
          kind?: string
          needs_second_approval?: boolean
          not_before?: string | null
          provider_ref?: string | null
          second_approved_at?: string | null
          second_approved_by?: string | null
          source_id?: string
          source_type?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_execution_tasks_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_execution_tasks_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_execution_tasks_second_approved_by_fkey"
            columns: ["second_approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_external_reviewers: {
        Row: {
          access_expires_at: string | null
          all_parties_consented: boolean
          approved_by: string | null
          consents: NonNullable<Json>
          cost_bearer: string
          created_at: string
          dispute_id: string
          id: string
          requested_by: string
          reviewer_kind: string
          revoked_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_expires_at?: string | null
          all_parties_consented?: boolean
          approved_by?: string | null
          consents?: NonNullable<Json>
          cost_bearer: string
          created_at?: string
          dispute_id: string
          id?: string
          requested_by: string
          reviewer_kind: string
          revoked_at?: string | null
          user_id: string
        }
        Update: {
          access_expires_at?: string | null
          all_parties_consented?: boolean
          approved_by?: string | null
          consents?: NonNullable<Json>
          cost_bearer?: string
          created_at?: string
          dispute_id?: string
          id?: string
          requested_by?: string
          reviewer_kind?: string
          revoked_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_external_reviewers_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_external_reviewers_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_external_reviewers_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_external_reviewers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_info_requests: {
        Row: {
          answered_evidence_id: string | null
          asked_of: string
          created_at: string
          created_by: string
          dispute_id: string
          due_at: string
          id: string
          kind: string
          question: string
          status: string
        }
        ComputedFields: never
        Insert: {
          answered_evidence_id?: string | null
          asked_of: string
          created_at?: string
          created_by: string
          dispute_id: string
          due_at: string
          id?: string
          kind: string
          question: string
          status?: string
        }
        Update: {
          answered_evidence_id?: string | null
          asked_of?: string
          created_at?: string
          created_by?: string
          dispute_id?: string
          due_at?: string
          id?: string
          kind?: string
          question?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_info_requests_answered_evidence_id_fkey"
            columns: ["answered_evidence_id"]
            isOneToOne: false
            referencedRelation: "dispute_evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_info_requests_asked_of_fkey"
            columns: ["asked_of"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_info_requests_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_info_requests_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_messages: {
        Row: {
          author_id: string
          author_kind: string
          body: string
          created_at: string
          dispute_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          author_kind: string
          body: string
          created_at?: string
          dispute_id: string
          id?: string
        }
        Update: {
          author_id?: string
          author_kind?: string
          body?: string
          created_at?: string
          dispute_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_messages_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_participants: {
        Row: {
          dispute_id: string
          party_role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          dispute_id: string
          party_role: string
          user_id: string
        }
        Update: {
          dispute_id?: string
          party_role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_participants_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_proposal_responses: {
        Row: {
          created_at: string
          decision: string
          id: string
          proposal_id: string
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision: string
          id?: string
          proposal_id: string
          reason?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          decision?: string
          id?: string
          proposal_id?: string
          reason?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_proposal_responses_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "dispute_proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_proposal_responses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_proposals: {
        Row: {
          created_at: string
          created_by: string
          dispute_id: string
          established_facts: NonNullable<Json>
          evidence_considered: string[]
          fee_allocation: string | null
          findings: string
          id: string
          implementation_note: string
          outcome_kind: string
          policy_refs: string[]
          published_at: string | null
          required_actions: NonNullable<Json>
          required_parties: string[]
          response_deadline: string | null
          seller_bps: number | null
          status: string
          summary: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          dispute_id: string
          established_facts?: NonNullable<Json>
          evidence_considered?: string[]
          fee_allocation?: string | null
          findings?: string
          id?: string
          implementation_note?: string
          outcome_kind?: string
          policy_refs?: string[]
          published_at?: string | null
          required_actions?: NonNullable<Json>
          required_parties?: string[]
          response_deadline?: string | null
          seller_bps?: number | null
          status?: string
          summary?: string
          version: number
        }
        Update: {
          created_at?: string
          created_by?: string
          dispute_id?: string
          established_facts?: NonNullable<Json>
          evidence_considered?: string[]
          fee_allocation?: string | null
          findings?: string
          id?: string
          implementation_note?: string
          outcome_kind?: string
          policy_refs?: string[]
          published_at?: string | null
          required_actions?: NonNullable<Json>
          required_parties?: string[]
          response_deadline?: string | null
          seller_bps?: number | null
          status?: string
          summary?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "dispute_proposals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_proposals_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_settings: {
        Row: {
          auto_escalate_on_reject: boolean
          high_value_minor: number
          id: boolean
          info_request_hours: number
          proposal_response_hours: number
          restriction_review_hours: number
        }
        ComputedFields: never
        Insert: {
          auto_escalate_on_reject?: boolean
          high_value_minor?: number
          id?: boolean
          info_request_hours?: number
          proposal_response_hours?: number
          restriction_review_hours?: number
        }
        Update: {
          auto_escalate_on_reject?: boolean
          high_value_minor?: number
          id?: boolean
          info_request_hours?: number
          proposal_response_hours?: number
          restriction_review_hours?: number
        }
        Relationships: []
      }
      disputes: {
        Row: {
          amount_minor: number | null
          category: string
          created_at: string
          currency: string | null
          description: string
          hold_applied: boolean
          id: string
          mediator_id: string | null
          opened_by: string
          outcome_kind: string | null
          ref: string
          requested_outcome: string
          resolution_summary: string | null
          resolved_at: string | null
          safety_or_fraud_concern: boolean
          status: string
          subject_id: string
          subject_type: string
          ticket_id: string | null
          updated_at: string
          urgency: string
        }
        ComputedFields: never
        Insert: {
          amount_minor?: number | null
          category: string
          created_at?: string
          currency?: string | null
          description: string
          hold_applied?: boolean
          id?: string
          mediator_id?: string | null
          opened_by: string
          outcome_kind?: string | null
          ref?: string
          requested_outcome: string
          resolution_summary?: string | null
          resolved_at?: string | null
          safety_or_fraud_concern?: boolean
          status?: string
          subject_id: string
          subject_type: string
          ticket_id?: string | null
          updated_at?: string
          urgency?: string
        }
        Update: {
          amount_minor?: number | null
          category?: string
          created_at?: string
          currency?: string | null
          description?: string
          hold_applied?: boolean
          id?: string
          mediator_id?: string | null
          opened_by?: string
          outcome_kind?: string | null
          ref?: string
          requested_outcome?: string
          resolution_summary?: string | null
          resolved_at?: string | null
          safety_or_fraud_concern?: boolean
          status?: string
          subject_id?: string
          subject_type?: string
          ticket_id?: string | null
          updated_at?: string
          urgency?: string
        }
        Relationships: [
          {
            foreignKeyName: "disputes_mediator_id_fkey"
            columns: ["mediator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      external_purchase_evidence: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          kind: string
          mime: string | null
          record_id: string
          size_bytes: number | null
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          kind: string
          mime?: string | null
          record_id: string
          size_bytes?: number | null
          storage_path: string
          uploaded_by: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          kind?: string
          mime?: string | null
          record_id?: string
          size_bytes?: number | null
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_purchase_evidence_record_id_fkey"
            columns: ["record_id"]
            isOneToOne: false
            referencedRelation: "external_purchase_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_purchase_evidence_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      external_purchase_records: {
        Row: {
          amount_minor: number
          created_at: string
          currency: string
          external_seller_id: string
          external_seller_payment_status: string
          id: string
          notes: string | null
          payment_method: string
          product: string | null
          purchase_date: string
          receipt_number: string | null
          recorded_by: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          currency: string
          external_seller_id: string
          external_seller_payment_status?: string
          id?: string
          notes?: string | null
          payment_method: string
          product?: string | null
          purchase_date: string
          receipt_number?: string | null
          recorded_by: string
          request_id: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          currency?: string
          external_seller_id?: string
          external_seller_payment_status?: string
          id?: string
          notes?: string | null
          payment_method?: string
          product?: string | null
          purchase_date?: string
          receipt_number?: string | null
          recorded_by?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_purchase_records_external_seller_id_fkey"
            columns: ["external_seller_id"]
            isOneToOne: false
            referencedRelation: "external_sellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_purchase_records_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_purchase_records_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      external_sellers: {
        Row: {
          business_name: string | null
          categories: string[]
          created_at: string
          created_by: string
          id: string
          linked_seller_id: string | null
          location: string | null
          market_id: string | null
          name: string
          name_key: string | null
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          business_name?: string | null
          categories?: string[]
          created_at?: string
          created_by: string
          id?: string
          linked_seller_id?: string | null
          location?: string | null
          market_id?: string | null
          name: string
          name_key?: never
          phone?: string | null
        }
        Update: {
          business_name?: string | null
          categories?: string[]
          created_at?: string
          created_by?: string
          id?: string
          linked_seller_id?: string | null
          location?: string | null
          market_id?: string | null
          name?: string
          name_key?: never
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_sellers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_sellers_linked_seller_id_fkey"
            columns: ["linked_seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_sellers_market_id_fkey"
            columns: ["market_id"]
            isOneToOne: false
            referencedRelation: "markets"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_rules: {
        Row: {
          base_fee: number
          created_at: string
          created_by: string | null
          cross_city_multiplier: number
          effective_from: string
          id: string
          is_active: boolean
          note: string | null
          per_km_rate: number
          vehicle_type: Database["public"]["Enums"]["vehicle_type"]
        }
        ComputedFields: never
        Insert: {
          base_fee: number
          created_at?: string
          created_by?: string | null
          cross_city_multiplier?: number
          effective_from?: string
          id?: string
          is_active?: boolean
          note?: string | null
          per_km_rate: number
          vehicle_type: Database["public"]["Enums"]["vehicle_type"]
        }
        Update: {
          base_fee?: number
          created_at?: string
          created_by?: string | null
          cross_city_multiplier?: number
          effective_from?: string
          id?: string
          is_active?: boolean
          note?: string | null
          per_km_rate?: number
          vehicle_type?: Database["public"]["Enums"]["vehicle_type"]
        }
        Relationships: [
          {
            foreignKeyName: "fee_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_ledger: {
        Row: {
          account: string
          amount_minor: number
          created_at: string
          currency: string
          deal_id: string | null
          direction: string
          entry_type: string
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          order_id: string | null
          settlement_id: string | null
          sourcing_request_id: string | null
          status: string
          transaction_ref: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          account: string
          amount_minor: number
          created_at?: string
          currency: string
          deal_id?: string | null
          direction: string
          entry_type: string
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          order_id?: string | null
          settlement_id?: string | null
          sourcing_request_id?: string | null
          status?: string
          transaction_ref: string
          user_id?: string | null
        }
        Update: {
          account?: string
          amount_minor?: number
          created_at?: string
          currency?: string
          deal_id?: string | null
          direction?: string
          entry_type?: string
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          order_id?: string | null
          settlement_id?: string | null
          sourcing_request_id?: string | null
          status?: string
          transaction_ref?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_ledger_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "financial_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "settlements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fx_rates: {
        Row: {
          as_of: string
          base: string
          created_at: string
          id: string
          quote: string
          rate: number
          recorded_by: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          as_of: string
          base: string
          created_at?: string
          id?: string
          quote: string
          rate: number
          recorded_by?: string | null
          source: string
        }
        Update: {
          as_of?: string
          base?: string
          created_at?: string
          id?: string
          quote?: string
          rate?: number
          recorded_by?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "fx_rates_base_fkey"
            columns: ["base"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fx_rates_quote_fkey"
            columns: ["quote"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fx_rates_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fx_snapshots: {
        Row: {
          as_of: string
          base: string
          base_amount_minor: number
          created_at: string
          created_by: string | null
          fee_bps: number
          fee_minor: number
          id: string
          purpose: string
          quote: string
          quote_amount_minor: number
          rate: number
          source: string
        }
        ComputedFields: never
        Insert: {
          as_of: string
          base: string
          base_amount_minor: number
          created_at?: string
          created_by?: string | null
          fee_bps?: number
          fee_minor?: number
          id?: string
          purpose?: string
          quote: string
          quote_amount_minor: number
          rate: number
          source: string
        }
        Update: {
          as_of?: string
          base?: string
          base_amount_minor?: number
          created_at?: string
          created_by?: string | null
          fee_bps?: number
          fee_minor?: number
          id?: string
          purpose?: string
          quote?: string
          quote_amount_minor?: number
          rate?: number
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "fx_snapshots_base_fkey"
            columns: ["base"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fx_snapshots_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fx_snapshots_quote_fkey"
            columns: ["quote"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          key: string
          response: Json | null
          scope: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          response?: Json | null
          scope: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          key?: string
          response?: Json | null
          scope?: string
          user_id?: string | null
        }
        Relationships: []
      }
      jury_appeals: {
        Row: {
          created_at: string
          decision_id: string
          dispute_id: string
          filed_by: string
          grounds: string
          id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          statement: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision_id: string
          dispute_id: string
          filed_by: string
          grounds: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          statement: string
          status?: string
        }
        Update: {
          created_at?: string
          decision_id?: string
          dispute_id?: string
          filed_by?: string
          grounds?: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          statement?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "jury_appeals_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "jury_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_appeals_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_appeals_filed_by_fkey"
            columns: ["filed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_appeals_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_assignments: {
        Row: {
          alias: string
          conflict_note: string | null
          id: string
          invited_at: string
          juror_id: string
          panel_id: string
          responded_at: string | null
          status: string
          voted_at: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          conflict_note?: string | null
          id?: string
          invited_at?: string
          juror_id: string
          panel_id: string
          responded_at?: string | null
          status?: string
          voted_at?: string | null
        }
        Update: {
          alias?: string
          conflict_note?: string | null
          id?: string
          invited_at?: string
          juror_id?: string
          panel_id?: string
          responded_at?: string | null
          status?: string
          voted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jury_assignments_juror_id_fkey"
            columns: ["juror_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_assignments_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "jury_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_decisions: {
        Row: {
          appeal_deadline: string
          binding: boolean
          dispute_id: string
          excerpts: NonNullable<Json>
          id: string
          option_id: string
          option_label: string
          panel_id: string
          published_at: string
          seed_revealed: string
          seller_bps: number | null
          statement: string
          tally: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          appeal_deadline: string
          binding: boolean
          dispute_id: string
          excerpts?: NonNullable<Json>
          id?: string
          option_id: string
          option_label: string
          panel_id: string
          published_at?: string
          seed_revealed: string
          seller_bps?: number | null
          statement: string
          tally: NonNullable<Json>
        }
        Update: {
          appeal_deadline?: string
          binding?: boolean
          dispute_id?: string
          excerpts?: NonNullable<Json>
          id?: string
          option_id?: string
          option_label?: string
          panel_id?: string
          published_at?: string
          seed_revealed?: string
          seller_bps?: number | null
          statement?: string
          tally?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "jury_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_decisions_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: true
            referencedRelation: "jury_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_deliberation_messages: {
        Row: {
          assignment_id: string
          body: string
          created_at: string
          id: string
          panel_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          body: string
          created_at?: string
          id?: string
          panel_id: string
        }
        Update: {
          assignment_id?: string
          body?: string
          created_at?: string
          id?: string
          panel_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "jury_deliberation_messages_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "jury_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_deliberation_messages_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "jury_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_panels: {
        Row: {
          binding: boolean
          closes_at: string | null
          created_at: string
          created_by: string
          decided_at: string | null
          dispute_id: string
          id: string
          opens_at: string | null
          options: NonNullable<Json>
          policy: NonNullable<Json>
          replacements_used: number
          round: number
          seed_commitment: string
          selection_method: string
          selection_seed: string
          status: string
        }
        ComputedFields: never
        Insert: {
          binding: boolean
          closes_at?: string | null
          created_at?: string
          created_by: string
          decided_at?: string | null
          dispute_id: string
          id?: string
          opens_at?: string | null
          options: NonNullable<Json>
          policy: NonNullable<Json>
          replacements_used?: number
          round?: number
          seed_commitment: string
          selection_method?: string
          selection_seed: string
          status?: string
        }
        Update: {
          binding?: boolean
          closes_at?: string | null
          created_at?: string
          created_by?: string
          decided_at?: string | null
          dispute_id?: string
          id?: string
          opens_at?: string | null
          options?: NonNullable<Json>
          policy?: NonNullable<Json>
          replacements_used?: number
          round?: number
          seed_commitment?: string
          selection_method?: string
          selection_seed?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "jury_panels_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_panels_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_policy: {
        Row: {
          appeal_window_hours: number
          id: boolean
          max_active_assignments: number
          max_appeals: number
          max_replacements: number
          min_account_age_days: number
          min_completed_transactions: number
          panel_size: number
          quorum: number
          require_same_country: boolean
          require_verified: boolean
          reward_enabled: boolean
          threshold_bps: number
          voting_window_hours: number
        }
        ComputedFields: never
        Insert: {
          appeal_window_hours?: number
          id?: boolean
          max_active_assignments?: number
          max_appeals?: number
          max_replacements?: number
          min_account_age_days?: number
          min_completed_transactions?: number
          panel_size?: number
          quorum?: number
          require_same_country?: boolean
          require_verified?: boolean
          reward_enabled?: boolean
          threshold_bps?: number
          voting_window_hours?: number
        }
        Update: {
          appeal_window_hours?: number
          id?: boolean
          max_active_assignments?: number
          max_appeals?: number
          max_replacements?: number
          min_account_age_days?: number
          min_completed_transactions?: number
          panel_size?: number
          quorum?: number
          require_same_country?: boolean
          require_verified?: boolean
          reward_enabled?: boolean
          threshold_bps?: number
          voting_window_hours?: number
        }
        Relationships: []
      }
      jury_profiles: {
        Row: {
          confidentiality_agreed_at: string | null
          country: string | null
          languages: string[]
          opted_in: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confidentiality_agreed_at?: string | null
          country?: string | null
          languages?: string[]
          opted_in?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          confidentiality_agreed_at?: string | null
          country?: string | null
          languages?: string[]
          opted_in?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "jury_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      jury_votes: {
        Row: {
          assignment_id: string
          cast_at: string
          id: string
          option_id: string | null
          panel_id: string
          reasoning: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          cast_at?: string
          id?: string
          option_id?: string | null
          panel_id: string
          reasoning?: string | null
        }
        Update: {
          assignment_id?: string
          cast_at?: string
          id?: string
          option_id?: string | null
          panel_id?: string
          reasoning?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jury_votes_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: true
            referencedRelation: "jury_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jury_votes_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "jury_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      known_transporters: {
        Row: {
          agent_id: string
          created_at: string
          nickname: string | null
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          nickname?: string | null
          owner_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          nickname?: string | null
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "known_transporters_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "known_transporters_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      logistics_config: {
        Row: {
          consecutive_points: number
          deviation_threshold_m: number
          id: boolean
          max_accuracy_m: number
          min_interval_seconds: number
          retention_days: number
          stale_after_minutes: number
        }
        ComputedFields: never
        Insert: {
          consecutive_points?: number
          deviation_threshold_m?: number
          id?: boolean
          max_accuracy_m?: number
          min_interval_seconds?: number
          retention_days?: number
          stale_after_minutes?: number
        }
        Update: {
          consecutive_points?: number
          deviation_threshold_m?: number
          id?: boolean
          max_accuracy_m?: number
          min_interval_seconds?: number
          retention_days?: number
          stale_after_minutes?: number
        }
        Relationships: []
      }
      marketplace_provider_operations: {
        Row: {
          amount_minor: number | null
          completed_at: string | null
          created_at: string
          currency: string
          id: string
          idempotency_key: string
          operation: string
          order_id: string
          payment_id: string
          provider_name: string
          provider_operation_id: string | null
          request_fingerprint: string
          requested_by: string | null
          response_code: number | null
          response_summary: NonNullable<Json>
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_minor?: number | null
          completed_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          idempotency_key: string
          operation: string
          order_id: string
          payment_id: string
          provider_name: string
          provider_operation_id?: string | null
          request_fingerprint: string
          requested_by?: string | null
          response_code?: number | null
          response_summary?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Update: {
          amount_minor?: number | null
          completed_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          idempotency_key?: string
          operation?: string
          order_id?: string
          payment_id?: string
          provider_name?: string
          provider_operation_id?: string | null
          request_fingerprint?: string
          requested_by?: string | null
          response_code?: number | null
          response_summary?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_provider_operations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "marketplace_provider_operations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_provider_operations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_provider_operations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_provider_participants: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          last_checked_at: string | null
          party_id: string
          provider_environment: string
          provider_name: string
          safe_metadata: NonNullable<Json>
          subject_type: string
          updated_at: string
          user_id: string
          verification_status: string
          verified_at: string | null
          verified_name_match: boolean | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_checked_at?: string | null
          party_id: string
          provider_environment?: string
          provider_name: string
          safe_metadata?: NonNullable<Json>
          subject_type: string
          updated_at?: string
          user_id: string
          verification_status?: string
          verified_at?: string | null
          verified_name_match?: boolean | null
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_checked_at?: string | null
          party_id?: string
          provider_environment?: string
          provider_name?: string
          safe_metadata?: NonNullable<Json>
          subject_type?: string
          updated_at?: string
          user_id?: string
          verification_status?: string
          verified_at?: string | null
          verified_name_match?: boolean | null
        }
        Relationships: []
      }
      marketplace_provider_payout_accounts: {
        Row: {
          account_last4: string
          account_name_match: boolean | null
          bank_code: string
          bank_name: string | null
          created_at: string
          id: string
          is_default: boolean
          payout_account_id: string
          payout_eligible: boolean
          provider_environment: string
          provider_name: string
          provider_party_id: string
          safe_metadata: NonNullable<Json>
          updated_at: string
          user_id: string
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          account_last4: string
          account_name_match?: boolean | null
          bank_code: string
          bank_name?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          payout_account_id: string
          payout_eligible?: boolean
          provider_environment?: string
          provider_name: string
          provider_party_id: string
          safe_metadata?: NonNullable<Json>
          updated_at?: string
          user_id: string
          verification_status?: string
        }
        Update: {
          account_last4?: string
          account_name_match?: boolean | null
          bank_code?: string
          bank_name?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          payout_account_id?: string
          payout_eligible?: boolean
          provider_environment?: string
          provider_name?: string
          provider_party_id?: string
          safe_metadata?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          verification_status?: string
        }
        Relationships: []
      }
      marketplace_provider_verifications: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          last_checked_at: string | null
          provider_name: string
          provider_subject_reference: string | null
          safe_metadata: NonNullable<Json>
          status: string
          subject_type: string
          updated_at: string
          user_id: string
          verification_method: string | null
          verified_at: string | null
          verified_name_match: boolean | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_checked_at?: string | null
          provider_name: string
          provider_subject_reference?: string | null
          safe_metadata?: NonNullable<Json>
          status?: string
          subject_type: string
          updated_at?: string
          user_id: string
          verification_method?: string | null
          verified_at?: string | null
          verified_name_match?: boolean | null
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_checked_at?: string | null
          provider_name?: string
          provider_subject_reference?: string | null
          safe_metadata?: NonNullable<Json>
          status?: string
          subject_type?: string
          updated_at?: string
          user_id?: string
          verification_method?: string | null
          verified_at?: string | null
          verified_name_match?: boolean | null
        }
        Relationships: []
      }
      marketplace_provider_webhook_events: {
        Row: {
          error_code: string | null
          event_type: string
          id: string
          payload_digest: string
          processed_at: string | null
          processing_status: string
          provider_event_id: string | null
          provider_name: string
          provider_transaction_id: string | null
          received_at: string
        }
        ComputedFields: never
        Insert: {
          error_code?: string | null
          event_type: string
          id?: string
          payload_digest: string
          processed_at?: string | null
          processing_status?: string
          provider_event_id?: string | null
          provider_name: string
          provider_transaction_id?: string | null
          received_at?: string
        }
        Update: {
          error_code?: string | null
          event_type?: string
          id?: string
          payload_digest?: string
          processed_at?: string | null
          processing_status?: string
          provider_event_id?: string | null
          provider_name?: string
          provider_transaction_id?: string | null
          received_at?: string
        }
        Relationships: []
      }
      marketplace_refund_requests: {
        Row: {
          completed_at: string | null
          evidence: NonNullable<Json>
          id: string
          order_id: string
          payment_id: string
          provider_reference: string | null
          provider_refund_id: string | null
          provider_response: Json | null
          reason: string
          requested_at: string
          requested_by: string
          review_note: string | null
          reviewed_by: string | null
          seller_responded_at: string | null
          seller_response: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          evidence?: NonNullable<Json>
          id?: string
          order_id: string
          payment_id: string
          provider_reference?: string | null
          provider_refund_id?: string | null
          provider_response?: Json | null
          reason: string
          requested_at?: string
          requested_by: string
          review_note?: string | null
          reviewed_by?: string | null
          seller_responded_at?: string | null
          seller_response?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          evidence?: NonNullable<Json>
          id?: string
          order_id?: string
          payment_id?: string
          provider_reference?: string | null
          provider_refund_id?: string | null
          provider_response?: Json | null
          reason?: string
          requested_at?: string
          requested_by?: string
          review_note?: string | null
          reviewed_by?: string | null
          seller_responded_at?: string | null
          seller_response?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_refund_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "marketplace_refund_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_refund_requests_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_refund_requests_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      markets: {
        Row: {
          aliases: string[]
          city: string
          country: string
          id: string
          is_active: boolean
          latitude: number | null
          lga: string
          longitude: number | null
          name: string
          state: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          city: string
          country: string
          id: string
          is_active?: boolean
          latitude?: number | null
          lga: string
          longitude?: number | null
          name: string
          state: string
        }
        Update: {
          aliases?: string[]
          city?: string
          country?: string
          id?: string
          is_active?: boolean
          latitude?: number | null
          lga?: string
          longitude?: number | null
          name?: string
          state?: string
        }
        Relationships: []
      }
      message_attachments: {
        Row: {
          created_at: string
          id: string
          message_id: string
          mime_type: string | null
          size_bytes: number | null
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          mime_type?: string | null
          size_bytes?: number | null
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          mime_type?: string | null
          size_bytes?: number | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          channel: Database["public"]["Enums"]["channel_type"]
          conversation_id: string
          created_at: string
          delivered_at: string | null
          direction: Database["public"]["Enums"]["message_direction"]
          failed_at: string | null
          id: string
          message_type: string
          metadata: NonNullable<Json>
          provider_message_id: string | null
          provider_thread_id: string | null
          read_at: string | null
          sender_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          channel?: Database["public"]["Enums"]["channel_type"]
          conversation_id: string
          created_at?: string
          delivered_at?: string | null
          direction: Database["public"]["Enums"]["message_direction"]
          failed_at?: string | null
          id?: string
          message_type?: string
          metadata?: NonNullable<Json>
          provider_message_id?: string | null
          provider_thread_id?: string | null
          read_at?: string | null
          sender_user_id?: string | null
        }
        Update: {
          body?: string
          channel?: Database["public"]["Enums"]["channel_type"]
          conversation_id?: string
          created_at?: string
          delivered_at?: string | null
          direction?: Database["public"]["Enums"]["message_direction"]
          failed_at?: string | null
          id?: string
          message_type?: string
          metadata?: NonNullable<Json>
          provider_message_id?: string | null
          provider_thread_id?: string | null
          read_at?: string | null
          sender_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          attempt_count: number
          channel: Database["public"]["Enums"]["channel_type"]
          created_at: string
          delivered_at: string | null
          id: string
          last_error: string | null
          next_attempt_at: string
          notification_id: string
          provider_message_id: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["delivery_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          channel: Database["public"]["Enums"]["channel_type"]
          created_at?: string
          delivered_at?: string | null
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          notification_id: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["delivery_status"]
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          channel?: Database["public"]["Enums"]["channel_type"]
          created_at?: string
          delivered_at?: string | null
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          notification_id?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["delivery_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          email: boolean
          event_type: string
          in_app: boolean
          push: boolean
          sms: boolean
          telegram: boolean
          updated_at: string
          user_id: string
          whatsapp: boolean
        }
        ComputedFields: never
        Insert: {
          email?: boolean
          event_type: string
          in_app?: boolean
          push?: boolean
          sms?: boolean
          telegram?: boolean
          updated_at?: string
          user_id: string
          whatsapp?: boolean
        }
        Update: {
          email?: boolean
          event_type?: string
          in_app?: boolean
          push?: boolean
          sms?: boolean
          telegram?: boolean
          updated_at?: string
          user_id?: string
          whatsapp?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          event_type: string
          id: string
          read_at: string | null
          related_conversation_id: string | null
          related_deal_id: string | null
          related_order_id: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          event_type: string
          id?: string
          read_at?: string | null
          related_conversation_id?: string | null
          related_deal_id?: string | null
          related_order_id?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          event_type?: string
          id?: string
          read_at?: string | null
          related_conversation_id?: string | null
          related_deal_id?: string | null
          related_order_id?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_related_conversation_id_fkey"
            columns: ["related_conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_deal_id_fkey"
            columns: ["related_deal_id"]
            isOneToOne: false
            referencedRelation: "deal_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_deal_id_fkey"
            columns: ["related_deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_order_id_fkey"
            columns: ["related_order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "notifications_related_order_id_fkey"
            columns: ["related_order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_related_order_id_fkey"
            columns: ["related_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_broadcasts: {
        Row: {
          audience: string
          buyer_id: string
          category: string
          city: string
          claimed_at: string | null
          claimed_by: string | null
          claimed_role: string | null
          claimed_unit_price: number | null
          country: string
          created_at: string
          currency: string
          delivery_latitude: number | null
          delivery_longitude: number | null
          details: string | null
          expires_at: string
          id: string
          invited_only: boolean
          item_summary: string
          max_unit_price: number
          order_id: string | null
          quantity: number
          radius_km: number
          rail: string
          state: string | null
          status: string
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          buyer_id: string
          category?: string
          city: string
          claimed_at?: string | null
          claimed_by?: string | null
          claimed_role?: string | null
          claimed_unit_price?: number | null
          country?: string
          created_at?: string
          currency?: string
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          details?: string | null
          expires_at: string
          id?: string
          invited_only?: boolean
          item_summary: string
          max_unit_price: number
          order_id?: string | null
          quantity: number
          radius_km?: number
          rail?: string
          state?: string | null
          status?: string
          unit?: string | null
        }
        Update: {
          audience?: string
          buyer_id?: string
          category?: string
          city?: string
          claimed_at?: string | null
          claimed_by?: string | null
          claimed_role?: string | null
          claimed_unit_price?: number | null
          country?: string
          created_at?: string
          currency?: string
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          details?: string | null
          expires_at?: string
          id?: string
          invited_only?: boolean
          item_summary?: string
          max_unit_price?: number
          order_id?: string | null
          quantity?: number
          radius_km?: number
          rail?: string
          state?: string | null
          status?: string
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_broadcasts_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_broadcasts_claimed_by_fkey"
            columns: ["claimed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_broadcasts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_broadcasts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_broadcasts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          event_type: string
          from_status: Database["public"]["Enums"]["order_status"] | null
          id: string
          metadata: NonNullable<Json>
          order_id: string
          to_status: Database["public"]["Enums"]["order_status"] | null
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          event_type: string
          from_status?: Database["public"]["Enums"]["order_status"] | null
          id?: string
          metadata?: NonNullable<Json>
          order_id: string
          to_status?: Database["public"]["Enums"]["order_status"] | null
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          event_type?: string
          from_status?: Database["public"]["Enums"]["order_status"] | null
          id?: string
          metadata?: NonNullable<Json>
          order_id?: string
          to_status?: Database["public"]["Enums"]["order_status"] | null
        }
        Relationships: [
          {
            foreignKeyName: "order_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          currency: string
          description: string
          id: string
          metadata: NonNullable<Json>
          order_id: string
          quantity: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          description: string
          id?: string
          metadata?: NonNullable<Json>
          order_id: string
          quantity: number
          unit_price: number
        }
        Update: {
          created_at?: string
          currency?: string
          description?: string
          id?: string
          metadata?: NonNullable<Json>
          order_id?: string
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          accepted_at: string | null
          agent_id: string | null
          buyer_acceptance_at: string | null
          buyer_id: string
          buyer_purchase_terms_accepted_at: string | null
          buyer_purchase_terms_version: string | null
          buyer_rejection_at: string | null
          buyer_rejection_reason: string | null
          cancelled_at: string | null
          category: string | null
          contract_snapshot: Json | null
          contract_version: number
          created_at: string
          currency: string
          deal_agent_id: string | null
          delivered_at: string | null
          delivery_agent_agreed_by_buyer: boolean
          delivery_agent_agreed_by_seller: boolean
          delivery_city: string | null
          delivery_deadline: string | null
          delivery_fee: number | null
          delivery_latitude: number | null
          delivery_longitude: number | null
          delivery_mode: Database["public"]["Enums"]["vehicle_type"] | null
          delivery_requirements: string | null
          delivery_selection_mode: string
          distance_km: number | null
          distance_source: string | null
          estimated_minutes: number | null
          fee_payer: Database["public"]["Enums"]["fee_payer"]
          fee_share_paid_at: string | null
          fees: number
          handover_otp_expires_at: string | null
          handover_otp_hash: string | null
          id: string
          inspection_agreed_at: string | null
          inspection_buyer_agreed_at: string | null
          inspection_ends_at: string | null
          inspection_hours: number
          inspection_period_enabled: boolean
          inspection_released_early_at: string | null
          inspection_seller_agreed_at: string | null
          item_summary: string
          marketplace_resolution_status: string
          platform_commission_amount: number | null
          platform_commission_pct: number
          ready_at: string | null
          receipt_confirmed_at: string | null
          receipt_method: string | null
          risk_state: string
          route_duration_minutes: number | null
          selected_delivery_agent_id: string | null
          seller_id: string
          seller_purchase_terms_accepted_at: string | null
          seller_purchase_terms_version: string | null
          seller_return_confirmation_at: string | null
          settled_at: string | null
          settlement_reason: string | null
          shipped_at: string | null
          special_handling_instructions: string | null
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          terms_accepted_at: string | null
          total: number
          transporter_agreed_at: string | null
          transporter_agreed_by_buyer: boolean
          transporter_agreed_by_seller: boolean
          transporter_agreement_note: string | null
          transporter_agreement_status: string
          transporter_mode: string
          transporter_payer: string | null
          updated_at: string
          is_agent_of_order: boolean | null
          is_buyer_of_order: boolean | null
          is_seller_of_order: boolean | null
        }
        ComputedFields:
          | "is_agent_of_order"
          | "is_buyer_of_order"
          | "is_seller_of_order"
        Insert: {
          accepted_at?: string | null
          agent_id?: string | null
          buyer_acceptance_at?: string | null
          buyer_id: string
          buyer_purchase_terms_accepted_at?: string | null
          buyer_purchase_terms_version?: string | null
          buyer_rejection_at?: string | null
          buyer_rejection_reason?: string | null
          cancelled_at?: string | null
          category?: string | null
          contract_snapshot?: Json | null
          contract_version?: number
          created_at?: string
          currency?: string
          deal_agent_id?: string | null
          delivered_at?: string | null
          delivery_agent_agreed_by_buyer?: boolean
          delivery_agent_agreed_by_seller?: boolean
          delivery_city?: string | null
          delivery_deadline?: string | null
          delivery_fee?: number | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_mode?: Database["public"]["Enums"]["vehicle_type"] | null
          delivery_requirements?: string | null
          delivery_selection_mode?: string
          distance_km?: number | null
          distance_source?: string | null
          estimated_minutes?: number | null
          fee_payer?: Database["public"]["Enums"]["fee_payer"]
          fee_share_paid_at?: string | null
          fees?: number
          handover_otp_expires_at?: string | null
          handover_otp_hash?: string | null
          id?: string
          inspection_agreed_at?: string | null
          inspection_buyer_agreed_at?: string | null
          inspection_ends_at?: string | null
          inspection_hours?: number
          inspection_period_enabled?: boolean
          inspection_released_early_at?: string | null
          inspection_seller_agreed_at?: string | null
          item_summary: string
          marketplace_resolution_status?: string
          platform_commission_amount?: number | null
          platform_commission_pct?: number
          ready_at?: string | null
          receipt_confirmed_at?: string | null
          receipt_method?: string | null
          risk_state?: string
          route_duration_minutes?: number | null
          selected_delivery_agent_id?: string | null
          seller_id: string
          seller_purchase_terms_accepted_at?: string | null
          seller_purchase_terms_version?: string | null
          seller_return_confirmation_at?: string | null
          settled_at?: string | null
          settlement_reason?: string | null
          shipped_at?: string | null
          special_handling_instructions?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          subtotal: number
          terms_accepted_at?: string | null
          total: number
          transporter_agreed_at?: string | null
          transporter_agreed_by_buyer?: boolean
          transporter_agreed_by_seller?: boolean
          transporter_agreement_note?: string | null
          transporter_agreement_status?: string
          transporter_mode?: string
          transporter_payer?: string | null
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          agent_id?: string | null
          buyer_acceptance_at?: string | null
          buyer_id?: string
          buyer_purchase_terms_accepted_at?: string | null
          buyer_purchase_terms_version?: string | null
          buyer_rejection_at?: string | null
          buyer_rejection_reason?: string | null
          cancelled_at?: string | null
          category?: string | null
          contract_snapshot?: Json | null
          contract_version?: number
          created_at?: string
          currency?: string
          deal_agent_id?: string | null
          delivered_at?: string | null
          delivery_agent_agreed_by_buyer?: boolean
          delivery_agent_agreed_by_seller?: boolean
          delivery_city?: string | null
          delivery_deadline?: string | null
          delivery_fee?: number | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_mode?: Database["public"]["Enums"]["vehicle_type"] | null
          delivery_requirements?: string | null
          delivery_selection_mode?: string
          distance_km?: number | null
          distance_source?: string | null
          estimated_minutes?: number | null
          fee_payer?: Database["public"]["Enums"]["fee_payer"]
          fee_share_paid_at?: string | null
          fees?: number
          handover_otp_expires_at?: string | null
          handover_otp_hash?: string | null
          id?: string
          inspection_agreed_at?: string | null
          inspection_buyer_agreed_at?: string | null
          inspection_ends_at?: string | null
          inspection_hours?: number
          inspection_period_enabled?: boolean
          inspection_released_early_at?: string | null
          inspection_seller_agreed_at?: string | null
          item_summary?: string
          marketplace_resolution_status?: string
          platform_commission_amount?: number | null
          platform_commission_pct?: number
          ready_at?: string | null
          receipt_confirmed_at?: string | null
          receipt_method?: string | null
          risk_state?: string
          route_duration_minutes?: number | null
          selected_delivery_agent_id?: string | null
          seller_id?: string
          seller_purchase_terms_accepted_at?: string | null
          seller_purchase_terms_version?: string | null
          seller_return_confirmation_at?: string | null
          settled_at?: string | null
          settlement_reason?: string | null
          shipped_at?: string | null
          special_handling_instructions?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          subtotal?: number
          terms_accepted_at?: string | null
          total?: number
          transporter_agreed_at?: string | null
          transporter_agreed_by_buyer?: boolean
          transporter_agreed_by_seller?: boolean
          transporter_agreement_note?: string | null
          transporter_agreement_status?: string
          transporter_mode?: string
          transporter_payer?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_deal_agent_id_fkey"
            columns: ["deal_agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_selected_delivery_agent_id_fkey"
            columns: ["selected_delivery_agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_webhook_events: {
        Row: {
          event_id: string
          outcome: string
          provider: string
          received_at: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          event_id: string
          outcome: string
          provider: string
          received_at?: string
          reference?: string | null
        }
        Update: {
          event_id?: string
          outcome?: string
          provider?: string
          received_at?: string
          reference?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          checkout_url: string | null
          created_at: string
          currency: string
          id: string
          order_id: string
          payee_id: string | null
          payer_id: string
          payment_model: string
          paystack_reference: string | null
          paystack_subaccount_code: string | null
          platform_commission_minor: number | null
          provider: string | null
          provider_checkout_expires_at: string | null
          provider_checkout_reference: string | null
          provider_checkout_url: string | null
          provider_environment: string | null
          provider_funded_amount: number | null
          provider_funded_at: string | null
          provider_funding_instructions_expires_at: string | null
          provider_hold_expires_at: string | null
          provider_last_status: string | null
          provider_metadata: NonNullable<Json>
          provider_name: string
          provider_reference: string | null
          provider_refunded_amount: number | null
          provider_refunded_at: string | null
          provider_released_amount: number | null
          provider_released_at: string | null
          provider_settlement_status: string
          provider_transaction_id: string | null
          provider_verified_at: string | null
          rail: Database["public"]["Enums"]["payment_rail"]
          refund_status: string
          seller_share_minor: number | null
          settled_at: string | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          checkout_url?: string | null
          created_at?: string
          currency?: string
          id?: string
          order_id: string
          payee_id?: string | null
          payer_id: string
          payment_model?: string
          paystack_reference?: string | null
          paystack_subaccount_code?: string | null
          platform_commission_minor?: number | null
          provider?: string | null
          provider_checkout_expires_at?: string | null
          provider_checkout_reference?: string | null
          provider_checkout_url?: string | null
          provider_environment?: string | null
          provider_funded_amount?: number | null
          provider_funded_at?: string | null
          provider_funding_instructions_expires_at?: string | null
          provider_hold_expires_at?: string | null
          provider_last_status?: string | null
          provider_metadata?: NonNullable<Json>
          provider_name?: string
          provider_reference?: string | null
          provider_refunded_amount?: number | null
          provider_refunded_at?: string | null
          provider_released_amount?: number | null
          provider_released_at?: string | null
          provider_settlement_status?: string
          provider_transaction_id?: string | null
          provider_verified_at?: string | null
          rail: Database["public"]["Enums"]["payment_rail"]
          refund_status?: string
          seller_share_minor?: number | null
          settled_at?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          amount?: number
          checkout_url?: string | null
          created_at?: string
          currency?: string
          id?: string
          order_id?: string
          payee_id?: string | null
          payer_id?: string
          payment_model?: string
          paystack_reference?: string | null
          paystack_subaccount_code?: string | null
          platform_commission_minor?: number | null
          provider?: string | null
          provider_checkout_expires_at?: string | null
          provider_checkout_reference?: string | null
          provider_checkout_url?: string | null
          provider_environment?: string | null
          provider_funded_amount?: number | null
          provider_funded_at?: string | null
          provider_funding_instructions_expires_at?: string | null
          provider_hold_expires_at?: string | null
          provider_last_status?: string | null
          provider_metadata?: NonNullable<Json>
          provider_name?: string
          provider_reference?: string | null
          provider_refunded_amount?: number | null
          provider_refunded_at?: string | null
          provider_released_amount?: number | null
          provider_released_at?: string | null
          provider_settlement_status?: string
          provider_transaction_id?: string | null
          provider_verified_at?: string | null
          rail?: Database["public"]["Enums"]["payment_rail"]
          refund_status?: string
          seller_share_minor?: number | null
          settled_at?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_payee_id_fkey"
            columns: ["payee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_profiles: {
        Row: {
          account_holder_name: string
          account_identifier: string
          bank_code: string | null
          bank_name: string
          country: string
          created_at: string
          currency: string
          details_changed_at: string
          id: string
          is_default: boolean
          recipient_code: string | null
          user_id: string
          verification_status: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_holder_name: string
          account_identifier: string
          bank_code?: string | null
          bank_name: string
          country: string
          created_at?: string
          currency: string
          details_changed_at?: string
          id?: string
          is_default?: boolean
          recipient_code?: string | null
          user_id: string
          verification_status?: string
          verified_at?: string | null
        }
        Update: {
          account_holder_name?: string
          account_identifier?: string
          bank_code?: string | null
          bank_name?: string
          country?: string
          created_at?: string
          currency?: string
          details_changed_at?: string
          id?: string
          is_default?: boolean
          recipient_code?: string | null
          user_id?: string
          verification_status?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payout_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_commission_configs: {
        Row: {
          commission_pct: number
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          note: string | null
        }
        ComputedFields: never
        Insert: {
          commission_pct: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
        }
        Update: {
          commission_pct?: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_commission_configs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_roles: {
        Row: {
          created_at: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          country: string | null
          created_at: string
          display_name: string
          email: string | null
          id: string
          is_platform_admin: boolean
          phone: string | null
          role: Database["public"]["Enums"]["user_role"]
          updated_at: string
          username: string | null
          verification_status: Database["public"]["Enums"]["verification_status"]
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          display_name: string
          email?: string | null
          id: string
          is_platform_admin?: boolean
          phone?: string | null
          role: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          username?: string | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Update: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          display_name?: string
          email?: string | null
          id?: string
          is_platform_admin?: boolean
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          username?: string | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          failure_count: number
          id: string
          last_success_at: string | null
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh?: string
          user_agent?: string | null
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
      rate_limit_events: {
        Row: {
          at: string
          bucket: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          bucket: string
          id?: never
          user_id: string
        }
        Update: {
          at?: string
          bucket?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      receipts: {
        Row: {
          currency: string
          email_attempts: number
          emailed_at: string | null
          fee_waiver: string | null
          id: string
          issued_at: string
          last_email_error: string | null
          lines: NonNullable<Json>
          order_id: string | null
          receipt_no: string
          role: string
          sourcing_request_id: string | null
          total_minor: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          currency: string
          email_attempts?: number
          emailed_at?: string | null
          fee_waiver?: string | null
          id?: string
          issued_at?: string
          last_email_error?: string | null
          lines: NonNullable<Json>
          order_id?: string | null
          receipt_no: string
          role: string
          sourcing_request_id?: string | null
          total_minor: number
          user_id: string
        }
        Update: {
          currency?: string
          email_attempts?: number
          emailed_at?: string | null
          fee_waiver?: string | null
          id?: string
          issued_at?: string
          last_email_error?: string | null
          lines?: NonNullable<Json>
          order_id?: string | null
          receipt_no?: string
          role?: string
          sourcing_request_id?: string | null
          total_minor?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_sourcing_request_id_fkey"
            columns: ["sourcing_request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliation_runs: {
        Row: {
          currency: string
          drift_minor: number | null
          findings: NonNullable<Json>
          held_minor: number
          id: string
          provider_minor: number | null
          run_at: string
          severity: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          currency: string
          drift_minor?: number | null
          findings?: NonNullable<Json>
          held_minor: number
          id?: string
          provider_minor?: number | null
          run_at?: string
          severity: string
          snapshot: NonNullable<Json>
        }
        Update: {
          currency?: string
          drift_minor?: number | null
          findings?: NonNullable<Json>
          held_minor?: number
          id?: string
          provider_minor?: number | null
          run_at?: string
          severity?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: []
      }
      route_deviation_alerts: {
        Row: {
          created_at: string
          distance_m: number | null
          id: string
          kind: string
          note: string | null
          resolved_at: string | null
          resolved_by: string | null
          shipment_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          distance_m?: number | null
          id?: string
          kind: string
          note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          shipment_id: string
          status?: string
        }
        Update: {
          created_at?: string
          distance_m?: number | null
          id?: string
          kind?: string
          note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          shipment_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_deviation_alerts_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_deviation_alerts_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_jobs: {
        Row: {
          attempts: number
          created_at: string
          id: string
          idempotency_key: string
          job_type: string
          last_error: string | null
          payload: NonNullable<Json>
          run_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          id?: string
          idempotency_key: string
          job_type: string
          last_error?: string | null
          payload?: NonNullable<Json>
          run_at: string
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          job_type?: string
          last_error?: string | null
          payload?: NonNullable<Json>
          run_at?: string
          status?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          id: string
          notified_at: string | null
          severity: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          notified_at?: string | null
          severity: string
          type: string
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          notified_at?: string | null
          severity?: string
          type?: string
        }
        Relationships: []
      }
      seller_profiles: {
        Row: {
          business_name: string
          categories: string[]
          country: string | null
          created_at: string
          description: string | null
          lead_time_days: number
          marketplace_onboarding_status: string
          marketplace_terms_accepted_at: string | null
          marketplace_terms_version: string | null
          offerings: string[]
          on_time_rate: number
          paystack_subaccount_code: string | null
          paystack_subaccount_verified_at: string | null
          pickup_city: string | null
          pickup_latitude: number | null
          pickup_longitude: number | null
          trust_score: number
          updated_at: string
          user_id: string
          verification_status: Database["public"]["Enums"]["verification_status"]
        }
        ComputedFields: never
        Insert: {
          business_name: string
          categories?: string[]
          country?: string | null
          created_at?: string
          description?: string | null
          lead_time_days?: number
          marketplace_onboarding_status?: string
          marketplace_terms_accepted_at?: string | null
          marketplace_terms_version?: string | null
          offerings?: string[]
          on_time_rate?: number
          paystack_subaccount_code?: string | null
          paystack_subaccount_verified_at?: string | null
          pickup_city?: string | null
          pickup_latitude?: number | null
          pickup_longitude?: number | null
          trust_score?: number
          updated_at?: string
          user_id: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Update: {
          business_name?: string
          categories?: string[]
          country?: string | null
          created_at?: string
          description?: string | null
          lead_time_days?: number
          marketplace_onboarding_status?: string
          marketplace_terms_accepted_at?: string | null
          marketplace_terms_version?: string | null
          offerings?: string[]
          on_time_rate?: number
          paystack_subaccount_code?: string | null
          paystack_subaccount_verified_at?: string | null
          pickup_city?: string | null
          pickup_latitude?: number | null
          pickup_longitude?: number | null
          trust_score?: number
          updated_at?: string
          user_id?: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Relationships: [
          {
            foreignKeyName: "seller_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sensitive_access_log: {
        Row: {
          action: string
          actor_id: string
          created_at: string
          dispute_id: string | null
          id: string
          purpose: string
          subject_id: string | null
          subject_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          created_at?: string
          dispute_id?: string | null
          id?: string
          purpose: string
          subject_id?: string | null
          subject_type: string
        }
        Update: {
          action?: string
          actor_id?: string
          created_at?: string
          dispute_id?: string | null
          id?: string
          purpose?: string
          subject_id?: string | null
          subject_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "sensitive_access_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      settlement_lines: {
        Row: {
          amount_minor: number
          id: string
          payee_id: string | null
          role: string
          settlement_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          id?: string
          payee_id?: string | null
          role: string
          settlement_id: string
        }
        Update: {
          amount_minor?: number
          id?: string
          payee_id?: string | null
          role?: string
          settlement_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "settlement_lines_payee_id_fkey"
            columns: ["payee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settlement_lines_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      settlements: {
        Row: {
          created_at: string
          currency: string
          escrow_minor: number
          id: string
          order_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency: string
          escrow_minor: number
          id?: string
          order_id: string
          reason: string
        }
        Update: {
          created_at?: string
          currency?: string
          escrow_minor?: number
          id?: string
          order_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "settlements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "settlements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settlements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shipment_events: {
        Row: {
          actor_id: string | null
          created_at: string
          detail: NonNullable<Json>
          id: string
          kind: string
          shipment_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          kind: string
          shipment_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          kind?: string
          shipment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipment_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipment_events_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      shipments: {
        Row: {
          created_at: string
          dest_lat: number | null
          dest_lng: number | null
          ended_at: string | null
          id: string
          last_point_at: string | null
          order_id: string
          origin_lat: number | null
          origin_lng: number | null
          planned_route: Json | null
          started_at: string | null
          status: string
          transporter_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dest_lat?: number | null
          dest_lng?: number | null
          ended_at?: string | null
          id?: string
          last_point_at?: string | null
          order_id: string
          origin_lat?: number | null
          origin_lng?: number | null
          planned_route?: Json | null
          started_at?: string | null
          status?: string
          transporter_id: string
        }
        Update: {
          created_at?: string
          dest_lat?: number | null
          dest_lng?: number | null
          ended_at?: string | null
          id?: string
          last_point_at?: string | null
          order_id?: string
          origin_lat?: number | null
          origin_lng?: number | null
          planned_route?: Json | null
          started_at?: string | null
          status?: string
          transporter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "shipments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipments_transporter_id_fkey"
            columns: ["transporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcer_dispatch_weight_configs: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          note: string | null
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
          weights: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          note?: string | null
          weights?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "sourcer_dispatch_weight_configs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcer_profiles: {
        Row: {
          application_note: string | null
          categories: string[]
          created_at: string
          delivery_coordination: boolean
          display_name: string
          handling: string[]
          is_available: boolean
          languages: string[]
          notification_channels: string[]
          offerings: string[]
          reviewed_at: string | null
          reviewed_by: string | null
          submitted_at: string | null
          updated_at: string
          user_id: string
          verification_note: string | null
          verification_status: Database["public"]["Enums"]["verification_status"]
        }
        ComputedFields: never
        Insert: {
          application_note?: string | null
          categories?: string[]
          created_at?: string
          delivery_coordination?: boolean
          display_name: string
          handling?: string[]
          is_available?: boolean
          languages?: string[]
          notification_channels?: string[]
          offerings?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          submitted_at?: string | null
          updated_at?: string
          user_id: string
          verification_note?: string | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Update: {
          application_note?: string | null
          categories?: string[]
          created_at?: string
          delivery_coordination?: boolean
          display_name?: string
          handling?: string[]
          is_available?: boolean
          languages?: string[]
          notification_channels?: string[]
          offerings?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          submitted_at?: string | null
          updated_at?: string
          user_id?: string
          verification_note?: string | null
          verification_status?: Database["public"]["Enums"]["verification_status"]
        }
        Relationships: [
          {
            foreignKeyName: "sourcer_profiles_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcer_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcer_service_areas: {
        Row: {
          city: string | null
          country: string
          id: string
          lga: string | null
          market_id: string | null
          service_radius_km: number | null
          sourcer_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country: string
          id?: string
          lga?: string | null
          market_id?: string | null
          service_radius_km?: number | null
          sourcer_id: string
          state: string
        }
        Update: {
          city?: string | null
          country?: string
          id?: string
          lga?: string | null
          market_id?: string | null
          service_radius_km?: number | null
          sourcer_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcer_service_areas_market_id_fkey"
            columns: ["market_id"]
            isOneToOne: false
            referencedRelation: "markets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcer_service_areas_sourcer_id_fkey"
            columns: ["sourcer_id"]
            isOneToOne: false
            referencedRelation: "sourcer_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      sourcing_events: {
        Row: {
          actor_id: string | null
          created_at: string
          from_status: string | null
          id: string
          metadata: NonNullable<Json>
          reason: string | null
          request_id: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reason?: string | null
          request_id: string
          to_status: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reason?: string | null
          request_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_events_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_items: {
        Row: {
          attributes: NonNullable<Json>
          description: string
          id: string
          quantity: number
          request_id: string
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          description: string
          id?: string
          quantity: number
          request_id: string
          unit?: string | null
        }
        Update: {
          attributes?: NonNullable<Json>
          description?: string
          id?: string
          quantity?: number
          request_id?: string
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_items_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_message_reads: {
        Row: {
          message_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          message_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          message_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_message_reads_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "sourcing_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_message_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          request_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          request_id: string
          sender_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          request_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_messages_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_offers: {
        Row: {
          expected_fee_minor: number | null
          expires_at: string | null
          id: string
          offered_at: string | null
          rank: number
          reject_reason: string | null
          request_id: string
          responded_at: string | null
          score: number
          score_breakdown: NonNullable<Json>
          sourcer_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          expected_fee_minor?: number | null
          expires_at?: string | null
          id?: string
          offered_at?: string | null
          rank: number
          reject_reason?: string | null
          request_id: string
          responded_at?: string | null
          score: number
          score_breakdown?: NonNullable<Json>
          sourcer_id: string
          status?: string
        }
        Update: {
          expected_fee_minor?: number | null
          expires_at?: string | null
          id?: string
          offered_at?: string | null
          rank?: number
          reject_reason?: string | null
          request_id?: string
          responded_at?: string | null
          score?: number
          score_breakdown?: NonNullable<Json>
          sourcer_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_offers_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_offers_sourcer_id_fkey"
            columns: ["sourcer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_quote_responses: {
        Row: {
          created_at: string
          decision: string
          id: string
          quote_id: string
          responder_id: string
          snapshot: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision: string
          id?: string
          quote_id: string
          responder_id: string
          snapshot?: Json | null
        }
        Update: {
          created_at?: string
          decision?: string
          id?: string
          quote_id?: string
          responder_id?: string
          snapshot?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_quote_responses_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "sourcing_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_quote_responses_responder_id_fkey"
            columns: ["responder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_provider_payments: {
        Row: {
          amount_minor: number
          created_at: string
          currency: string
          id: string
          payee_id: string | null
          payee_role: string
          payer_id: string
          provider_checkout_session_id: string | null
          provider_checkout_url: string | null
          provider_environment: string
          provider_funded_minor: number
          provider_last_status: string | null
          provider_metadata: NonNullable<Json>
          provider_name: string
          provider_party_id: string
          provider_payout_account_id: string
          provider_refunded_minor: number
          provider_released_minor: number
          provider_settlement_status: string
          provider_transaction_id: string | null
          quote_id: string
          refund_status: string
          request_id: string
          settled_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          currency?: string
          id?: string
          payee_id?: string | null
          payee_role: string
          payer_id: string
          provider_checkout_session_id?: string | null
          provider_checkout_url?: string | null
          provider_environment?: string
          provider_funded_minor?: number
          provider_last_status?: string | null
          provider_metadata?: NonNullable<Json>
          provider_name?: string
          provider_party_id: string
          provider_payout_account_id: string
          provider_refunded_minor?: number
          provider_released_minor?: number
          provider_settlement_status?: string
          provider_transaction_id?: string | null
          quote_id: string
          refund_status?: string
          request_id: string
          settled_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          currency?: string
          id?: string
          payee_id?: string | null
          payee_role?: string
          payer_id?: string
          provider_checkout_session_id?: string | null
          provider_checkout_url?: string | null
          provider_environment?: string
          provider_funded_minor?: number
          provider_last_status?: string | null
          provider_metadata?: NonNullable<Json>
          provider_name?: string
          provider_party_id?: string
          provider_payout_account_id?: string
          provider_refunded_minor?: number
          provider_released_minor?: number
          provider_settlement_status?: string
          provider_transaction_id?: string | null
          quote_id?: string
          refund_status?: string
          request_id?: string
          settled_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_provider_payments_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_provider_payments_payee_id_fkey"
            columns: ["payee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_provider_payments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_provider_payments_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "sourcing_quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_quotes: {
        Row: {
          charges_minor: number
          created_at: string
          delivery_fee_minor: number
          delivery_terms: string | null
          expires_at: string | null
          goods_cost_minor: number
          id: string
          parent_quote_id: string | null
          platform_fee_minor: number
          proposed_by: string
          proposer_role: string
          quality_terms: string | null
          quantity: number | null
          request_id: string
          seller_terms: string | null
          sourcer_fee_minor: number
          version: number
        }
        ComputedFields: never
        Insert: {
          charges_minor?: number
          created_at?: string
          delivery_fee_minor?: number
          delivery_terms?: string | null
          expires_at?: string | null
          goods_cost_minor: number
          id?: string
          parent_quote_id?: string | null
          platform_fee_minor?: number
          proposed_by: string
          proposer_role: string
          quality_terms?: string | null
          quantity?: number | null
          request_id: string
          seller_terms?: string | null
          sourcer_fee_minor: number
          version: number
        }
        Update: {
          charges_minor?: number
          created_at?: string
          delivery_fee_minor?: number
          delivery_terms?: string | null
          expires_at?: string | null
          goods_cost_minor?: number
          id?: string
          parent_quote_id?: string | null
          platform_fee_minor?: number
          proposed_by?: string
          proposer_role?: string
          quality_terms?: string | null
          quantity?: number | null
          request_id?: string
          seller_terms?: string | null
          sourcer_fee_minor?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_quotes_parent_quote_id_fkey"
            columns: ["parent_quote_id"]
            isOneToOne: false
            referencedRelation: "sourcing_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_quotes_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_quotes_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_quotes: {
        Row: {
          charges_minor: number
          created_at: string
          delivery_fee_minor: number
          delivery_terms: string | null
          expires_at: string | null
          goods_cost_minor: number
          id: string
          parent_quote_id: string | null
          platform_fee_minor: number
          proposed_by: string
          proposer_role: string
          quality_terms: string | null
          quantity: number | null
          request_id: string
          seller_terms: string | null
          sourcer_fee_minor: number
          version: number
        }
        ComputedFields: never
        Insert: {
          charges_minor?: number
          created_at?: string
          delivery_fee_minor?: number
          delivery_terms?: string | null
          expires_at?: string | null
          goods_cost_minor: number
          id?: string
          parent_quote_id?: string | null
          platform_fee_minor?: number
          proposed_by: string
          proposer_role: string
          quality_terms?: string | null
          quantity?: number | null
          request_id: string
          seller_terms?: string | null
          sourcer_fee_minor: number
          version: number
        }
        Update: {
          charges_minor?: number
          created_at?: string
          delivery_fee_minor?: number
          delivery_terms?: string | null
          expires_at?: string | null
          goods_cost_minor?: number
          id?: string
          parent_quote_id?: string | null
          platform_fee_minor?: number
          proposed_by?: string
          proposer_role?: string
          quality_terms?: string | null
          quantity?: number | null
          request_id?: string
          seller_terms?: string | null
          sourcer_fee_minor?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_quotes_parent_quote_id_fkey"
            columns: ["parent_quote_id"]
            isOneToOne: false
            referencedRelation: "sourcing_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_quotes_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_quotes_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_requests: {
        Row: {
          actual_goods_minor: number | null
          attributes: NonNullable<Json>
          bargaining_mode: string
          budget_minor: number | null
          category: string
          city: string | null
          client_id: string
          client_role: string
          communication_preference: string
          country: string
          created_at: string
          currency: string
          custom_attributes: NonNullable<Json>
          delivered_at: string | null
          delivery_destination: NonNullable<Json>
          delivery_order_id: string | null
          description: string
          escrow_minor: number | null
          id: string
          inspection_period_enabled: boolean
          instructions: string | null
          lga: string | null
          location_lat: number | null
          location_lng: number | null
          location_text: string | null
          market_auto_resolved: boolean
          market_id: string | null
          max_budget_minor: number | null
          notes: string | null
          preferred_market_text: string | null
          preferred_sourcer_id: string | null
          product_type: string
          provider_funded_at: string | null
          provider_funded_minor: number
          provider_refunded_at: string | null
          purchased_at: string | null
          quantity: number
          quoted_delivery_fee_minor: number | null
          quoted_goods_minor: number | null
          quoted_platform_fee_minor: number | null
          quoted_sourcer_fee_minor: number | null
          receipt_confirmed_at: string | null
          required_by: string | null
          reserved_minor: number
          sourcer_id: string | null
          state: string | null
          status: string
          transporter_id: string | null
          unit: string | null
          updated_at: string
          verification_requirements: string[]
        }
        ComputedFields: never
        Insert: {
          actual_goods_minor?: number | null
          attributes?: NonNullable<Json>
          bargaining_mode?: string
          budget_minor?: number | null
          category: string
          city?: string | null
          client_id: string
          client_role: string
          communication_preference?: string
          country: string
          created_at?: string
          currency: string
          custom_attributes?: NonNullable<Json>
          delivered_at?: string | null
          delivery_destination?: NonNullable<Json>
          delivery_order_id?: string | null
          description: string
          escrow_minor?: number | null
          id?: string
          inspection_period_enabled?: boolean
          instructions?: string | null
          lga?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_text?: string | null
          market_auto_resolved?: boolean
          market_id?: string | null
          max_budget_minor?: number | null
          notes?: string | null
          preferred_market_text?: string | null
          preferred_sourcer_id?: string | null
          product_type: string
          provider_funded_at?: string | null
          provider_funded_minor?: number
          provider_refunded_at?: string | null
          purchased_at?: string | null
          quantity: number
          quoted_delivery_fee_minor?: number | null
          quoted_goods_minor?: number | null
          quoted_platform_fee_minor?: number | null
          quoted_sourcer_fee_minor?: number | null
          receipt_confirmed_at?: string | null
          required_by?: string | null
          reserved_minor?: number
          sourcer_id?: string | null
          state?: string | null
          status?: string
          transporter_id?: string | null
          unit?: string | null
          updated_at?: string
          verification_requirements?: string[]
        }
        Update: {
          actual_goods_minor?: number | null
          attributes?: NonNullable<Json>
          bargaining_mode?: string
          budget_minor?: number | null
          category?: string
          city?: string | null
          client_id?: string
          client_role?: string
          communication_preference?: string
          country?: string
          created_at?: string
          currency?: string
          custom_attributes?: NonNullable<Json>
          delivered_at?: string | null
          delivery_destination?: NonNullable<Json>
          delivery_order_id?: string | null
          description?: string
          escrow_minor?: number | null
          id?: string
          inspection_period_enabled?: boolean
          instructions?: string | null
          lga?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_text?: string | null
          market_auto_resolved?: boolean
          market_id?: string | null
          max_budget_minor?: number | null
          notes?: string | null
          preferred_market_text?: string | null
          preferred_sourcer_id?: string | null
          product_type?: string
          provider_funded_at?: string | null
          provider_funded_minor?: number
          provider_refunded_at?: string | null
          purchased_at?: string | null
          quantity?: number
          quoted_delivery_fee_minor?: number | null
          quoted_goods_minor?: number | null
          quoted_platform_fee_minor?: number | null
          quoted_sourcer_fee_minor?: number | null
          receipt_confirmed_at?: string | null
          required_by?: string | null
          reserved_minor?: number
          sourcer_id?: string | null
          state?: string | null
          status?: string
          transporter_id?: string | null
          unit?: string | null
          updated_at?: string
          verification_requirements?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_requests_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_delivery_order_id_fkey"
            columns: ["delivery_order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "sourcing_requests_delivery_order_id_fkey"
            columns: ["delivery_order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_delivery_order_id_fkey"
            columns: ["delivery_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_market_id_fkey"
            columns: ["market_id"]
            isOneToOne: false
            referencedRelation: "markets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_preferred_sourcer_id_fkey"
            columns: ["preferred_sourcer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_sourcer_id_fkey"
            columns: ["sourcer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_requests_transporter_id_fkey"
            columns: ["transporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sourcing_verifications: {
        Row: {
          acknowledged_at: string | null
          client_ack: string
          client_id: string
          client_note: string | null
          created_at: string
          evidence: NonNullable<Json>
          id: string
          notes: string | null
          outcome: string
          request_id: string
          sourcer_id: string
          target_item: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          client_ack?: string
          client_id: string
          client_note?: string | null
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          notes?: string | null
          outcome?: string
          request_id: string
          sourcer_id: string
          target_item: string
        }
        Update: {
          acknowledged_at?: string | null
          client_ack?: string
          client_id?: string
          client_note?: string | null
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          notes?: string | null
          outcome?: string
          request_id?: string
          sourcer_id?: string
          target_item?: string
        }
        Relationships: [
          {
            foreignKeyName: "sourcing_verifications_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_verifications_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "sourcing_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sourcing_verifications_sourcer_id_fkey"
            columns: ["sourcer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_members: {
        Row: {
          active: boolean
          granted_at: string
          granted_by: string | null
          note: string | null
          roles: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          granted_at?: string
          granted_by?: string | null
          note?: string | null
          roles?: string[]
          user_id: string
        }
        Update: {
          active?: boolean
          granted_at?: string
          granted_by?: string | null
          note?: string | null
          roles?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_members_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_events: {
        Row: {
          actor_id: string | null
          created_at: string
          detail: NonNullable<Json>
          from_status: string | null
          id: string
          kind: string
          ticket_id: string
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          from_status?: string | null
          id?: string
          kind: string
          ticket_id: string
          to_status?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          from_status?: string | null
          id?: string
          kind?: string
          ticket_id?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          attachments: NonNullable<Json>
          author_id: string | null
          author_kind: string
          body: string
          created_at: string
          id: string
          ticket_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          author_kind: string
          body: string
          created_at?: string
          id?: string
          ticket_id: string
          visibility?: string
        }
        Update: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          author_kind?: string
          body?: string
          created_at?: string
          id?: string
          ticket_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          category: string
          closed_at: string | null
          created_at: string
          escalated_at: string | null
          first_response_at: string | null
          id: string
          priority: string
          ref: string
          related_id: string | null
          related_type: string | null
          reopened_count: number
          resolution_summary: string | null
          resolved_at: string | null
          sla_due_at: string
          status: string
          subcategory: string | null
          subject: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category: string
          closed_at?: string | null
          created_at?: string
          escalated_at?: string | null
          first_response_at?: string | null
          id?: string
          priority?: string
          ref?: string
          related_id?: string | null
          related_type?: string | null
          reopened_count?: number
          resolution_summary?: string | null
          resolved_at?: string | null
          sla_due_at: string
          status?: string
          subcategory?: string | null
          subject: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_to?: string | null
          category?: string
          closed_at?: string | null
          created_at?: string
          escalated_at?: string | null
          first_response_at?: string | null
          id?: string
          priority?: string
          ref?: string
          related_id?: string | null
          related_type?: string | null
          reopened_count?: number
          resolution_summary?: string | null
          resolved_at?: string | null
          sla_due_at?: string
          status?: string
          subcategory?: string | null
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      topup_intents: {
        Row: {
          amount_minor: number
          created_at: string
          credited_at: string | null
          currency: string
          id: string
          provider: string
          reference: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          credited_at?: string | null
          currency: string
          id?: string
          provider?: string
          reference: string
          status?: string
          user_id: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          credited_at?: string | null
          currency?: string
          id?: string
          provider?: string
          reference?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topup_intents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_points: {
        Row: {
          accuracy_m: number | null
          id: number
          lat: number
          lng: number
          off_route_m: number | null
          received_at: string
          recorded_at: string
          shipment_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          id?: never
          lat: number
          lng: number
          off_route_m?: number | null
          received_at?: string
          recorded_at: string
          shipment_id: string
        }
        Update: {
          accuracy_m?: number | null
          id?: never
          lat?: number
          lng?: number
          off_route_m?: number | null
          received_at?: string
          recorded_at?: string
          shipment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracking_points_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      transporter_vehicles: {
        Row: {
          capacity_kg: number | null
          created_at: string
          id: string
          owner_id: string
          ownership: string
          plate: string
          status: string
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          capacity_kg?: number | null
          created_at?: string
          id?: string
          owner_id: string
          ownership: string
          plate: string
          status?: string
          vehicle_type: string
        }
        Update: {
          capacity_kg?: number | null
          created_at?: string
          id?: string
          owner_id?: string
          ownership?: string
          plate?: string
          status?: string
          vehicle_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "transporter_vehicles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_risk_flags: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string
          resolved_at: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note: string
          resolved_at?: string | null
          source?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string
          resolved_at?: string | null
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_risk_flags_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_risk_flags_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      verification_case_events: {
        Row: {
          actor_id: string | null
          case_id: string
          created_at: string
          detail: NonNullable<Json>
          id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          case_id: string
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          kind: string
        }
        Update: {
          actor_id?: string | null
          case_id?: string
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_case_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_case_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_cases: {
        Row: {
          consent_at: string | null
          consent_version: string | null
          country: string
          created_at: string
          decided_at: string | null
          decision_note: string | null
          escalated: boolean
          id: string
          provider: string | null
          provider_job_ref: string | null
          ref: string
          rejection_reason: string | null
          reviewer_id: string | null
          risk_level: string
          role: string
          stage: string
          subject_type: string
          submitted_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consent_at?: string | null
          consent_version?: string | null
          country: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          escalated?: boolean
          id?: string
          provider?: string | null
          provider_job_ref?: string | null
          ref?: string
          rejection_reason?: string | null
          reviewer_id?: string | null
          risk_level?: string
          role: string
          stage?: string
          subject_type?: string
          submitted_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          consent_at?: string | null
          consent_version?: string | null
          country?: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          escalated?: boolean
          id?: string
          provider?: string | null
          provider_job_ref?: string | null
          ref?: string
          rejection_reason?: string | null
          reviewer_id?: string | null
          risk_level?: string
          role?: string
          stage?: string
          subject_type?: string
          submitted_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_cases_country_fkey"
            columns: ["country"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["iso2"]
          },
          {
            foreignKeyName: "verification_cases_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_cases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_checks: {
        Row: {
          case_id: string
          check_type: string
          completed_at: string | null
          created_at: string
          decided_by: string | null
          expires_at: string | null
          id: string
          provider: string | null
          provider_ref: string | null
          result_summary: NonNullable<Json>
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          check_type: string
          completed_at?: string | null
          created_at?: string
          decided_by?: string | null
          expires_at?: string | null
          id?: string
          provider?: string | null
          provider_ref?: string | null
          result_summary?: NonNullable<Json>
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          case_id?: string
          check_type?: string
          completed_at?: string | null
          created_at?: string
          decided_by?: string | null
          expires_at?: string | null
          id?: string
          provider?: string | null
          provider_ref?: string | null
          result_summary?: NonNullable<Json>
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_checks_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_checks_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_documents: {
        Row: {
          case_id: string
          doc_type: string
          expires_at: string | null
          id: string
          issued_at: string | null
          rejected_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          storage_path: string
          uploaded_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          doc_type: string
          expires_at?: string | null
          id?: string
          issued_at?: string | null
          rejected_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          storage_path: string
          uploaded_at?: string
          user_id: string
        }
        Update: {
          case_id?: string
          doc_type?: string
          expires_at?: string | null
          id?: string
          issued_at?: string | null
          rejected_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          storage_path?: string
          uploaded_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_documents_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "verification_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_documents_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_documents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verification_policies: {
        Row: {
          capabilities: NonNullable<Json>
          consent_version: string
          country: string
          document_types: NonNullable<Json>
          enabled: boolean
          id: string
          required_checks: NonNullable<Json>
          retention_days: number
          review_notes: string | null
          role: string
          subject_type: string
        }
        ComputedFields: never
        Insert: {
          capabilities: NonNullable<Json>
          consent_version?: string
          country: string
          document_types?: NonNullable<Json>
          enabled?: boolean
          id?: string
          required_checks: NonNullable<Json>
          retention_days?: number
          review_notes?: string | null
          role: string
          subject_type: string
        }
        Update: {
          capabilities?: NonNullable<Json>
          consent_version?: string
          country?: string
          document_types?: NonNullable<Json>
          enabled?: boolean
          id?: string
          required_checks?: NonNullable<Json>
          retention_days?: number
          review_notes?: string | null
          role?: string
          subject_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_policies_country_fkey"
            columns: ["country"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["iso2"]
          },
        ]
      }
      verification_provider_events: {
        Row: {
          event_id: string
          id: string
          outcome: string
          payload_hash: string
          provider: string
          received_at: string
          signature_valid: boolean
        }
        ComputedFields: never
        Insert: {
          event_id: string
          id?: string
          outcome: string
          payload_hash: string
          provider: string
          received_at?: string
          signature_valid: boolean
        }
        Update: {
          event_id?: string
          id?: string
          outcome?: string
          payload_hash?: string
          provider?: string
          received_at?: string
          signature_valid?: boolean
        }
        Relationships: []
      }
      virtual_accounts: {
        Row: {
          account_name: string | null
          account_number: string | null
          bank_name: string | null
          bank_slug: string | null
          consent_at: string | null
          consent_version: string | null
          country: string
          created_at: string
          currency: string
          failure_reason: string | null
          id: string
          provider: string
          provider_account_id: string | null
          provider_customer_code: string | null
          provider_ref: string | null
          requested_at: string | null
          status: string
          updated_at: string
          user_id: string
          validation_status: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          bank_name?: string | null
          bank_slug?: string | null
          consent_at?: string | null
          consent_version?: string | null
          country: string
          created_at?: string
          currency: string
          failure_reason?: string | null
          id?: string
          provider: string
          provider_account_id?: string | null
          provider_customer_code?: string | null
          provider_ref?: string | null
          requested_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
          validation_status?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          bank_name?: string | null
          bank_slug?: string | null
          consent_at?: string | null
          consent_version?: string | null
          country?: string
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          provider?: string
          provider_account_id?: string | null
          provider_customer_code?: string | null
          provider_ref?: string | null
          requested_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          validation_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "virtual_accounts_country_fkey"
            columns: ["country"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["iso2"]
          },
          {
            foreignKeyName: "virtual_accounts_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "virtual_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_deposits: {
        Row: {
          amount_minor: number
          created_at: string
          credited_at: string | null
          currency: string
          decided_by: string | null
          hold_reason: string | null
          id: string
          payer_name: string | null
          provider: string
          provider_ref: string
          source: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          credited_at?: string | null
          currency: string
          decided_by?: string | null
          hold_reason?: string | null
          id?: string
          payer_name?: string | null
          provider: string
          provider_ref: string
          source: string
          status: string
          user_id: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          credited_at?: string | null
          currency?: string
          decided_by?: string | null
          hold_reason?: string | null
          id?: string
          payer_name?: string | null
          provider?: string
          provider_ref?: string
          source?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_deposits_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_deposits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_reservations: {
        Row: {
          amount_minor: number
          closed_at: string | null
          created_at: string
          currency: string
          funded_at: string | null
          id: string
          provider_payment_count: number
          provider_reference: string | null
          purpose: string
          reservation_source: string
          sourcing_request_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          closed_at?: string | null
          created_at?: string
          currency: string
          funded_at?: string | null
          id?: string
          provider_payment_count?: number
          provider_reference?: string | null
          purpose: string
          reservation_source?: string
          sourcing_request_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount_minor?: number
          closed_at?: string | null
          created_at?: string
          currency?: string
          funded_at?: string | null
          id?: string
          provider_payment_count?: number
          provider_reference?: string | null
          purpose?: string
          reservation_source?: string
          sourcing_request_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          created_at: string
          error_message: string | null
          event_type: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          processing_status: string
          provider: string
          provider_event_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          event_type: string
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider: string
          provider_event_id: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          event_type?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_status?: string
          provider?: string
          provider_event_id?: string
        }
        Relationships: []
      }
      withdrawal_requests: {
        Row: {
          amount_minor: number
          completed_at: string | null
          currency: string
          failure_reason: string | null
          id: string
          idempotency_key: string
          payout_profile_id: string
          processed_at: string | null
          provider_ref: string | null
          provider_status: string | null
          requested_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          completed_at?: string | null
          currency: string
          failure_reason?: string | null
          id?: string
          idempotency_key: string
          payout_profile_id: string
          processed_at?: string | null
          provider_ref?: string | null
          provider_status?: string | null
          requested_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_minor?: number
          completed_at?: string | null
          currency?: string
          failure_reason?: string | null
          id?: string
          idempotency_key?: string
          payout_profile_id?: string
          processed_at?: string | null
          provider_ref?: string | null
          provider_status?: string | null
          requested_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "withdrawal_requests_payout_profile_id_fkey"
            columns: ["payout_profile_id"]
            isOneToOne: false
            referencedRelation: "payout_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "withdrawal_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      worker_performance_metrics: {
        Row: {
          accepted: number
          avg_completion_minutes: number | null
          avg_response_minutes: number | null
          cancelled_after_accept: number
          completed: number
          disputes: number
          expired: number
          failed: number
          kind: string
          last_failure_at: string | null
          offered: number
          rating: number | null
          rejected: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted?: number
          avg_completion_minutes?: number | null
          avg_response_minutes?: number | null
          cancelled_after_accept?: number
          completed?: number
          disputes?: number
          expired?: number
          failed?: number
          kind: string
          last_failure_at?: string | null
          offered?: number
          rating?: number | null
          rejected?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          accepted?: number
          avg_completion_minutes?: number | null
          avg_response_minutes?: number | null
          cancelled_after_accept?: number
          completed?: number
          disputes?: number
          expired?: number
          failed?: number
          kind?: string
          last_failure_at?: string | null
          offered?: number
          rating?: number | null
          rejected?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "worker_performance_metrics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      deal_summaries: {
        Row: {
          agent_id: string | null
          buyer_id: string | null
          buyer_name: string | null
          commission_amount: number | null
          commission_pct: number | null
          completed_at: string | null
          created_at: string | null
          currency: string | null
          estimated_value: number | null
          id: string | null
          order_id: string | null
          seller_id: string | null
          seller_name: string | null
          status: Database["public"]["Enums"]["deal_status"] | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "deals_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_offer_details: {
        Row: {
          agent_id: string | null
          delivery_city: string | null
          delivery_fee: number | null
          distance_km: number | null
          estimated_minutes: number | null
          expires_at: string | null
          item_summary: string | null
          offer_status: Database["public"]["Enums"]["match_status"] | null
          offered_at: string | null
          order_id: string | null
          pickup_city: string | null
          rank: number | null
          score: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "delivery_matches_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_extras"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_matches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_extras: {
        Row: {
          delivery_latitude: number | null
          delivery_longitude: number | null
          delivery_requirements: string | null
          handover: Json | null
          order_id: string | null
          quantity: number | null
          receipt: Json | null
          special_handling: string | null
        }
        ComputedFields: never
        Insert: {
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_requirements?: string | null
          handover?: never
          order_id?: string | null
          quantity?: never
          receipt?: never
          special_handling?: string | null
        }
        Update: {
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          delivery_requirements?: string | null
          handover?: never
          order_id?: string | null
          quantity?: never
          receipt?: never
          special_handling?: string | null
        }
        Relationships: []
      }
      order_summaries: {
        Row: {
          accepted_at: string | null
          agent_id: string | null
          buyer_id: string | null
          buyer_name: string | null
          cancelled_at: string | null
          contract_snapshot: Json | null
          contract_version: number | null
          created_at: string | null
          currency: string | null
          deal_agent_id: string | null
          delivered_at: string | null
          delivery_agent_agreed_by_buyer: boolean | null
          delivery_agent_agreed_by_seller: boolean | null
          delivery_city: string | null
          delivery_deadline: string | null
          delivery_fee: number | null
          delivery_latitude: number | null
          delivery_longitude: number | null
          delivery_mode: Database["public"]["Enums"]["vehicle_type"] | null
          delivery_requirements: string | null
          delivery_selection_mode: string | null
          distance_km: number | null
          distance_source: string | null
          estimated_minutes: number | null
          fee_payer: Database["public"]["Enums"]["fee_payer"] | null
          fee_share_paid_at: string | null
          fees: number | null
          handover_otp_expires_at: string | null
          handover_otp_hash: string | null
          id: string | null
          inspection_agreed_at: string | null
          inspection_buyer_agreed_at: string | null
          inspection_ends_at: string | null
          inspection_hours: number | null
          inspection_period_enabled: boolean | null
          inspection_released_early_at: string | null
          inspection_seller_agreed_at: string | null
          item_summary: string | null
          platform_commission_amount: number | null
          platform_commission_pct: number | null
          ready_at: string | null
          receipt_confirmed_at: string | null
          receipt_method: string | null
          risk_state: string | null
          route_duration_minutes: number | null
          selected_delivery_agent_id: string | null
          seller_id: string | null
          seller_name: string | null
          settled_at: string | null
          settlement_reason: string | null
          shipped_at: string | null
          special_handling_instructions: string | null
          status: Database["public"]["Enums"]["order_status"] | null
          subtotal: number | null
          terms_accepted_at: string | null
          total: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "orders_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_deal_agent_id_fkey"
            columns: ["deal_agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_selected_delivery_agent_id_fkey"
            columns: ["selected_delivery_agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_balances: {
        Row: {
          available_minor: number | null
          currency: string | null
          pending_minor: number | null
          reserved_minor: number | null
          user_id: string | null
          withdrawn_minor: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "financial_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _admin_activity: {
        Args: { p_from: string; p_to: string }
        Returns: {
          at: string
          user_id: string
        }[]
      }
      _assert_mediator: {
        Args: { p_dispute: string }
        Returns: {
          amount_minor: number | null
          category: string
          created_at: string
          currency: string | null
          description: string
          hold_applied: boolean
          id: string
          mediator_id: string | null
          opened_by: string
          outcome_kind: string | null
          ref: string
          requested_outcome: string
          resolution_summary: string | null
          resolved_at: string | null
          safety_or_fraud_concern: boolean
          status: string
          subject_id: string
          subject_type: string
          ticket_id: string | null
          updated_at: string
          urgency: string
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _category_covers: {
        Args: {
          cat: string
          item: string
          offered: string[]
          offerings: string[]
        }
        Returns: boolean
      }
      _clean_offerings: { Args: { p: Json }; Returns: string[] }
      _default_channels: { Args: { p_event: string }; Returns: string[] }
      _dispute_create: {
        Args: {
          p_amount: number
          p_category: string
          p_concern: boolean
          p_currency: string
          p_description: string
          p_evidence: Json
          p_hold: boolean
          p_requested: string
          p_subject_id: string
          p_subject_type: string
          p_ticket?: string
          p_urgency: string
          p_user: string
        }
        Returns: {
          amount_minor: number | null
          category: string
          created_at: string
          currency: string | null
          description: string
          hold_applied: boolean
          id: string
          mediator_id: string | null
          opened_by: string
          outcome_kind: string | null
          ref: string
          requested_outcome: string
          resolution_summary: string | null
          resolved_at: string | null
          safety_or_fraud_concern: boolean
          status: string
          subject_id: string
          subject_type: string
          ticket_id: string | null
          updated_at: string
          urgency: string
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _dispute_create_tasks: {
        Args: {
          p_dispute: string
          p_note: string
          p_outcome: string
          p_seller_bps: number
          p_source_id: string
          p_source_type: string
        }
        Returns: number
      }
      _dispute_log: {
        Args: { p_detail?: Json; p_dispute: string; p_kind: string }
        Returns: undefined
      }
      _dispute_notify_parties: {
        Args: {
          p_body: string
          p_dispute: string
          p_event: string
          p_except?: string
          p_title: string
        }
        Returns: undefined
      }
      _dispute_party: { Args: { p_dispute: string }; Returns: boolean }
      _dispute_set_status: {
        Args: { p_dispute: string; p_to: string }
        Returns: undefined
      }
      _dispute_staff: { Args: { p_dispute: string }; Returns: boolean }
      _is_support_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      _jury_pick: {
        Args: {
          p_count: number
          p_dispute: string
          p_panel: string
          p_seed: string
        }
        Returns: number
      }
      _km: {
        Args: { lat1: number; lat2: number; lon1: number; lon2: number }
        Returns: number
      }
      _norm_phone: { Args: { p: string }; Returns: string }
      _notify: {
        Args: {
          p_body: string
          p_event: string
          p_title: string
          p_user: string
        }
        Returns: undefined
      }
      _sweep_broadcasts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      _username_ok: { Args: { p: string }; Returns: boolean }
      _vcase_event: {
        Args: { p_case: string; p_detail?: Json; p_kind: string }
        Returns: undefined
      }
      accept_adjudication_terms: {
        Args: { p_context?: string; p_version: number }
        Returns: undefined
      }
      add_known_transporter: {
        Args: { p_agent: string; p_nickname?: string }
        Returns: undefined
      }
      add_my_role: { Args: { p_role: string }; Returns: undefined }
      admin_audit_actions: {
        Args: Record<PropertyKey, never>
        Returns: {
          action: string
          n: number
        }[]
      }
      admin_audit_note_view: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      admin_leaderboard: {
        Args: { p_from: string; p_limit?: number; p_role: string; p_to: string }
        Returns: {
          currency: string
          name: string
          rank_metric: string
          rank_value: number
          stats: Json
          user_id: string
        }[]
      }
      admin_list_account_requests: {
        Args: { p_limit?: number; p_offset?: number; p_status?: string }
        Returns: {
          created_at: string
          id: string
          kind: string
          reason: string
          resolution_note: string
          resolved_at: string
          role: Database["public"]["Enums"]["user_role"]
          status: string
          user_email: string
          user_id: string
          user_name: string
        }[]
      }
      admin_list_accounts_for_review: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          kind: string
          name: string
          status: Database["public"]["Enums"]["verification_status"]
          user_id: string
        }[]
      }
      admin_list_audit: {
        Args: {
          p_action?: string
          p_before?: string
          p_entity?: string
          p_limit?: number
        }
        Returns: {
          action: string
          actor_name: string
          actor_user_id: string
          after_state: Json
          before_state: Json
          created_at: string
          entity_id: string
          entity_type: string
          id: string
        }[]
      }
      admin_list_orders: {
        Args: {
          p_from?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_status?: string
          p_to?: string
        }
        Returns: {
          buyer_id: string
          buyer_name: string
          created_at: string
          currency: string
          id: string
          item_summary: string
          seller_id: string
          seller_name: string
          status: string
          total_count: number
          total_minor: number
          transporter_id: string
          transporter_name: string
          updated_at: string
        }[]
      }
      admin_list_sourcing: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: {
          budget_minor: number
          category: string
          client_id: string
          client_name: string
          created_at: string
          currency: string
          id: string
          product_type: string
          sourcer_id: string
          sourcer_name: string
          status: string
          total_count: number
          updated_at: string
        }[]
      }
      admin_list_staff: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          email: string
          granted_at: string
          name: string
          note: string
          roles: string[]
          user_id: string
        }[]
      }
      admin_list_users: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_role?: string
          p_search?: string
        }
        Returns: {
          created_at: string
          email: string
          id: string
          is_admin: boolean
          last_active: string
          name: string
          orders_count: number
          role: Database["public"]["Enums"]["user_role"]
          total_count: number
          verification: string
        }[]
      }
      admin_list_withdrawal_structuring_flags: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          flag_id: string
          note: string
          user_id: string
          user_name: string
        }[]
      }
      admin_list_withdrawals: {
        Args: { p_limit?: number; p_offset?: number; p_status?: string }
        Returns: {
          amount_minor: number
          completed_at: string
          currency: string
          failure_reason: string
          id: string
          processed_at: string
          provider_ref: string
          requested_at: string
          status: string
          stuck: boolean
          total_count: number
          user_id: string
          user_name: string
        }[]
      }
      admin_most_active: {
        Args: {
          p_from: string
          p_limit?: number
          p_role?: string
          p_to: string
        }
        Returns: {
          actions: number
          is_new: boolean
          last_active: string
          name: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }[]
      }
      admin_overview: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_publish_category_schema: {
        Args: { p: Json; p_note: string }
        Returns: undefined
      }
      admin_publish_commission: {
        Args: { p_note: string; p_pct: number }
        Returns: string
      }
      admin_publish_dispatch_weights: {
        Args: { p: Json; p_note: string }
        Returns: string
      }
      admin_publish_fee_rule: {
        Args: {
          p_base: number
          p_cross: number
          p_note: string
          p_per_km: number
          p_vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        Returns: string
      }
      admin_publish_sourcer_weights: {
        Args: { p: Json; p_note: string }
        Returns: string
      }
      admin_reconciliation_runs: {
        Args: { p_limit?: number }
        Returns: {
          currency: string
          drift_minor: number | null
          findings: NonNullable<Json>
          held_minor: number
          id: string
          provider_minor: number | null
          run_at: string
          severity: string
          snapshot: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "reconciliation_runs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_record_fx_rate: {
        Args: {
          p_as_of: string
          p_base: string
          p_quote: string
          p_rate: number
          p_source: string
        }
        Returns: string
      }
      admin_resolve_account_request: {
        Args: { p_id: string; p_note: string; p_status: string }
        Returns: undefined
      }
      admin_resolve_withdrawal_structuring_flag: {
        Args: { p_flag: string; p_note: string }
        Returns: undefined
      }
      admin_review_account: {
        Args: {
          p_kind: string
          p_note: string
          p_status: Database["public"]["Enums"]["verification_status"]
          p_user: string
        }
        Returns: undefined
      }
      admin_review_sourcer: {
        Args: { p_action: string; p_note: string; p_user: string }
        Returns: string
      }
      admin_session_ok: { Args: Record<PropertyKey, never>; Returns: boolean }
      admin_set_country: {
        Args: {
          p_enabled: boolean
          p_features: Json
          p_iso2: string
          p_note: string
        }
        Returns: undefined
      }
      admin_set_payment_method: {
        Args: {
          p_country: string
          p_enabled: boolean
          p_method: string
          p_note: string
          p_provider: string
        }
        Returns: undefined
      }
      admin_set_risk_flag: {
        Args: {
          p_active: boolean
          p_kind: string
          p_note: string
          p_user: string
        }
        Returns: undefined
      }
      admin_set_staff_roles: {
        Args: {
          p_active: boolean
          p_note: string
          p_roles: string[]
          p_user: string
        }
        Returns: undefined
      }
      admin_timeseries: {
        Args: { p_bucket?: string; p_from: string; p_to: string }
        Returns: {
          bucket: string
          currency: string
          metric: string
          value: number
        }[]
      }
      assert_platform_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_staff: { Args: { p_roles: string[] }; Returns: undefined }
      audit_log_row_hash: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["audit_log"]["Row"],
            Database["public"]["Tables"]["audit_log"]["ComputedFields"]
          >
        }
        Returns: string
      }
      caller_is_platform_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      caller_is_platform_admin_identity: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cancel_broadcast: { Args: { p_id: string }; Returns: undefined }
      capability_check: {
        Args: { p_capability: string; p_user: string }
        Returns: Json
      }
      claim_broadcast: {
        Args: { p_id: string; p_unit_price?: number }
        Returns: Json
      }
      country_payment_methods_available: {
        Args: { p_country: string }
        Returns: {
          currency: string
          max_minor: number
          method: string
          min_minor: number
          provider: string
        }[]
      }
      create_broadcast: { Args: { p: Json }; Returns: Json }
      deposit_decide: {
        Args: { p_deposit: string; p_note: string; p_release: boolean }
        Returns: undefined
      }
      deposit_list_held: {
        Args: { p_limit?: number }
        Returns: {
          amount_minor: number
          created_at: string
          credited_at: string | null
          currency: string
          decided_by: string | null
          hold_reason: string | null
          id: string
          payer_name: string | null
          provider: string
          provider_ref: string
          source: string
          status: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "wallet_deposits"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      deposit_reconciliation: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount_minor: number
          currency: string
          deposit_status: string
          difference: string
          ledger_minor: number
          provider: string
          provider_ref: string
          user_id: string
        }[]
      }
      deposit_record: {
        Args: {
          p_amount: number
          p_currency: string
          p_payer?: string
          p_provider: string
          p_ref: string
          p_source: string
          p_user: string
          p_verified: boolean
        }
        Returns: string
      }
      dispute_add_evidence: {
        Args: {
          p_attachments?: Json
          p_body: string
          p_dispute: string
          p_info_request?: string
        }
        Returns: string
      }
      dispute_add_to_bundle: {
        Args: { p_dispute: string; p_evidence: string }
        Returns: undefined
      }
      dispute_approve_external: {
        Args: { p_hours?: number; p_request: string }
        Returns: undefined
      }
      dispute_approve_task: {
        Args: { p_note?: string; p_task: string }
        Returns: string
      }
      dispute_assign: {
        Args: { p_dispute: string; p_mediator: string }
        Returns: undefined
      }
      dispute_case: { Args: { p_dispute: string }; Returns: Json }
      dispute_confirm_manual_close: {
        Args: { p_dispute: string; p_note: string }
        Returns: undefined
      }
      dispute_escalate: {
        Args: { p_dispute: string; p_reason: string }
        Returns: undefined
      }
      dispute_expire_proposals: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispute_external_case_file: { Args: { p_dispute: string }; Returns: Json }
      dispute_external_consent: {
        Args: { p_accept: boolean; p_request: string }
        Returns: undefined
      }
      dispute_lift_chat_restriction: {
        Args: { p_note: string; p_restriction: string }
        Returns: undefined
      }
      dispute_list_mine: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          created_at: string
          id: string
          needs_my_response: boolean
          party_role: string
          ref: string
          status: string
          subject_id: string
          subject_type: string
          updated_at: string
        }[]
      }
      dispute_list_queue: {
        Args: { p_limit?: number; p_offset?: number; p_view?: string }
        Returns: {
          amount_minor: number
          category: string
          created_at: string
          currency: string
          id: string
          mediator_id: string
          mediator_name: string
          overdue: boolean
          ref: string
          safety_or_fraud_concern: boolean
          status: string
          subject_type: string
          updated_at: string
          urgency: string
        }[]
      }
      dispute_open: {
        Args: {
          p_amount?: number
          p_category: string
          p_concern?: boolean
          p_currency?: string
          p_description: string
          p_evidence?: Json
          p_requested: string
          p_subject_id: string
          p_subject_type: string
          p_urgency?: string
        }
        Returns: {
          amount_minor: number | null
          category: string
          created_at: string
          currency: string | null
          description: string
          hold_applied: boolean
          id: string
          mediator_id: string | null
          opened_by: string
          outcome_kind: string | null
          ref: string
          requested_outcome: string
          resolution_summary: string | null
          resolved_at: string | null
          safety_or_fraud_concern: boolean
          status: string
          subject_id: string
          subject_type: string
          ticket_id: string | null
          updated_at: string
          urgency: string
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      dispute_post_message: {
        Args: { p_body: string; p_dispute: string }
        Returns: string
      }
      dispute_publish_proposal: {
        Args: { p_proposal: string }
        Returns: undefined
      }
      dispute_request_external: {
        Args: {
          p_cost_bearer: string
          p_dispute: string
          p_kind: string
          p_user: string
        }
        Returns: string
      }
      dispute_request_info: {
        Args: {
          p_asked_of: string
          p_dispute: string
          p_hours?: number
          p_kind: string
          p_question: string
        }
        Returns: string
      }
      dispute_respond: {
        Args: { p_decision: string; p_proposal: string; p_reason?: string }
        Returns: string
      }
      dispute_restrict_chat: {
        Args: { p_dispute: string; p_reason: string }
        Returns: string
      }
      dispute_review_chat: {
        Args: { p_dispute: string; p_export?: boolean; p_purpose: string }
        Returns: {
          body: string
          channel: string
          created_at: string
          message_id: string
          sender_id: string
          sender_name: string
        }[]
      }
      dispute_save_proposal: {
        Args: {
          p_actions: Json
          p_dispute: string
          p_evidence: string[]
          p_facts: Json
          p_fee_allocation: string
          p_findings: string
          p_implementation: string
          p_outcome: string
          p_policy: string[]
          p_required: string[]
          p_seller_bps: number
          p_summary: string
        }
        Returns: string
      }
      dispute_task_begin: {
        Args: { p_task: string }
        Returns: {
          amount_minor: number
          approved_at: string | null
          approved_by: string | null
          created_at: string
          currency: string | null
          dispute_id: string
          executed_at: string | null
          failure_reason: string | null
          id: string
          idempotency_key: string
          instruction: NonNullable<Json>
          kind: string
          needs_second_approval: boolean
          not_before: string | null
          provider_ref: string | null
          second_approved_at: string | null
          second_approved_by: string | null
          source_id: string
          source_type: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "dispute_execution_tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      dispute_task_finish: {
        Args: { p_ok: boolean; p_reason: string; p_ref: string; p_task: string }
        Returns: undefined
      }
      dispute_transition_allowed: {
        Args: { p_from: string; p_to: string }
        Returns: boolean
      }
      dispute_verify_chain: { Args: { p_dispute: string }; Returns: boolean }
      dispute_withdraw_proposal: {
        Args: { p_note: string; p_proposal: string }
        Returns: undefined
      }
      execute_settlement: {
        Args: {
          p_escrow_minor: number
          p_final_status?: string
          p_lines: Json
          p_order_id: string
          p_reason: string
        }
        Returns: string
      }
      find_party: { Args: { p_query: string; p_role?: string }; Returns: Json }
      find_transporter: {
        Args: { p_phone: string }
        Returns: {
          agent_id: string
          already_known: boolean
          name: string
          on_app: boolean
        }[]
      }
      fx_quote: {
        Args: {
          p_base: string
          p_base_minor: number
          p_fee_bps?: number
          p_purpose?: string
          p_quote: string
        }
        Returns: {
          as_of: string
          base: string
          base_amount_minor: number
          created_at: string
          created_by: string | null
          fee_bps: number
          fee_minor: number
          id: string
          purpose: string
          quote: string
          quote_amount_minor: number
          rate: number
          source: string
        }
        SetofOptions: {
          from: "*"
          to: "fx_snapshots"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      geo_distance_m: {
        Args: { lat1: number; lat2: number; lng1: number; lng2: number }
        Returns: number
      }
      geo_point_segment_m: {
        Args: {
          alat: number
          alng: number
          blat: number
          blng: number
          plat: number
          plng: number
        }
        Returns: number
      }
      has_accepted_current_adjudication_terms: {
        Args: { p_user: string }
        Returns: boolean
      }
      invoke_edge_cron: {
        Args: { p_auth_mode: string; p_slug: string }
        Returns: number
      }
      is_agent_of_order: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      is_buyer_of_order: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      is_conversation_member: {
        Args: { p_conversation: string }
        Returns: boolean
      }
      is_seller_of_order: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      is_sourcing_party: { Args: { p_request: string }; Returns: boolean }
      is_transaction_party: {
        Args: { p_id: string; p_type: string; p_user: string }
        Returns: boolean
      }
      jury_case_file: { Args: { p_assignment: string }; Returns: Json }
      jury_cast_vote: {
        Args: { p_assignment: string; p_option: string; p_reasoning?: string }
        Returns: undefined
      }
      jury_close_panel: {
        Args: { p_panel: string; p_statement: string }
        Returns: string
      }
      jury_decision_for_dispute: { Args: { p_dispute: string }; Returns: Json }
      jury_file_appeal: {
        Args: { p_decision: string; p_grounds: string; p_statement: string }
        Returns: string
      }
      jury_finalize_without_tasks: {
        Args: { p_dispute: string; p_note: string }
        Returns: undefined
      }
      jury_form_panel: {
        Args: { p_dispute: string; p_options: Json }
        Returns: string
      }
      jury_ineligibility: {
        Args: { p_dispute: string; p_user: string }
        Returns: string[]
      }
      jury_my_assignments: {
        Args: Record<PropertyKey, never>
        Returns: {
          alias: string
          assignment_id: string
          closes_at: string
          dispute_ref: string
          has_voted: boolean
          panel_id: string
          panel_status: string
          status: string
        }[]
      }
      jury_my_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      jury_opt_in: {
        Args: { p_agree: boolean; p_country: string; p_languages: string[] }
        Returns: undefined
      }
      jury_opt_out: { Args: Record<PropertyKey, never>; Returns: undefined }
      jury_post_deliberation: {
        Args: { p_assignment: string; p_body: string }
        Returns: undefined
      }
      jury_respond_invitation: {
        Args: { p_assignment: string; p_note?: string; p_response: string }
        Returns: string
      }
      jury_review_appeal: {
        Args: { p_accept: boolean; p_appeal: string; p_note: string }
        Returns: undefined
      }
      ledger_integrity_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: {
          ccy: string
          held_minor: number
          negative_accounts: number
          settled_escrow_accounts: number
          settled_escrow_minor: number
          unbalanced_transactions: number
        }[]
      }
      ledger_post_batch: { Args: { p_transfers: Json }; Returns: number }
      ledger_post_transfer: {
        Args: {
          p_amount: number
          p_currency: string
          p_deal?: string
          p_from: string
          p_key: string
          p_meta?: Json
          p_order?: string
          p_settlement?: string
          p_sourcing?: string
          p_to: string
          p_type: string
        }
        Returns: string
      }
      log_sensitive_access: {
        Args: {
          p_action: string
          p_dispute: string
          p_purpose: string
          p_subject_id: string
          p_subject_type: string
        }
        Returns: undefined
      }
      logistics_alert_resolve: {
        Args: { p_alert: string; p_note: string }
        Returns: undefined
      }
      logistics_alerts_list: {
        Args: { p_limit?: number; p_status?: string }
        Returns: {
          created_at: string
          distance_m: number
          id: string
          kind: string
          last_point_at: string
          order_id: string
          shipment_id: string
          shipment_status: string
          status: string
        }[]
      }
      mark_conversation_read: {
        Args: { p_conversation: string }
        Returns: number
      }
      mark_dispute_entries_read: {
        Args: { p_subject: string }
        Returns: number
      }
      mark_messages_delivered: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_sourcing_messages_read: {
        Args: { p_request: string }
        Returns: number
      }
      my_broadcast_feed: {
        Args: Record<PropertyKey, never>
        Returns: {
          broadcast_id: string
          category: string
          city: string
          claimed_unit_price: number
          created_at: string
          currency: string
          details: string
          expires_at: string
          item_summary: string
          max_unit_price: number
          order_id: string
          outcome: string
          quantity: number
          role: string
          state: string
          status: string
          unit: string
        }[]
      }
      my_broadcasts: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          city: string
          claimed_by: string
          claimed_name: string
          claimed_role: string
          claimed_unit_price: number
          created_at: string
          currency: string
          expires_at: string
          id: string
          item_summary: string
          max_unit_price: number
          order_id: string
          quantity: number
          recipients: number
          status: string
          unit: string
        }[]
      }
      my_capability: { Args: { p_capability: string }; Returns: Json }
      my_contact: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          phone: string
        }[]
      }
      my_pickup: {
        Args: Record<PropertyKey, never>
        Returns: {
          pickup_city: string
          pickup_latitude: number
          pickup_longitude: number
        }[]
      }
      my_roles: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_service_charge: { Args: Record<PropertyKey, never>; Returns: Json }
      my_staff_roles: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_trading_partners: {
        Args: Record<PropertyKey, never>
        Returns: {
          city: string
          name: string
          on_time_rate: number
          orders_together: number
          trust_score: number
          user_id: string
          verified: boolean
        }[]
      }
      my_transporters: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_last4: string
          agent_id: string
          auto_payout: boolean
          bank_name: string
          claimed: boolean
          created_at: string
          has_payout: boolean
          managed: boolean
          name: string
          nickname: string
          on_app: boolean
          phone: string
        }[]
      }
      my_verification: { Args: Record<PropertyKey, never>; Returns: Json }
      my_withdrawal_tier_facts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      next_receipt_no: { Args: Record<PropertyKey, never>; Returns: string }
      order_transporter_payout: { Args: { p_order: string }; Returns: Json }
      payment_ops_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      phone_is_valid: {
        Args: { p_country: string; p_national: string }
        Returns: boolean
      }
      rate_limit_hit: {
        Args: {
          p_bucket: string
          p_limit: number
          p_user: string
          p_window_seconds: number
        }
        Returns: number
      }
      record_order_funding: {
        Args: {
          p_amount: number
          p_currency: string
          p_key: string
          p_order: string
          p_rail: string
        }
        Returns: string
      }
      remove_known_transporter: {
        Args: { p_agent: string }
        Returns: undefined
      }
      remove_push_subscription: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      save_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_p256dh: string
          p_user_agent?: string
        }
        Returns: undefined
      }
      ensure_seller_profile: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      save_seller_catalog: {
        Args: { p_categories: string[]; p_offerings: Json }
        Returns: undefined
      }
      save_sourcer_profile: { Args: { p: Json }; Returns: undefined }
      seller_card: { Args: { p_id: string }; Returns: Json }
      session_has_second_step: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      set_my_username: { Args: { p_username: string }; Returns: string }
      set_sourcing_transporter: {
        Args: { p_agent: string; p_request: string }
        Returns: undefined
      }
      shipment_check_stale: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      shipment_off_route_m: {
        Args: { p_lat: number; p_lng: number; p_shipment: string }
        Returns: number
      }
      shipment_purge_old_points: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      shipment_record_point: {
        Args: {
          p_accuracy: number
          p_lat: number
          p_lng: number
          p_recorded_at: string
          p_shipment: string
        }
        Returns: string
      }
      shipment_set_status: {
        Args: { p_note?: string; p_shipment: string; p_status: string }
        Returns: undefined
      }
      shipment_staff_trail: {
        Args: { p_purpose: string; p_shipment: string }
        Returns: Json
      }
      shipment_start: {
        Args: { p_order: string }
        Returns: {
          created_at: string
          dest_lat: number | null
          dest_lng: number | null
          ended_at: string | null
          id: string
          last_point_at: string | null
          order_id: string
          origin_lat: number | null
          origin_lng: number | null
          planned_route: Json | null
          started_at: string | null
          status: string
          transporter_id: string
        }
        SetofOptions: {
          from: "*"
          to: "shipments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shipment_view: { Args: { p_order: string }; Returns: Json }
      get_sourcing_provider_payment_status: {
        Args: { p_request_id: string }
        Returns: {
          amount_minor: number
          checkout_url: string | null
          currency: string
          id: string
          payee_role: string
          provider_funded_minor: number
          provider_last_status: string | null
          provider_refunded_minor: number
          provider_released_minor: number
          status: string
        }[]
      }
      sourcing_transporter: { Args: { p_request: string }; Returns: Json }
      staff_has_any_role: { Args: { p_roles: string[] }; Returns: boolean }
      staff_has_role: { Args: { p_role: string }; Returns: boolean }
      submit_sourcer_verification: {
        Args: { p_note: string }
        Returns: undefined
      }
      support_assign: {
        Args: { p_assignee: string; p_ticket: string }
        Returns: undefined
      }
      support_list_queue: {
        Args: { p_limit?: number; p_offset?: number; p_view?: string }
        Returns: {
          assigned_to: string
          assignee_name: string
          category: string
          created_at: string
          id: string
          overdue: boolean
          priority: string
          ref: string
          reopened_count: number
          sla_due_at: string
          status: string
          subject: string
          updated_at: string
          user_name: string
        }[]
      }
      support_metrics: {
        Args: { p_from?: string; p_to?: string }
        Returns: Json
      }
      support_open_ticket: {
        Args: {
          p_attachments?: Json
          p_body: string
          p_category: string
          p_related_id?: string
          p_related_type?: string
          p_subcategory: string
          p_subject: string
        }
        Returns: {
          assigned_to: string | null
          category: string
          closed_at: string | null
          created_at: string
          escalated_at: string | null
          first_response_at: string | null
          id: string
          priority: string
          ref: string
          related_id: string | null
          related_type: string | null
          reopened_count: number
          resolution_summary: string | null
          resolved_at: string | null
          sla_due_at: string
          status: string
          subcategory: string | null
          subject: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "support_tickets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      support_post_message: {
        Args: {
          p_attachments?: Json
          p_body: string
          p_internal?: boolean
          p_ticket: string
        }
        Returns: string
      }
      support_priority_for: { Args: { p_category: string }; Returns: string }
      support_set_priority: {
        Args: { p_note: string; p_priority: string; p_ticket: string }
        Returns: undefined
      }
      support_set_status: {
        Args: { p_note?: string; p_status: string; p_ticket: string }
        Returns: undefined
      }
      support_sla_hours: { Args: { p_priority: string }; Returns: number }
      support_transition_allowed: {
        Args: { p_from: string; p_to: string }
        Returns: boolean
      }
      switch_my_role: { Args: { p_role: string }; Returns: undefined }
      transaction_party_list: {
        Args: { p_id: string; p_type: string }
        Returns: {
          party_role: string
          user_id: string
        }[]
      }
      verification_add_document: {
        Args: {
          p_case: string
          p_doc_type: string
          p_expires: string
          p_issued: string
          p_path: string
        }
        Returns: string
      }
      verification_apply_provider_result: {
        Args: {
          p_case: string
          p_check: string
          p_event_id: string
          p_expires: string
          p_payload_hash: string
          p_provider: string
          p_provider_ref: string
          p_signature_valid: boolean
          p_status: string
          p_summary: Json
        }
        Returns: string
      }
      verification_decide: {
        Args: {
          p_case: string
          p_decision: string
          p_note: string
          p_reason?: string
        }
        Returns: undefined
      }
      verification_expire_and_remind: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      verification_note_contact: {
        Args: { p_user: string }
        Returns: undefined
      }
      verification_review_case: { Args: { p_case: string }; Returns: Json }
      verification_review_document: {
        Args: { p_accept: boolean; p_doc: string; p_reason: string }
        Returns: undefined
      }
      verification_review_queue: {
        Args: { p_limit?: number; p_offset?: number; p_stage?: string }
        Returns: {
          country: string
          docs_expiring_30d: number
          escalated: boolean
          failed_checks: number
          first_name: string
          id: string
          pending_checks: number
          ref: string
          risk_level: string
          role: string
          stage: string
          subject_type: string
          submitted_at: string
        }[]
      }
      verification_set_check: {
        Args: {
          p_case: string
          p_check: string
          p_expires?: string
          p_note: string
          p_status: string
        }
        Returns: undefined
      }
      verification_start_case: {
        Args: {
          p_consent_version: string
          p_country: string
          p_role: string
          p_subject_type: string
        }
        Returns: {
          consent_at: string | null
          consent_version: string | null
          country: string
          created_at: string
          decided_at: string | null
          decision_note: string | null
          escalated: boolean
          id: string
          provider: string | null
          provider_job_ref: string | null
          ref: string
          rejection_reason: string | null
          reviewer_id: string | null
          risk_level: string
          role: string
          stage: string
          subject_type: string
          submitted_at: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "verification_cases"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      verification_submit_case: { Args: { p_case: string }; Returns: undefined }
      verification_summary: { Args: { p_user: string }; Returns: Json }
      verify_audit_chain: {
        Args: Record<PropertyKey, never>
        Returns: {
          broken_seq: number
          reason: string
        }[]
      }
      wallet_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      withdrawal_tier_facts: {
        Args: { p_min_trade_minor?: number; p_user: string }
        Returns: Json
      }
    }
    Enums: {
      call_outcome: "completed" | "missed" | "no_answer" | "failed"
      channel_conn_status: "pending" | "connected" | "disconnected" | "failed"
      channel_type:
        | "in_app"
        | "whatsapp"
        | "telegram"
        | "email"
        | "system"
        | "push"
        | "sms"
      checkin_status:
        | "assigned"
        | "heading_to_seller"
        | "at_seller"
        | "picked_up"
        | "heading_to_buyer"
        | "at_buyer"
        | "delivered"
        | "issue"
      deal_status:
        | "prospecting"
        | "negotiating"
        | "order_placed"
        | "in_progress"
        | "completed"
        | "fell_through"
      delivery_status: "queued" | "sent" | "delivered" | "failed"
      fee_payer: "seller_pays" | "buyer_pays" | "split" | "platform_absorbs"
      match_status: "offered" | "accepted" | "declined" | "expired" | "queued"
      message_direction: "inbound" | "outbound" | "system"
      order_status:
        | "DRAFT"
        | "SUBMITTED"
        | "APPROVED"
        | "FUNDED"
        | "IN_FULFILLMENT"
        | "SHIPPED"
        | "AT_RISK"
        | "DELIVERED_PENDING_REVIEW"
        | "DISPUTED"
        | "SETTLED"
        | "CLOSED"
        | "REJECTED"
        | "CANCELLED"
        | "REFUNDED"
        | "RESOLVED"
      payment_rail: "bank_transfer" | "card" | "mobile_money" | "escrow_ton"
      payment_status:
        | "pending"
        | "processing"
        | "settled"
        | "failed"
        | "refunded"
      user_role: "buyer" | "seller" | "agent" | "sourcer"
      vehicle_type: "bicycle" | "bike" | "car" | "van" | "truck"
      verification_status:
        | "unverified"
        | "pending"
        | "verified"
        | "rejected"
        | "suspended"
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
      call_outcome: ["completed", "missed", "no_answer", "failed"],
      channel_conn_status: ["pending", "connected", "disconnected", "failed"],
      channel_type: [
        "in_app",
        "whatsapp",
        "telegram",
        "email",
        "system",
        "push",
        "sms",
      ],
      checkin_status: [
        "assigned",
        "heading_to_seller",
        "at_seller",
        "picked_up",
        "heading_to_buyer",
        "at_buyer",
        "delivered",
        "issue",
      ],
      deal_status: [
        "prospecting",
        "negotiating",
        "order_placed",
        "in_progress",
        "completed",
        "fell_through",
      ],
      delivery_status: ["queued", "sent", "delivered", "failed"],
      fee_payer: ["seller_pays", "buyer_pays", "split", "platform_absorbs"],
      match_status: ["offered", "accepted", "declined", "expired", "queued"],
      message_direction: ["inbound", "outbound", "system"],
      order_status: [
        "DRAFT",
        "SUBMITTED",
        "APPROVED",
        "FUNDED",
        "IN_FULFILLMENT",
        "SHIPPED",
        "AT_RISK",
        "DELIVERED_PENDING_REVIEW",
        "DISPUTED",
        "SETTLED",
        "CLOSED",
        "REJECTED",
        "CANCELLED",
        "REFUNDED",
        "RESOLVED",
      ],
      payment_rail: ["bank_transfer", "card", "mobile_money", "escrow_ton"],
      payment_status: [
        "pending",
        "processing",
        "settled",
        "failed",
        "refunded",
      ],
      user_role: ["buyer", "seller", "agent", "sourcer"],
      vehicle_type: ["bicycle", "bike", "car", "van", "truck"],
      verification_status: [
        "unverified",
        "pending",
        "verified",
        "rejected",
        "suspended",
      ],
    },
  },
} as const
