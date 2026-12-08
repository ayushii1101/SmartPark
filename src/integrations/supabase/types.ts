export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      booking_refund_events: {
        Row: {
          actor_id: string | null;
          amount_paise: number | null;
          created_at: string;
          detail: Json | null;
          event_id: string | null;
          event_type: string;
          id: string;
          razorpay_refund_id: string | null;
          refund_id: string;
          source: string;
          status: Database["public"]["Enums"]["refund_status"] | null;
        };
        Insert: {
          actor_id?: string | null;
          amount_paise?: number | null;
          created_at?: string;
          detail?: Json | null;
          event_id?: string | null;
          event_type: string;
          id?: string;
          razorpay_refund_id?: string | null;
          refund_id: string;
          source: string;
          status?: Database["public"]["Enums"]["refund_status"] | null;
        };
        Update: {
          actor_id?: string | null;
          amount_paise?: number | null;
          created_at?: string;
          detail?: Json | null;
          event_id?: string | null;
          event_type?: string;
          id?: string;
          razorpay_refund_id?: string | null;
          refund_id?: string;
          source?: string;
          status?: Database["public"]["Enums"]["refund_status"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_refund_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_refund_events_refund_id_fkey";
            columns: ["refund_id"];
            isOneToOne: false;
            referencedRelation: "booking_refunds";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_refunds: {
        Row: {
          amount_paise: number;
          attempt_no: number;
          booking_id: string;
          created_at: string;
          failed_at: string | null;
          failure_code: string | null;
          failure_reason: string | null;
          id: string;
          idempotency_key: string;
          payment_attempt_id: string | null;
          processed_at: string | null;
          razorpay_order_id: string | null;
          razorpay_payment_id: string;
          razorpay_refund_id: string | null;
          reason: string;
          reconciled_at: string | null;
          reconciliation_requested_at: string | null;
          reconciliation_required: boolean;
          refund_percentage: number;
          requested_at: string;
          requested_by: string;
          status: Database["public"]["Enums"]["refund_status"];
          updated_at: string;
        };
        Insert: {
          amount_paise: number;
          attempt_no?: number;
          booking_id: string;
          created_at?: string;
          failed_at?: string | null;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          idempotency_key: string;
          payment_attempt_id?: string | null;
          processed_at?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id: string;
          razorpay_refund_id?: string | null;
          reason: string;
          reconciled_at?: string | null;
          reconciliation_requested_at?: string | null;
          reconciliation_required?: boolean;
          refund_percentage: number;
          requested_at?: string;
          requested_by: string;
          status?: Database["public"]["Enums"]["refund_status"];
          updated_at?: string;
        };
        Update: {
          amount_paise?: number;
          attempt_no?: number;
          booking_id?: string;
          created_at?: string;
          failed_at?: string | null;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          idempotency_key?: string;
          payment_attempt_id?: string | null;
          processed_at?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string;
          razorpay_refund_id?: string | null;
          reason?: string;
          reconciled_at?: string | null;
          reconciliation_requested_at?: string | null;
          reconciliation_required?: boolean;
          refund_percentage?: number;
          requested_at?: string;
          requested_by?: string;
          status?: Database["public"]["Enums"]["refund_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_refunds_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_refunds_payment_attempt_id_fkey";
            columns: ["payment_attempt_id"];
            isOneToOne: false;
            referencedRelation: "payment_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_refunds_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      bookings: {
        Row: {
          amount_paid_paise: number | null;
          created_at: string;
          end_time: string;
          entry_verified_at: string | null;
          entry_verified_by: string | null;
          exit_verified_at: string | null;
          exit_verified_by: string | null;
          id: string;
          paid_at: string | null;
          parking_status: Database["public"]["Enums"]["parking_status"];
          payment_expires_at: string | null;
          payment_status: Database["public"]["Enums"]["payment_status"];
          platform_fee_paise: number;
          qr_token_created_at: string | null;
          qr_token_hash: string | null;
          razorpay_order_id: string | null;
          razorpay_payment_id: string | null;
          rent_amount_paise: number;
          space_id: string;
          start_time: string;
          status: Database["public"]["Enums"]["booking_status"];
          total_payable_paise: number;
          total_price: number;
          updated_at: string;
          user_id: string;
          vehicle_registration: string | null;
        };
        Insert: {
          amount_paid_paise?: number | null;
          created_at?: string;
          end_time: string;
          entry_verified_at?: string | null;
          entry_verified_by?: string | null;
          exit_verified_at?: string | null;
          exit_verified_by?: string | null;
          id?: string;
          paid_at?: string | null;
          parking_status?: Database["public"]["Enums"]["parking_status"];
          payment_expires_at?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          platform_fee_paise?: number;
          qr_token_created_at?: string | null;
          qr_token_hash?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          rent_amount_paise?: number;
          space_id: string;
          start_time: string;
          status?: Database["public"]["Enums"]["booking_status"];
          total_payable_paise?: number;
          total_price?: number;
          updated_at?: string;
          user_id: string;
          vehicle_registration: string;
        };
        Update: {
          amount_paid_paise?: number | null;
          created_at?: string;
          end_time?: string;
          entry_verified_at?: string | null;
          entry_verified_by?: string | null;
          exit_verified_at?: string | null;
          exit_verified_by?: string | null;
          id?: string;
          paid_at?: string | null;
          parking_status?: Database["public"]["Enums"]["parking_status"];
          payment_expires_at?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          platform_fee_paise?: number;
          qr_token_created_at?: string | null;
          qr_token_hash?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          rent_amount_paise?: number;
          space_id?: string;
          start_time?: string;
          status?: Database["public"]["Enums"]["booking_status"];
          total_payable_paise?: number;
          total_price?: number;
          updated_at?: string;
          user_id?: string;
          vehicle_registration?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_entry_verified_by_fkey";
            columns: ["entry_verified_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_exit_verified_by_fkey";
            columns: ["exit_verified_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_space_id_fkey";
            columns: ["space_id"];
            isOneToOne: false;
            referencedRelation: "parking_spaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      feedback: {
        Row: {
          admin_response: string | null;
          attachment_path: string | null;
          category: Database["public"]["Enums"]["feedback_category"];
          contact_email: string | null;
          created_at: string;
          id: string;
          message: string;
          rating: number;
          responded_at: string | null;
          responded_by: string | null;
          status: Database["public"]["Enums"]["feedback_status"];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_response?: string | null;
          attachment_path?: string | null;
          category?: Database["public"]["Enums"]["feedback_category"];
          contact_email?: string | null;
          created_at?: string;
          id?: string;
          message: string;
          rating: number;
          responded_at?: string | null;
          responded_by?: string | null;
          status?: Database["public"]["Enums"]["feedback_status"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_response?: string | null;
          attachment_path?: string | null;
          category?: Database["public"]["Enums"]["feedback_category"];
          contact_email?: string | null;
          created_at?: string;
          id?: string;
          message?: string;
          rating?: number;
          responded_at?: string | null;
          responded_by?: string | null;
          status?: Database["public"]["Enums"]["feedback_status"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "feedback_responded_by_fkey";
            columns: ["responded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "feedback_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      guard_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          revoked_at: string | null;
          status: string;
          token_hash: string;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email: string;
          expires_at?: string;
          id?: string;
          invited_by: string;
          revoked_at?: string | null;
          status?: string;
          token_hash: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string;
          revoked_at?: string | null;
          status?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guard_invitations_accepted_by_fkey";
            columns: ["accepted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guard_invitations_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_attempts: {
        Row: {
          attached_at: string | null;
          attempt_key: string;
          booking_id: string;
          claim_expires_at: string | null;
          created_at: string;
          currency: string;
          expected_amount_paise: number;
          failure_code: string | null;
          failure_reason: string | null;
          id: string;
          order_created_at: string | null;
          razorpay_order_id: string | null;
          receipt: string;
          reconciled_at: string | null;
          reconciliation_requested_at: string | null;
          status: Database["public"]["Enums"]["payment_attempt_status"];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          attached_at?: string | null;
          attempt_key: string;
          booking_id: string;
          claim_expires_at?: string | null;
          created_at?: string;
          currency?: string;
          expected_amount_paise: number;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          order_created_at?: string | null;
          razorpay_order_id?: string | null;
          receipt: string;
          reconciled_at?: string | null;
          reconciliation_requested_at?: string | null;
          status: Database["public"]["Enums"]["payment_attempt_status"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          attached_at?: string | null;
          attempt_key?: string;
          booking_id?: string;
          claim_expires_at?: string | null;
          created_at?: string;
          currency?: string;
          expected_amount_paise?: number;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          order_created_at?: string | null;
          razorpay_order_id?: string | null;
          receipt?: string;
          reconciled_at?: string | null;
          reconciliation_requested_at?: string | null;
          status?: Database["public"]["Enums"]["payment_attempt_status"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_attempts_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_events: {
        Row: {
          amount_paise: number | null;
          booking_id: string | null;
          created_at: string;
          event_id: string;
          event_type: string;
          id: string;
          last_error_code: string | null;
          last_error_message: string | null;
          lock_expires_at: string | null;
          lock_owner: string | null;
          next_retry_at: string | null;
          payload: Json | null;
          processed_at: string | null;
          processing_attempts: number;
          processing_started_at: string | null;
          razorpay_order_id: string | null;
          razorpay_payment_id: string | null;
          status: Database["public"]["Enums"]["payment_event_status"];
          updated_at: string;
        };
        Insert: {
          amount_paise?: number | null;
          booking_id?: string | null;
          created_at?: string;
          event_id: string;
          event_type: string;
          id?: string;
          last_error_code?: string | null;
          last_error_message?: string | null;
          lock_expires_at?: string | null;
          lock_owner?: string | null;
          next_retry_at?: string | null;
          payload?: Json | null;
          processed_at?: string | null;
          processing_attempts?: number;
          processing_started_at?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          status?: Database["public"]["Enums"]["payment_event_status"];
          updated_at?: string;
        };
        Update: {
          amount_paise?: number | null;
          booking_id?: string | null;
          created_at?: string;
          event_id?: string;
          event_type?: string;
          id?: string;
          last_error_code?: string | null;
          last_error_message?: string | null;
          lock_expires_at?: string | null;
          lock_owner?: string | null;
          next_retry_at?: string | null;
          payload?: Json | null;
          processed_at?: string | null;
          processing_attempts?: number;
          processing_started_at?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          status?: Database["public"]["Enums"]["payment_event_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_events_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      parking_listings: {
        Row: {
          address: string;
          amenities: string[];
          capacity: number;
          city: string;
          created_at: string;
          description: string;
          id: string;
          images: string[];
          latitude: number | null;
          longitude: number | null;
          owner_id: string;
          price: number;
          price_unit: Database["public"]["Enums"]["price_unit"];
          status: Database["public"]["Enums"]["listing_status"];
          title: string;
          vehicle_type: Database["public"]["Enums"]["vehicle_type"];
        };
        Insert: {
          address: string;
          amenities?: string[];
          capacity?: number;
          city: string;
          created_at?: string;
          description?: string;
          id?: string;
          images?: string[];
          latitude?: number | null;
          longitude?: number | null;
          owner_id: string;
          price: number;
          price_unit?: Database["public"]["Enums"]["price_unit"];
          status?: Database["public"]["Enums"]["listing_status"];
          title: string;
          vehicle_type?: Database["public"]["Enums"]["vehicle_type"];
        };
        Update: {
          address?: string;
          amenities?: string[];
          capacity?: number;
          city?: string;
          created_at?: string;
          description?: string;
          id?: string;
          images?: string[];
          latitude?: number | null;
          longitude?: number | null;
          owner_id?: string;
          price?: number;
          price_unit?: Database["public"]["Enums"]["price_unit"];
          status?: Database["public"]["Enums"]["listing_status"];
          title?: string;
          vehicle_type?: Database["public"]["Enums"]["vehicle_type"];
        };
        Relationships: [
          {
            foreignKeyName: "parking_listings_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parking_spaces: {
        Row: {
          id: string;
          listing_id: string;
          space_number: string;
          status: Database["public"]["Enums"]["space_status"];
        };
        Insert: {
          id?: string;
          listing_id: string;
          space_number: string;
          status?: Database["public"]["Enums"]["space_status"];
        };
        Update: {
          id?: string;
          listing_id?: string;
          space_number?: string;
          status?: Database["public"]["Enums"]["space_status"];
        };
        Relationships: [
          {
            foreignKeyName: "parking_spaces_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "parking_listings";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          full_name: string;
          id: string;
          phone: string | null;
          profile_image: string | null;
        };
        Insert: {
          created_at?: string;
          full_name?: string;
          id: string;
          phone?: string | null;
          profile_image?: string | null;
        };
        Update: {
          created_at?: string;
          full_name?: string;
          id?: string;
          phone?: string | null;
          profile_image?: string | null;
        };
        Relationships: [];
      };
      reports: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          listing_id: string;
          reporter_id: string;
          status: Database["public"]["Enums"]["report_status"];
        };
        Insert: {
          created_at?: string;
          description: string;
          id?: string;
          listing_id: string;
          reporter_id: string;
          status?: Database["public"]["Enums"]["report_status"];
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          listing_id?: string;
          reporter_id?: string;
          status?: Database["public"]["Enums"]["report_status"];
        };
        Relationships: [
          {
            foreignKeyName: "reports_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "parking_listings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reports_reporter_id_fkey";
            columns: ["reporter_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      reviews: {
        Row: {
          booking_id: string;
          comment: string | null;
          created_at: string;
          id: string;
          listing_id: string;
          rating: number;
          user_id: string;
        };
        Insert: {
          booking_id: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          listing_id: string;
          rating: number;
          user_id: string;
        };
        Update: {
          booking_id?: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          listing_id?: string;
          rating?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reviews_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "parking_listings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reviews_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      activate_guard_invite: {
        Args: { _token: string };
        Returns: {
          accepted_at: string | null;
          email: string;
          invitation_id: string;
        }[];
      };
      get_booking_qr_token: {
        Args: { _booking_id: string };
        Returns: string;
      };
      get_busy_slots: {
        Args: { _listing_id: string };
        Returns: {
          end_time: string;
          space_id: string;
          start_time: string;
        }[];
      };
      get_listing_availability: {
        Args: { _end: string; _start: string };
        Returns: {
          free_spaces: number;
          listing_id: string;
          total_spaces: number;
        }[];
      };
      get_listing_ratings: {
        Args: never;
        Returns: {
          avg_rating: number;
          listing_id: string;
          review_count: number;
        }[];
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      booking_refund_quote: {
        Args: { _booking_id: string };
        Returns: {
          already_refunded_paise: number;
          captured_amount_paise: number;
          pending_refund_paise: number;
          refund_amount_paise: number;
          refund_percentage: number;
          remaining_refundable_paise: number;
          session_started: boolean;
          session_started_at: string;
        }[];
      };
      cancel_booking_without_refund: {
        Args: {
          _booking_id: string;
          _reason?: string;
          _requested_by: string;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["bookings"]["Row"];
      };
      cancel_booking_and_create_refund: {
        Args: {
          _booking_id: string;
          _idempotency_key?: string | null;
          _reason?: string;
          _requested_by: string;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      create_booking_refund_retry: {
        Args: {
          _idempotency_key: string;
          _refund_id: string;
          _requested_by: string;
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      record_booking_refund_razorpay: {
        Args: {
          _razorpay_refund_id: string;
          _refund_id: string;
          _response?: Json | null;
          _status: Database["public"]["Enums"]["refund_status"];
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      apply_booking_refund_status: {
        Args: {
          _amount_paise?: number | null;
          _event_id?: string | null;
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _payload?: Json | null;
          _razorpay_refund_id: string;
          _source?: string;
          _status: Database["public"]["Enums"]["refund_status"];
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      mark_booking_refund_failed_safe: {
        Args: {
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _refund_id: string;
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      mark_booking_refund_reconciliation_required: {
        Args: {
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _refund_id: string;
        };
        Returns: Database["public"]["Tables"]["booking_refunds"]["Row"];
      };
      admin_list_booking_refunds: {
        Args: {
          _limit?: number;
          _search?: string | null;
          _status?: string | null;
        };
        Returns: {
          amount_paid_paise: number | null;
          amount_paise: number;
          attempt_no: number;
          booking_id: string;
          booking_reference: string;
          booking_status: Database["public"]["Enums"]["booking_status"];
          customer_name: string;
          failed_at: string | null;
          failure_code: string | null;
          failure_reason: string | null;
          listing_title: string;
          payment_status: Database["public"]["Enums"]["payment_status"];
          processed_at: string | null;
          razorpay_order_id: string | null;
          razorpay_payment_id: string;
          razorpay_refund_id: string | null;
          reason: string;
          reconciliation_required: boolean;
          refund_id: string;
          refund_percentage: number;
          requested_at: string;
          requested_by: string;
          requested_by_name: string;
          status: Database["public"]["Enums"]["refund_status"];
          updated_at: string;
        }[];
      };
      admin_booking_refund_events: {
        Args: { _refund_id: string };
        Returns: {
          actor_id: string | null;
          actor_name: string | null;
          amount_paise: number | null;
          created_at: string;
          detail: Json | null;
          event_id: string;
          event_type: string;
          razorpay_event_id: string | null;
          razorpay_refund_id: string | null;
          refund_id: string;
          source: string;
          status: Database["public"]["Enums"]["refund_status"] | null;
        }[];
      };
      claim_payment_attempt: {
        Args: {
          _booking_id: string;
          _claim_expires_at?: string;
          _currency?: string;
          _expected_amount_paise: number;
          _receipt: string;
          _user_id: string;
          _attempt_key: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      mark_payment_attempt_create_pending: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _claim_expires_at?: string | null;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      record_payment_attempt_order_created: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _razorpay_order_id: string;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      mark_payment_attempt_failed_safe: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      mark_payment_attempt_requires_reconciliation: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      resolve_payment_attempt_reconciliation: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _failure_code?: string | null;
          _failure_reason?: string | null;
          _resolution: Database["public"]["Enums"]["payment_attempt_status"];
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["payment_attempts"]["Row"];
      };
      attach_booking_razorpay_order: {
        Args: {
          _attempt_id: string;
          _booking_id: string;
          _expected_amount_paise: number;
          _razorpay_order_id: string;
          _user_id: string;
        };
        Returns: Database["public"]["Tables"]["bookings"]["Row"];
      };
      guard_activity_feed: {
        Args: { _limit?: number };
        Returns: {
          action: string;
          booking_id: string;
          booking_reference: string;
          customer_name: string;
          listing_address: string;
          listing_city: string;
          listing_title: string;
          occurred_at: string;
          parking_status: Database["public"]["Enums"]["parking_status"];
          space_number: string;
          vehicle_registration: string | null;
        }[];
      };
      guard_dashboard_stats: {
        Args: never;
        Returns: {
          currently_parked: number;
          today_entries: number;
          today_exits: number;
        }[];
      };
      inspect_booking_qr: {
        Args: { _token: string };
        Returns: {
          action: string | null;
          booking_id: string;
          booking_reference: string;
          booking_status: Database["public"]["Enums"]["booking_status"];
          customer_name: string;
          end_time: string;
          entry_verified_at: string | null;
          exit_verified_at: string | null;
          listing_address: string;
          listing_city: string;
          listing_title: string;
          message: string;
          parking_status: Database["public"]["Enums"]["parking_status"];
          payment_status: Database["public"]["Enums"]["payment_status"];
          space_number: string;
          start_time: string;
          vehicle_registration: string | null;
        }[];
      };
      owner_list_guards: {
        Args: never;
        Returns: {
          accepted_at: string | null;
          email: string;
          expires_at: string;
          guard_name: string | null;
          guard_user_id: string | null;
          invitation_id: string;
          invited_at: string;
          status: string;
        }[];
      };
      owner_parking_activity: {
        Args: { _limit?: number };
        Returns: {
          amount_paid_paise: number | null;
          booking_id: string;
          booking_reference: string;
          booking_status: Database["public"]["Enums"]["booking_status"];
          created_at: string;
          customer_name: string;
          end_time: string;
          entry_guard_name: string | null;
          entry_verified_at: string | null;
          exit_guard_name: string | null;
          exit_verified_at: string | null;
          listing_address: string;
          listing_city: string;
          listing_id: string;
          listing_title: string;
          parking_status: Database["public"]["Enums"]["parking_status"];
          payment_status: Database["public"]["Enums"]["payment_status"];
          refund_amount_paise: number | null;
          refund_percentage: number | null;
          refund_processed_at: string | null;
          refund_reference: string | null;
          refund_requested_at: string | null;
          refund_status: Database["public"]["Enums"]["refund_status"] | null;
          space_number: string;
          start_time: string;
          updated_at: string;
          vehicle_registration: string | null;
        }[];
      };
      owner_parking_stats: {
        Args: never;
        Returns: {
          currently_parked: number;
          today_entries: number;
          today_exits: number;
        }[];
      };
      owner_revoke_guard: {
        Args: { _invitation_id: string };
        Returns: undefined;
      };
      verify_booking_qr: {
        Args: { _action: string; _token: string };
        Returns: {
          action: string | null;
          booking_id: string;
          booking_reference: string;
          booking_status: Database["public"]["Enums"]["booking_status"];
          customer_name: string;
          end_time: string;
          entry_verified_at: string | null;
          exit_verified_at: string | null;
          listing_address: string;
          listing_city: string;
          listing_title: string;
          message: string;
          parking_status: Database["public"]["Enums"]["parking_status"];
          payment_status: Database["public"]["Enums"]["payment_status"];
          space_number: string;
          start_time: string;
          vehicle_registration: string | null;
        }[];
      };
      confirm_booking_payment: {
        Args: {
          _amount_paise: number;
          _booking_id: string;
          _razorpay_order_id: string;
          _razorpay_payment_id: string;
        };
        Returns: Database["public"]["Tables"]["bookings"]["Row"];
      };
      receive_payment_event: {
        Args: {
          _amount_paise?: number | null;
          _booking_id?: string | null;
          _event_id: string;
          _event_type: string;
          _payload?: Json | null;
          _razorpay_order_id?: string | null;
          _razorpay_payment_id?: string | null;
        };
        Returns: Database["public"]["Tables"]["payment_events"]["Row"];
      };
      claim_payment_event: {
        Args: {
          _event_id: string;
          _lease_seconds?: number;
          _lock_owner: string;
        };
        Returns: Database["public"]["Tables"]["payment_events"]["Row"];
      };
      mark_payment_event_processed: {
        Args: {
          _event_id: string;
          _lock_owner: string;
        };
        Returns: Database["public"]["Tables"]["payment_events"]["Row"];
      };
      mark_payment_event_retryable: {
        Args: {
          _error_code: string;
          _error_message: string;
          _event_id: string;
          _lock_owner: string;
          _next_retry_at: string;
        };
        Returns: Database["public"]["Tables"]["payment_events"]["Row"];
      };
      mark_payment_event_terminal: {
        Args: {
          _error_code: string;
          _error_message: string;
          _event_id: string;
          _lock_owner: string;
        };
        Returns: Database["public"]["Tables"]["payment_events"]["Row"];
      };
    };
    Enums: {
      app_role: "admin" | "guard" | "owner" | "user";
      booking_status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
      feedback_category: "GENERAL" | "BUG" | "UI_UX" | "BOOKING" | "PAYMENT" | "OTHER";
      feedback_status: "PENDING" | "UNDER_REVIEW" | "RESOLVED" | "REJECTED";
      listing_status: "PENDING" | "APPROVED" | "REJECTED" | "INACTIVE";
      parking_status: "NOT_ENTERED" | "PARKED" | "EXITED";
      payment_attempt_status:
        | "CLAIMED"
        | "CREATE_PENDING"
        | "ORDER_CREATED"
        | "ATTACHED"
        | "FAILED_SAFE"
        | "REQUIRES_RECONCILIATION"
        | "SUPERSEDED";
      payment_event_status:
        "RECEIVED" | "PROCESSING" | "PROCESSED" | "FAILED_RETRYABLE" | "FAILED_TERMINAL";
      payment_status:
        | "NOT_REQUIRED"
        | "REQUIRES_PAYMENT"
        | "PROCESSING"
        | "PAID"
        | "FAILED"
        | "REFUNDED"
        | "EXPIRED";
      price_unit: "HOUR" | "DAY" | "MONTH";
      refund_status: "PENDING" | "PROCESSING" | "PROCESSED" | "FAILED";
      report_status: "OPEN" | "RESOLVED" | "DISMISSED";
      space_status: "ACTIVE" | "INACTIVE";
      vehicle_type: "CAR" | "BIKE" | "SUV" | "TRUCK" | "ANY";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "owner", "user"],
      booking_status: ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED"],
      feedback_category: ["GENERAL", "BUG", "UI_UX", "BOOKING", "PAYMENT", "OTHER"],
      feedback_status: ["PENDING", "UNDER_REVIEW", "RESOLVED", "REJECTED"],
      listing_status: ["PENDING", "APPROVED", "REJECTED", "INACTIVE"],
      payment_attempt_status: [
        "CLAIMED",
        "CREATE_PENDING",
        "ORDER_CREATED",
        "ATTACHED",
        "FAILED_SAFE",
        "REQUIRES_RECONCILIATION",
        "SUPERSEDED",
      ],
      payment_event_status: [
        "RECEIVED",
        "PROCESSING",
        "PROCESSED",
        "FAILED_RETRYABLE",
        "FAILED_TERMINAL",
      ],
      payment_status: [
        "NOT_REQUIRED",
        "REQUIRES_PAYMENT",
        "PROCESSING",
        "PAID",
        "FAILED",
        "REFUNDED",
        "EXPIRED",
      ],
      price_unit: ["HOUR", "DAY", "MONTH"],
      refund_status: ["PENDING", "PROCESSING", "PROCESSED", "FAILED"],
      report_status: ["OPEN", "RESOLVED", "DISMISSED"],
      space_status: ["ACTIVE", "INACTIVE"],
      vehicle_type: ["CAR", "BIKE", "SUV", "TRUCK", "ANY"],
    },
  },
} as const;
