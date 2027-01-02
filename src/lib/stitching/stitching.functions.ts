import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeMobile } from "@/lib/phone";
import { canManageStitching, type AppRole } from "@/lib/roles";
import {
  COLLECTION_METHODS,
  canTransitionStitchingStatus,  
  createStitchingBookingSchema,
  recordFabricReceiptSchema, 
  updateStitchingStatusSchema, 
  upsertCollectionPointSchema,
  upsertPricingSchema, 

  type AdminCollectionPointView,
  type CollectionMethod,
  type CollectionPointView,
  type FabricCondition,
  type FabricReceiptView,
  type StitchingBookingDetailView,
  type StitchingBookingView,
  type StitchingCollectionChargeOption,
  type StitchingJsonObject,
  type StitchingMeasurementOption,
  type StitchingModelOption,
  type StitchingPricingView,
  type StitchingStatusHistoryView,
  createSimpleStitchingRequestSchema,
  acceptExpertBookingSchema,
  assignMeasurementExpertSchema,
  assignTailorSchema,
  completeExpertMeasurementSchema,
  updateTailorJobStatusSchema,

 ExpertModelImages,
  type ExpertBookingOptions,
  type ExpertMeasurementPoint,
  type PanchayathStaffOption,
  type StitchingMeasurementDetailView,
  type StitchingMeasurementValueView,
  revokeWorkSchema,
  verifyBookingDrawingSchema,
  type BookingCuttingData,
  type BookingCuttingLayoutConfig,
ExpertModelSummary,
  
} from "@/lib/stitching/types";


const BOOKING_SELECT =
  "id, booking_number, booking_type, customer_id, panchayath_id, model_id, model_version, measurement_id, quantity, fabric_details, requirements, collection_method, collection_point_snapshot, pickup_address_snapshot, customer_notes, status, stitching_price, collection_charge, additional_charges, total_amount, pricing_snapshot, assigned_measurement_expert_id, measurement_expert_accepted_at, assigned_tailor_id, tailor_assigned_by, tailor_assigned_at, cutting_verified_at, cutting_verified_by, cutting_verified_note, cutting_diagram_config, created_at, updated_at";

async function resolveCustomerId(): Promise<string | null> {
  const { getCustomerSessionToken, sha256 } = await import("@/lib/customer-auth.server");
  const rawToken = getCustomerSessionToken();
  if (!rawToken) return null;
  const tokenHash = await sha256(rawToken);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: session } = await supabaseAdmin
    .from("customer_sessions")
    .select("customer_id, expires_at")
    .eq("token_hash", tokenHash)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return session?.customer_id ?? null;
}

async function assertStaffStitchingAccess(
  supabase: { from: (t: "user_roles") => unknown },
  userId: string,
): Promise<boolean> {
  const client = supabase as {
    from: (t: "user_roles") => {
      select: (c: string) => { eq: (col: string, val: string) => Promise<{ data: Array<{ role: string }> | null }> };
    };
  };
  const { data: roleRows } = await client.from("user_roles").select("role").eq("user_id", userId);
  const roles = (roleRows ?? []).map((r) => r.role as AppRole);
  return canManageStitching(roles);
}

function mapBookingRow(row: Record<string, unknown>): StitchingBookingView {
  return {
    id: String(row["id"]),
    bookingNumber: String(row["booking_number"]),
    bookingType: String(row["booking_type"]),
    
    measurementId: row["measurement_id"] ? String(row["measurement_id"]) : null,
    quantity: Number(row["quantity"] ?? 1),
    fabricDetails: row["fabric_details"] ? String(row["fabric_details"]) : null,
    requirements: row["requirements"] ? String(row["requirements"]) : null,
    collectionMethod: row["collection_method"] ? String(row["collection_method"]) : null,
        collectionPointSnapshot: (row["collection_point_snapshot"] as StitchingJsonObject | null) ?? null,
    pickupAddressSnapshot: (row["pickup_address_snapshot"] as StitchingJsonObject | null) ?? null,

    customerNotes: row["customer_notes"] ? String(row["customer_notes"]) : null,
    status: String(row["status"]),
    stitchingPrice: Number(row["stitching_price"] ?? 0),
    collectionCharge: Number(row["collection_charge"] ?? 0),
    additionalCharges: Number(row["additional_charges"] ?? 0),
    totalAmount: Number(row["total_amount"] ?? 0),
       pricingSnapshot: (row["pricing_snapshot"] as StitchingJsonObject | null) ?? null,

    createdAt: String(row["created_at"]),
    updatedAt: String(row["updated_at"]),

  panchayathId: row["panchayath_id"] ? String(row["panchayath_id"]) : null,
  modelId: row["model_id"] ? String(row["model_id"]) : null,
  modelVersion: row["model_version"] != null ? Number(row["model_version"]) : null,
    customerId: row["customer_id"] ? String(row["customer_id"]) : null,
    assignedMeasurementExpertId: row["assigned_measurement_expert_id"]
      ? String(row["assigned_measurement_expert_id"])
      : null,
    measurementExpertAcceptedAt: row["measurement_expert_accepted_at"]
      ? String(row["measurement_expert_accepted_at"])
      : null,
    assignedTailorId: row["assigned_tailor_id"] ? String(row["assigned_tailor_id"]) : null,
    tailorAssignedBy: row["tailor_assigned_by"] ? String(row["tailor_assigned_by"]) : null,
    tailorAssignedAt: row["tailor_assigned_at"] ? String(row["tailor_assigned_at"]) : null,
    cuttingVerifiedAt: row["cutting_verified_at"] ? String(row["cutting_verified_at"]) : null,
    cuttingVerifiedBy: row["cutting_verified_by"] ? String(row["cutting_verified_by"]) : null,
    cuttingVerifiedNote: row["cutting_verified_note"] ? String(row["cutting_verified_note"]) : null,
    cuttingDiagramConfig: (row["cutting_diagram_config"] as StitchingJsonObject | null) ?? null,

    
  };
}

function mapRpcError(message: string): string {
  if (message.includes("MODEL_UNAVAILABLE")) {
    return "തിരഞ്ഞെടുത്ത മോഡൽ ലഭ്യമല്ല (Selected model is unavailable)";
  }
  if (message.includes("MODEL_VERSION_MISMATCH")) {
    return "മോഡൽ പതിപ്പ് പുതുക്കിയിട്ടുണ്ട്, വീണ്ടും തിരഞ്ഞെടുക്കുക (Model version changed)";
  }
  if (message.includes("MEASUREMENT_REQUIRED")) {
    return "അംഗീകൃത അളവ് തിരഞ്ഞെടുക്കുക (Approved measurement required)";
  }
  if (message.includes("MEASUREMENT_NOT_FOUND")) {
    return "അളവ് കണ്ടെത്താനായില്ല (Measurement not found)";
  }
  if (message.includes("MEASUREMENT_NOT_APPROVED")) {
    return "അംഗീകരിച്ച (locked) അളവ് മാത്രമേ ഉപയോഗിക്കാനാകൂ (Measurement must be approved)";
  }
  if (message.includes("MEASUREMENT_MODEL_MISMATCH")) {
    return "തിരഞ്ഞെടുത്ത അളവ് ഈ മോഡലിന്റേതല്ല (Measurement does not match model)";
  }
  if (message.includes("COLLECTION_POINT_REQUIRED") || message.includes("COLLECTION_POINT_UNAVAILABLE")) {
    return "സാധുവായ കളക്ഷൻ പോയിന്റ് തിരഞ്ഞെടുക്കുക (Collection point unavailable)";
  }
  if (message.includes("PICKUP_ADDRESS_REQUIRED")) {
    return "സാധുവായ പിക്കപ്പ് വിലാസം നൽകുക (Pickup address required)";
  }
  if (message.includes("PRICING_NOT_CONFIGURED")) {
    return "ഈ മോഡലിന് തയ്യൽ നിരക്ക് ഇതുവരെ നിശ്ചയിച്ചിട്ടില്ല (Stitching price not configured)";
  }
  if (message.includes("COLLECTION_PRICING_NOT_CONFIGURED")) {
    return "ഈ കളക്ഷൻ രീതിയുടെ നിരക്ക് നിശ്ചയിച്ചിട്ടില്ല (Collection charge not configured)";
    
  }
   if (message.includes("PANCHAYATH_REQUIRED")) {
    return "ദയവായി നിങ്ങളുടെ പഞ്ചായത്ത് തിരഞ്ഞെടുക്കുക (Please select your panchayath)";
  }
  if (message.includes("COLLECTION_POINT_PANCHAYATH_MISMATCH")) {
    return "നിങ്ങളുടെ പഞ്ചായത്തിലെ കളക്ഷൻ പോയിന്റ് മാത്രം തിരഞ്ഞെടുക്കുക (Collection point must be in your panchayath)";
  }

  return "ബുക്കിംഗ് നൽകാൻ കഴിഞ്ഞില്ല (Could not create booking)";
}

 

/** Public list of active Thaiko collection points */
export const listPublicCollectionPoints = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ ok: boolean; points: CollectionPointView[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("thaiko_collection_points" as never)
      .select("id, name_ml, name_en, panchayath_id, ward_number, address, contact_phone, opening_hours")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error || !data) return { ok: false, points: [] };
    return {
      ok: true,
      points: (data as Array<Record<string, unknown>>).map((row) => ({
        id: String(row["id"]),
        nameMl: String(row["name_ml"]),
        nameEn: String(row["name_en"]),
        panchayathId: row["panchayath_id"] ? String(row["panchayath_id"]) : null,
        wardNumber: row["ward_number"] != null ? Number(row["ward_number"]) : null,
        address: String(row["address"]),
        contactPhone: row["contact_phone"] ? String(row["contact_phone"]) : null,
        openingHours: row["opening_hours"] ? String(row["opening_hours"]) : null,
      })),
    };
  },
);

/** Customer creates an independent stitching booking (booking_type = 'customer_fabric') */
export const createStitchingBooking = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => createStitchingBookingSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: boolean; bookingId?: string; bookingNumber?: string; error?: string }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return { ok: false, error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)" };
    }

    let pickupSnapshot: Record<string, unknown> | null = null;
    if (data.collectionMethod !== "collection_point" && data.pickupAddress) {
      const normalized = normalizeMobile(data.pickupAddress.phone);
      if (!normalized) {
        return { ok: false, error: "സാധുവായ 10 അക്ക മൊബൈൽ നമ്പർ നൽകുക (Invalid mobile number)" };
      }
      pickupSnapshot = {
        name: data.pickupAddress.name,
        phone: normalized,
        panchayath_id: data.pickupAddress.panchayathId ?? null,
        ward_number: data.pickupAddress.wardNumber ?? null,
        address: data.pickupAddress.address,
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rpcArgs = {
      _customer_id: customerId,
      _model_id: data.modelId,
      _model_version: data.modelVersion,
      _measurement_id: data.measurementId,
      _quantity: data.quantity,
      _fabric_details: data.fabricDetails ?? null,
      _requirements: data.requirements ?? null,
      _collection_method: data.collectionMethod,
      _collection_point_id: data.collectionMethod === "collection_point" ? (data.collectionPointId ?? null) : null,
      _pickup_address: pickupSnapshot,
      _customer_notes: data.customerNotes ?? null,
      _idempotency_key: data.idempotencyKey,
    };

    const { data: bookingId, error } = await supabaseAdmin.rpc(
      "create_stitching_booking" as never,
      rpcArgs as never,
    );

    if (error || !bookingId) {
      return { ok: false, error: mapRpcError(error?.message ?? "") };
    }

    const { data: bookingRow } = await supabaseAdmin
      .from("stitching_bookings")
      .select("booking_number")
      .eq("id", String(bookingId))
      .single();

    return {
      ok: true,
      bookingId: String(bookingId),
      bookingNumber: bookingRow?.booking_number ?? "",
    };
  });

/** Customer submits simplified stitching request (Collection Method only, Panchayath enforced) */
export const createSimpleStitchingRequest = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => createSimpleStitchingRequestSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: boolean; bookingId?: string; bookingNumber?: string; error?: string }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return { ok: false, error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)" };
    }

    let pickupSnapshot: Record<string, unknown> | null = null;
    if (data.collectionMethod !== "collection_point" && data.pickupAddress) {
      const normalized = normalizeMobile(data.pickupAddress.phone);
      if (!normalized) {
        return { ok: false, error: "സാധുവായ 10 അക്ക മൊബൈൽ നമ്പർ നൽകുക (Invalid mobile number)" };
      }
      pickupSnapshot = {
        name: data.pickupAddress.name,
        phone: normalized,
        panchayath_id: data.panchayathId,
        ward_number: data.pickupAddress.wardNumber ?? null,
        address: data.pickupAddress.address,
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bookingId, error } = await supabaseAdmin.rpc(
      "create_simple_stitching_request" as never,
      {
        _customer_id: customerId,
        _panchayath_id: data.panchayathId,
        _collection_method: data.collectionMethod,
        _collection_point_id:
          data.collectionMethod === "collection_point" ? (data.collectionPointId ?? null) : null,
        _pickup_address: pickupSnapshot,
        _idempotency_key: data.idempotencyKey,
      } as never,
    );

    if (error || !bookingId) {
      return { ok: false, error: mapRpcError(error?.message ?? "") };
    }

    const { data: bookingRow } = await supabaseAdmin
      .from("stitching_bookings")
      .select("booking_number")
      .eq("id", String(bookingId))
      .single();

    return {
      ok: true,
      bookingId: String(bookingId),
      bookingNumber: bookingRow?.booking_number ?? "",
    };
  });



/** Customer lists only their own independent stitching bookings */
export const listCustomerStitchingBookings = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ ok: boolean; bookings: StitchingBookingView[]; error?: string }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return { ok: false, bookings: [], error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("stitching_bookings")
      .select(BOOKING_SELECT)
      .eq("customer_id", customerId)
      .eq("booking_type", "customer_fabric")
      .order("created_at", { ascending: false });

    if (error) return { ok: false, bookings: [], error: "ബുക്കിംഗുകൾ ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല" };
    return {
      ok: true,
      bookings: (data ?? []).map((row) => mapBookingRow(row as unknown as Record<string, unknown>)),
    };
  },
);

/** Customer views a single booking (strictly owned by customerId) */
export const getCustomerStitchingBooking = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ bookingId: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<{ ok: boolean; booking?: StitchingBookingView; error?: string }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return { ok: false, error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("stitching_bookings")
      .select(BOOKING_SELECT)
      .eq("id", data.bookingId)
      .eq("customer_id", customerId)
      .maybeSingle();

    if (error || !row) {
      return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    }
    return { ok: true, booking: mapBookingRow(row as unknown as Record<string, unknown>) };
  });

/** Staff/Admin list all stitching bookings */
export const listStaffStitchingBookings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean; bookings: StitchingBookingView[]; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, bookings: [], error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("stitching_bookings")
      .select(BOOKING_SELECT)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) return { ok: false, bookings: [], error: "ബുക്കിംഗുകൾ ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല" };
    return {
      ok: true,
      bookings: (data ?? []).map((row) => mapBookingRow(row as unknown as Record<string, unknown>)),
    };
  });

/** Staff/Admin updates booking status and appends history */
/** Staff/Admin updates booking status and appends history */
export const updateStitchingBookingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateStitchingStatusSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: current } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!current) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };

    if (current.status === data.status) {
      return {
        ok: false,
        error: "ഇതേ സ്റ്റാറ്റസിലാണ് ബുക്കിംഗ് (Booking is already in this status)",
      };
    }

    if (!canTransitionStitchingStatus(current.status, data.status)) {
      return {
        ok: false,
        error: `ഈ സ്റ്റാറ്റസ് മാറ്റം അനുവദനീയമല്ല: ${current.status} → ${data.status} (Invalid status transition)`,
      };
    }

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("stitching_bookings")
      .update({ status: data.status })
      .eq("id", data.bookingId)
      .eq("status", current.status)
      .select("id")
      .maybeSingle();

    if (updateError) return { ok: false, error: "Status മാറ്റാൻ കഴിഞ്ഞില്ല" };
    if (!updated) {
      return {
        ok: false,
        error: "ബുക്കിംഗ് സ്റ്റാറ്റസ് ഇതിനകം മാറിയിരിക്കുന്നു; വീണ്ടും ശ്രമിക്കുക (Status changed concurrently, please refresh)",
      };
    }

    const { error: historyError } = await supabaseAdmin
      .from("stitching_booking_status_history" as never)
      .insert({
        booking_id: data.bookingId,
        from_status: current.status,
        to_status: data.status,
        changed_by_staff_id: context.userId,
        note: data.note ?? null,
      } as never);

    if (historyError) {
      return { ok: false, error: "Status history രേഖപ്പെടുത്താൻ കഴിഞ്ഞില്ല (Could not record status history)" };
    }

    return { ok: true };
  });

/** Staff/Admin records physical fabric receipt (once per booking) */
export const recordFabricReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => recordFabricReceiptSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: current } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!current) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };

    const { data: existingReceipt } = await supabaseAdmin
      .from("stitching_fabric_receipts")
      .select("id")
      .eq("booking_id", data.bookingId)
      .maybeSingle();

    if (existingReceipt) {
      return {
        ok: false,
        error: "ഈ ബുക്കിംഗിന് തുണി രസീത് ഇതിനകം രേഖപ്പെടുത്തിയിട്ടുണ്ട് (Fabric receipt already recorded for this booking)",
      };
    }

    if (!canTransitionStitchingStatus(current.status, "fabric_received")) {
      return {
        ok: false,
        error: `ഈ സ്റ്റാറ്റസിൽ (${current.status}) തുണി രസീത് രേഖപ്പെടുത്താനാകില്ല (Cannot record fabric receipt in current status)`,
      };
    }

    const { error: receiptError } = await supabaseAdmin
      .from("stitching_fabric_receipts" as never)
      .insert({
        booking_id: data.bookingId,
        received_via: data.receivedVia,
        collection_point_id: data.collectionPointId ?? null,
        fabric_condition: data.fabricCondition,
        measured_length_m: data.measuredLengthM ?? null,
        color_notes: data.colorNotes ?? null,
        condition_notes: data.conditionNotes ?? null,
        received_by: context.userId,
        received_at: new Date().toISOString(),
      } as never);

    if (receiptError) {
      if ((receiptError as { code?: string }).code === "23505") {
        return {
          ok: false,
          error: "ഈ ബുക്കിംഗിന് തുണി രസീത് ഇതിനകം രേഖപ്പെടുത്തിയിട്ടുണ്ട് (Fabric receipt already recorded for this booking)",
        };
      }
      return { ok: false, error: "തുണി രസീത് സേവ് ചെയ്യാൻ കഴിഞ്ഞില്ല" };
    }

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("stitching_bookings")
      .update({ status: "fabric_received" })
      .eq("id", data.bookingId)
      .eq("status", current.status)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      return { ok: false, error: "Status മാറ്റാൻ കഴിഞ്ഞില്ല (Could not update status)" };
    }

    const { error: historyError } = await supabaseAdmin
      .from("stitching_booking_status_history" as never)
      .insert({
        booking_id: data.bookingId,
        from_status: current.status,
        to_status: "fabric_received",
        changed_by_staff_id: context.userId,
        note: `Fabric received (${data.fabricCondition})`,
      } as never);

    if (historyError) {
      return { ok: false, error: "Status history രേഖപ്പെടുത്താൻ കഴിഞ്ഞില്ല (Could not record status history)" };
    }

    return { ok: true };
  });



/** Admin list configurable stitching pricing rows */
export const listStaffStitchingPricing = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean; items: StitchingPricingView[]; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, items: [], error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("thaiko_stitching_pricing" as never)
      .select("*")
      .order("pricing_type", { ascending: true })
      .order("effective_from", { ascending: false });

    if (error) return { ok: false, items: [], error: "Pricing ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല" };
    return {
      ok: true,
      items: (data as Array<Record<string, unknown>>).map((row) => ({
        id: String(row["id"]),
        pricingType: row["pricing_type"] as "model" | "category" | "collection",
        modelId: row["model_id"] ? String(row["model_id"]) : null,
        categoryId: row["category_id"] ? String(row["category_id"]) : null,
        collectionMethod: (row["collection_method"] as StitchingPricingView["collectionMethod"]) ?? null,
        baseStitchingPrice: row["base_stitching_price"] != null ? Number(row["base_stitching_price"]) : null,
        collectionCharge: row["collection_charge"] != null ? Number(row["collection_charge"]) : null,
        additionalCharge: Number(row["additional_charge"] ?? 0),
        labelMl: row["label_ml"] ? String(row["label_ml"]) : null,
        labelEn: row["label_en"] ? String(row["label_en"]) : null,
        isActive: Boolean(row["is_active"]),
        effectiveFrom: String(row["effective_from"]),
        effectiveTo: row["effective_to"] ? String(row["effective_to"]) : null,
        notes: row["notes"] ? String(row["notes"]) : null,
      })),
    };
  });

/** Admin create/update configurable stitching pricing row (existing booking snapshots stay unchanged) */
export const upsertStaffStitchingPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => upsertPricingSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; id?: string; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload: Record<string, unknown> = {
      pricing_type: data.pricingType,
      model_id: data.pricingType === "model" ? (data.modelId ?? null) : null,
      category_id: data.pricingType === "category" ? (data.categoryId ?? null) : null,
      collection_method: data.pricingType === "collection" ? (data.collectionMethod ?? null) : null,
      base_stitching_price: data.pricingType === "collection" ? null : (data.baseStitchingPrice ?? null),
      collection_charge: data.pricingType === "collection" ? (data.collectionCharge ?? null) : null,
      additional_charge: data.additionalCharge,
      label_ml: data.labelMl ?? null,
      label_en: data.labelEn ?? null,
      is_active: data.isActive,
      effective_from: data.effectiveFrom ?? new Date().toISOString(),
      effective_to: data.effectiveTo ?? null,
      notes: data.notes ?? null,
    };

    if (data.id) {
      const { error } = await supabaseAdmin
        .from("thaiko_stitching_pricing" as never)
        .update(payload as never)
        .eq("id", data.id);
      if (error) return { ok: false, error: "Pricing അപ്ഡേറ്റ് ചെയ്യാൻ കഴിഞ്ഞില്ല" };
      return { ok: true, id: data.id };
    }

    payload["created_by"] = context.userId;
    const { data: inserted, error } = await supabaseAdmin
      .from("thaiko_stitching_pricing" as never)
      .insert(payload as never)
      .select("id")
      .single();

    if (error || !inserted) return { ok: false, error: "Pricing ചേർക്കാൻ കഴിഞ്ഞില്ല" };
    return { ok: true, id: String((inserted as Record<string, unknown>)["id"]) };
  });

function mapHistoryRow(row: {
  id: string;
  from_status: string | null;
  to_status: string;
  note: string | null;
  created_at: string;
}): StitchingStatusHistoryView {
  return {
    id: row.id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    note: row.note,
    createdAt: row.created_at,
  };
}

function mapReceiptRow(row: {
  id: string;
  received_via: string;
  collection_point_id: string | null;
  fabric_condition: string;
  measured_length_m: number | null;
  color_notes: string | null;
  condition_notes: string | null;
  received_at: string;
}): FabricReceiptView {
  return {
    id: row.id,
    receivedVia: row.received_via as CollectionMethod,
    collectionPointId: row.collection_point_id,
    fabricCondition: row.fabric_condition as FabricCondition,
    measuredLengthM: row.measured_length_m != null ? Number(row.measured_length_m) : null,
    colorNotes: row.color_notes,
    conditionNotes: row.condition_notes,
    receivedAt: row.received_at,
  };
}

/** Customer options for the booking form: published models, customer's locked measurements, pricing preview */
export const listCustomerStitchingOptions = createServerFn({ method: "GET" }).handler(
  async (): Promise<{
    ok: boolean;
    models: StitchingModelOption[];
    measurements: StitchingMeasurementOption[];
    collectionCharges: StitchingCollectionChargeOption[];
    error?: string;
  }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return {
        ok: false,
        models: [],
        measurements: [],
        collectionCharges: [],
        error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)",
      };
    }

    const nowIso = new Date().toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [modelsRes, measurementsRes, pricingRes] = await Promise.all([
            supabaseAdmin
        .from("garment_models")
        .select("id, code, name, category, published_version, data")
        .eq("status", "published")
        .gt("published_version", 0)
        .order("name", { ascending: true }),

      supabaseAdmin
        .from("customer_measurements")
        .select("id, model_id, model_version, unit, measured_at, approved_at")
        .eq("customer_id", customerId)
        .eq("status", "locked")
        .order("measured_at", { ascending: false }),
      supabaseAdmin
        .from("thaiko_stitching_pricing")
        .select(
          "pricing_type, model_id, category_id, collection_method, base_stitching_price, collection_charge, additional_charge, label_ml, label_en, effective_from, effective_to",
        )
        .eq("is_active", true)
        .lte("effective_from", nowIso)
        .order("effective_from", { ascending: false }),
    ]);

    if (modelsRes.error || measurementsRes.error || pricingRes.error) {
      return {
        ok: false,
        models: [],
        measurements: [],
        collectionCharges: [],
        error: "ബുക്കിംഗ് വിവരങ്ങൾ ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല (Could not load booking options)",
      };
    }

    const activePricing = (pricingRes.data ?? []).filter(
      (p) => !p.effective_to || p.effective_to > nowIso,
    );

     const models: StitchingModelOption[] = (modelsRes.data ?? []).map((m) => {
      const savedPricing = readModelPricing(m.data);
      const modelPrice = activePricing.find(
        (p) => p.pricing_type === "model" && p.model_id === m.id && p.base_stitching_price != null,
      );
      const categoryPrice = activePricing.find(
        (p) =>
          p.pricing_type === "category" &&
          p.category_id === m.category &&
          p.base_stitching_price != null,
      );
      const chosen = modelPrice ?? categoryPrice;
      return {
        id: m.id,
        code: m.code,
        name: m.name,
        category: m.category,
        publishedVersion: m.published_version,
        basePrice:
          savedPricing.basePrice != null
            ? savedPricing.basePrice
            : chosen?.base_stitching_price != null
              ? Number(chosen.base_stitching_price)
              : null,
               additionalCharge:
          savedPricing.basePrice != null
            ? savedPricing.additionalCharge
            : chosen
              ? Number(chosen.additional_charge ?? 0)
              : 0,
        isPaidModel: savedPricing.isPaidModel,
        modelPurchaseCharge: savedPricing.modelPurchaseCharge,
      };
    });



    const measurements: StitchingMeasurementOption[] = (measurementsRes.data ?? []).map((r) => ({
      id: r.id,
      modelId: r.model_id,
      modelVersion: r.model_version,
      unit: r.unit,
      measuredAt: r.measured_at,
      approvedAt: r.approved_at,
    }));

    const collectionCharges: StitchingCollectionChargeOption[] = COLLECTION_METHODS.map((method) => {
      const row = activePricing.find(
        (p) => p.pricing_type === "collection" && p.collection_method === method,
      );
      if (row) {
        return {
          collectionMethod: method,
          charge: row.collection_charge != null ? Number(row.collection_charge) : 0,
          additionalCharge: Number(row.additional_charge ?? 0),
          labelMl: row.label_ml,
          labelEn: row.label_en,
          configured: true,
        };
      }
      if (method === "collection_point") {
        return {
          collectionMethod: method,
          charge: 0,
          additionalCharge: 0,
          labelMl: "കളക്ഷൻ പോയിന്റ്",
          labelEn: "Collection Point Drop-off",
          configured: true,
        };
      }
      return {
        collectionMethod: method,
        charge: null,
        additionalCharge: 0,
        labelMl: null,
        labelEn: null,
        configured: false,
      };
    });

    return { ok: true, models, measurements, collectionCharges };
  },
);

/** Customer views a single booking with status timeline and fabric receipt confirmation */
export const getCustomerStitchingBookingDetail = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ bookingId: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<{ ok: boolean; booking?: StitchingBookingDetailView; error?: string }> => {
    const customerId = await resolveCustomerId();
    if (!customerId) {
      return { ok: false, error: "ദയവായി വീണ്ടും സൈൻ ഇൻ ചെയ്യുക (Please sign in again)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("stitching_bookings")
      .select(BOOKING_SELECT)
      .eq("id", data.bookingId)
      .eq("customer_id", customerId)
      .maybeSingle();

    if (error || !row) {
      return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    }

    const [historyRes, receiptRes] = await Promise.all([
      supabaseAdmin
        .from("stitching_booking_status_history")
        .select("id, from_status, to_status, note, created_at")
        .eq("booking_id", data.bookingId)
        .order("created_at", { ascending: true }),
      supabaseAdmin
        .from("stitching_fabric_receipts")
        .select(
          "id, received_via, collection_point_id, fabric_condition, measured_length_m, color_notes, condition_notes, received_at",
        )
        .eq("booking_id", data.bookingId)
        .maybeSingle(),
    ]);

    return {
      ok: true,
      booking: {
        ...mapBookingRow(row as unknown as Record<string, unknown>),
        history: (historyRes.data ?? []).map(mapHistoryRow),
        fabricReceipt: receiptRes.data ? mapReceiptRow(receiptRes.data) : null,
      },
    };
  });

/** Admin lists all collection points (including inactive) */
export const listStaffCollectionPoints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean; points: AdminCollectionPointView[]; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, points: [], error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("thaiko_collection_points")
      .select(
        "id, name_ml, name_en, panchayath_id, ward_number, address, contact_phone, opening_hours, is_active, sort_order, created_at, updated_at",
      )
      .order("sort_order", { ascending: true })
      .order("name_en", { ascending: true });

    if (error || !data) {
      return { ok: false, points: [], error: "കളക്ഷൻ പോയിന്റുകൾ ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല" };
    }

    return {
      ok: true,
      points: data.map((row) => ({
        id: row.id,
        nameMl: row.name_ml,
        nameEn: row.name_en,
        panchayathId: row.panchayath_id,
        wardNumber: row.ward_number,
        address: row.address,
        contactPhone: row.contact_phone,
        openingHours: row.opening_hours,
        isActive: row.is_active,
        sortOrder: row.sort_order,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
    };
  });

/** Admin creates or updates a collection point */
export const upsertStaffCollectionPoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => upsertCollectionPointSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; id?: string; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, error: "അനുമതിയില്ല (Access denied)" };

    const phone = data.contactPhone ? (normalizeMobile(data.contactPhone) ?? data.contactPhone.trim()) : null;
    const payload = {
      name_ml: data.nameMl,
      name_en: data.nameEn,
      panchayath_id: data.panchayathId ?? null,
      ward_number: data.wardNumber ?? null,
      address: data.address,
      contact_phone: phone,
      opening_hours: data.openingHours?.trim() || null,
      is_active: data.isActive,
      sort_order: data.sortOrder,
    };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("thaiko_collection_points")
        .update(payload)
        .eq("id", data.id);
      if (error) return { ok: false, error: "കളക്ഷൻ പോയിന്റ് അപ്ഡേറ്റ് ചെയ്യാൻ കഴിഞ്ഞില്ല" };
      return { ok: true, id: data.id };
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("thaiko_collection_points")
      .insert(payload)
      .select("id")
      .single();

    if (error || !inserted) return { ok: false, error: "കളക്ഷൻ പോയിന്റ് ചേർക്കാൻ കഴിഞ്ഞില്ല" };
    return { ok: true, id: inserted.id };
  });

/** Admin views a single booking with status timeline and fabric receipt */
export const getStaffStitchingBookingDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ bookingId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; booking?: StitchingBookingDetailView; error?: string }> => {
    const allowed = await assertStaffStitchingAccess(context.supabase, context.userId);
    if (!allowed) return { ok: false, error: "അനുമതിയില്ല (Access denied)" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("stitching_bookings")
      .select(BOOKING_SELECT)
      .eq("id", data.bookingId)
      .maybeSingle();

    if (error || !row) {
      return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    }

    const [historyRes, receiptRes, measurementRes] = await Promise.all([
      supabaseAdmin
        .from("stitching_booking_status_history")
        .select("id, from_status, to_status, note, created_at")
        .eq("booking_id", data.bookingId)
        .order("created_at", { ascending: true }),
      supabaseAdmin
        .from("stitching_fabric_receipts")
        .select(
          "id, received_via, collection_point_id, fabric_condition, measured_length_m, color_notes, condition_notes, received_at",
        )
        .eq("booking_id", data.bookingId)
        .maybeSingle(),
      row.measurement_id
        ? supabaseAdmin
            .from("customer_measurements")
            .select("id, model_id, model_version, unit, values, notes, status, measured_by, measured_at")
            .eq("id", row.measurement_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const measRow = measurementRes.data;
    const resolvedModelId = row.model_id ?? measRow?.model_id ?? null;

    const profileIds = Array.from(
      new Set(
        [row.assigned_measurement_expert_id, measRow?.measured_by].filter(
          (v): v is string => typeof v === "string" && v.length > 0,
        ),
      ),
    );

    const [modelRes, profilesRes] = await Promise.all([
      resolvedModelId
        ? supabaseAdmin
            .from("garment_models")
            .select("id, code, name, data")
            .eq("id", resolvedModelId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      profileIds.length > 0
        ? supabaseAdmin.from("profiles").select("id, full_name").in("id", profileIds)
        : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null }> }),
    ]);

    const nameById = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      if (p.full_name) nameById.set(p.id, p.full_name);
    }

    const modelRow = modelRes.data;
    const pointById = new Map(
      readExpertMeasurementPoints(modelRow?.data).map((pt) => [pt.id, pt]),
    );

    let measurement: StitchingMeasurementDetailView | null = null;
    if (measRow) {
      const rawValues = isJsonRecord(measRow.values) ? measRow.values : {};
      const values: StitchingMeasurementValueView[] = [];
      for (const [key, val] of Object.entries(rawValues)) {
        if (val == null || String(val).trim() === "") continue;
        const point = pointById.get(key);
        values.push({
          id: key,
          nameMl: point?.nameMl ?? key,
          nameEn: point?.name ?? key,
          value: String(val),
          unit: point?.unit ?? measRow.unit,
        });
      }
      measurement = {
        id: measRow.id,
        modelId: measRow.model_id ?? null,
        modelVersion: measRow.model_version ?? null,
        status: measRow.status,
        unit: measRow.unit,
        measuredAt: measRow.measured_at ?? null,
        measuredByName: measRow.measured_by ? (nameById.get(measRow.measured_by) ?? null) : null,
        notes: measRow.notes ?? null,
        values,
      };
    }

    return {
      ok: true,
      booking: {
        ...mapBookingRow(row as unknown as Record<string, unknown>),
        history: (historyRes.data ?? []).map(mapHistoryRow),
        fabricReceipt: receiptRes.data ? mapReceiptRow(receiptRes.data) : null,
        modelName: modelRow?.name ?? null,
        modelCode: modelRow?.code ?? null,
        assignedExpertName: row.assigned_measurement_expert_id
          ? (nameById.get(row.assigned_measurement_expert_id) ?? null)
          : null,
        measurement,
      },
    };
  });

async function getCallerRoles(
  supabase: { from: (t: "user_roles") => unknown },
  userId: string,
): Promise<AppRole[]> {
  const client = supabase as {
    from: (t: "user_roles") => {
      select: (c: string) => {
        eq: (col: string, val: string) => Promise<{ data: Array<{ role: string }> | null }>;
      };
    };
  };
  const { data } = await client.from("user_roles").select("role").eq("user_id", userId);
  return (data ?? []).map((r) => r.role as AppRole);
}

async function enrichBookings(
  rows: Array<Record<string, unknown>>,
): Promise<StitchingBookingView[]> {
  const mapped = rows.map(mapBookingRow);
  if (mapped.length === 0) return mapped;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const panchayathIds = Array.from(
    new Set(mapped.map((b) => b.panchayathId).filter((v): v is string => Boolean(v))),
  );
  const customerIds = Array.from(
    new Set(mapped.map((b) => b.customerId).filter((v): v is string => Boolean(v))),
  );
  const staffIds = Array.from(
    new Set(
      mapped
        .flatMap((b) => [b.assignedMeasurementExpertId, b.assignedTailorId])
        .filter((v): v is string => Boolean(v)),
    ),
  );
  const modelIds = Array.from(
    new Set(mapped.map((b) => b.modelId).filter((v): v is string => Boolean(v))),
  );

  const [panchayathRes, customerRes, staffRes, modelRes] = await Promise.all([
    panchayathIds.length > 0
      ? supabaseAdmin.from("panchayaths").select("id, name").in("id", panchayathIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    customerIds.length > 0
      ? supabaseAdmin.from("customers").select("id, full_name, phone").in("id", customerIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string; phone: string | null }> }),
    staffIds.length > 0
      ? supabaseAdmin.from("profiles").select("id, full_name").in("id", staffIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string }> }),
    modelIds.length > 0
      ? supabaseAdmin.from("garment_models").select("id, name, code").in("id", modelIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; code: string }> }),
  ]);

  const panchayathMap = new Map((panchayathRes.data ?? []).map((p) => [p.id, p.name]));
  const customerMap = new Map(
    (customerRes.data ?? []).map((c) => [c.id, { name: c.full_name, phone: c.phone }]),
  );
  const staffMap = new Map((staffRes.data ?? []).map((s) => [s.id, s.full_name]));
  const modelMap = new Map(
    (modelRes.data ?? []).map((m) => [m.id, { name: m.name, code: m.code }]),
  );

  return mapped.map((b) => {
    const cust = b.customerId ? customerMap.get(b.customerId) : undefined;
    const model = b.modelId ? modelMap.get(b.modelId) : undefined;
    return {
      ...b,
      panchayathName: b.panchayathId ? (panchayathMap.get(b.panchayathId) ?? null) : null,
      customerName: cust?.name ?? null,
      customerPhone: cust?.phone ?? null,
      modelName: model?.name ?? null,
      modelCode: model?.code ?? null,
      assignedMeasurementExpertName: b.assignedMeasurementExpertId
        ? (staffMap.get(b.assignedMeasurementExpertId) ?? null)
        : null,
      assignedTailorName: b.assignedTailorId ? (staffMap.get(b.assignedTailorId) ?? null) : null,
    };
  });
}

/** List measurement experts and tailors in the same panchayath */
export const listPanchayathStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ panchayathId: z.string().uuid() }).parse(input),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      ok: boolean;
      experts: PanchayathStaffOption[];
      tailors: PanchayathStaffOption[];
      error?: string;
    }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      const isAdmin = canManageStitching(roles);
      const isExpert = roles.includes("measurement_expert");
      if (!isAdmin && !isExpert) {
        return { ok: false, experts: [], tailors: [], error: "അനുമതിയില്ല (Forbidden)" };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      if (!isAdmin && isExpert) {
        const { data: meProfile } = await supabaseAdmin
          .from("profiles")
          .select("panchayath_id")
          .eq("id", context.userId)
          .maybeSingle();
        if (meProfile?.panchayath_id !== data.panchayathId) {
          return {
            ok: false,
            experts: [],
            tailors: [],
            error: "നിങ്ങളുടെ പഞ്ചായത്തിലെ ജീവനക്കാരെ മാത്രമേ കാണാനാകൂ (Panchayath mismatch)",
          };
        }
      }

      const { data: profiles } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, phone, panchayath_id")
        .eq("panchayath_id", data.panchayathId)
        .order("full_name", { ascending: true });

      const staffList = profiles ?? [];
      if (staffList.length === 0) return { ok: true, experts: [], tailors: [] };

      const { data: roleRows } = await supabaseAdmin
        .from("user_roles")
        .select("user_id, role")
        .in(
          "user_id",
          staffList.map((s) => s.id),
        );

      const experts: PanchayathStaffOption[] = [];
      const tailors: PanchayathStaffOption[] = [];

      for (const s of staffList) {
        const userRoles = (roleRows ?? [])
          .filter((r) => r.user_id === s.id)
          .map((r) => String(r.role));
        if (userRoles.includes("measurement_expert")) {
          experts.push({
            id: s.id,
            fullName: s.full_name,
            phone: s.phone,
            panchayathId: s.panchayath_id,
            role: "measurement_expert",
          });
        }
        if (userRoles.includes("tailor")) {
          tailors.push({
            id: s.id,
            fullName: s.full_name,
            phone: s.phone,
            panchayathId: s.panchayath_id,
            role: "tailor",
          });
        }
      }

      return { ok: true, experts, tailors };
    },
  );

/** Admin assigns a same-panchayath Measurement Expert to a booking */
export const assignMeasurementExpert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => assignMeasurementExpertSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    if (!canManageStitching(roles)) {
      return { ok: false, error: "അഡ്മിൻ അനുമതി ആവശ്യമാണ് (Admin only)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, panchayath_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!booking.panchayath_id) {
      return { ok: false, error: "ഈ ബുക്കിംഗിന് പഞ്ചായത്ത് നൽകിയിട്ടില്ല (Booking has no panchayath)" };
    }

    const [expertProfileRes, expertRolesRes] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id, panchayath_id, full_name")
        .eq("id", data.expertId)
        .maybeSingle(),
      supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", data.expertId),
    ]);

    const expertProfile = expertProfileRes.data;
    const expertHasRole = (expertRolesRes.data ?? []).some((r) => r.role === "measurement_expert");
    if (!expertProfile || !expertHasRole) {
      return { ok: false, error: "സാധുവായ മെഷർമെന്റ് എക്സ്പെർട്ട് അല്ല (Invalid expert)" };
    }
    if (expertProfile.panchayath_id !== booking.panchayath_id) {
      return {
        ok: false,
        error: "ഒരേ പഞ്ചായത്തിലെ എക്സ്പെർട്ടിനെ മാത്രമേ നിയോഗിക്കാനാകൂ (Expert must belong to the same panchayath)",
      };
    }

    const nextStatus = booking.status === "pending" ? "expert_assigned" : booking.status;

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        assigned_measurement_expert_id: data.expertId,
        measurement_expert_accepted_at: null,
        status: nextStatus,
      } as never)
      .eq("id", data.bookingId)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      console.error("assignMeasurementExpert: booking update failed", {
        bookingId: data.bookingId,
        expertId: data.expertId,
        code: updateError?.code,
        message: updateError?.message,
        details: updateError?.details,
      });
      const code = updateError?.code ?? "NO_ROW";
      return {
        ok: false,
        error: `എക്സ്പെർട്ടിനെ നിയോഗിക്കാൻ കഴിഞ്ഞില്ല (Could not assign expert) [${code}]`,
      };
    }

    const { error: historyError } = await supabaseAdmin
      .from("stitching_booking_status_history")
      .insert({
        booking_id: data.bookingId,
        from_status: booking.status,
        to_status: nextStatus,
        changed_by_staff_id: context.userId,
        note: data.note ?? `Assigned measurement expert: ${expertProfile.full_name}`,
      });
    if (historyError) {
      console.error("assignMeasurementExpert: history insert failed", {
        bookingId: data.bookingId,
        code: historyError.code,
        message: historyError.message,
      });
    }

    return { ok: true };
  });

/** List bookings for the Measurement Expert dashboard (strictly scoped by panchayath for experts) */
/** List bookings for the Measurement Expert dashboard (strictly scoped by panchayath for experts) */
/** List bookings for the Measurement Expert dashboard (strictly scoped by panchayath for experts) */
export const listExpertBookings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      ok: boolean;
      bookings: StitchingBookingView[];
      available: StitchingBookingView[];
      models: ExpertModelSummary[];
      error?: string;
    }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      const isAdmin = canManageStitching(roles);
      const isExpert = roles.includes("measurement_expert");
      if (!isAdmin && !isExpert) {
        return {
          ok: false,
          bookings: [],
          available: [],
          models: [],
          error: "അനുമതിയില്ല (Forbidden)",
        };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // 1) Assigned / accepted bookings
      let query = supabaseAdmin
        .from("stitching_bookings")
        .select(BOOKING_SELECT)
        .order("created_at", { ascending: false })
        .limit(100);

      if (!isAdmin) {
        query = query.eq("assigned_measurement_expert_id", context.userId);
      } else {
        query = query.not("assigned_measurement_expert_id", "is", null);
      }

      const { data: rows, error } = await query;
      if (error || !rows) {
        return {
          ok: false,
          bookings: [],
          available: [],
          models: [],
          error: "വിവരങ്ങൾ ലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Failed to load)",
        };
      }

      const enriched = await enrichBookings(rows as unknown as Array<Record<string, unknown>>);

      // 2) Available unassigned pending bookings in the same panchayath (PII stripped)
      let expertPanchayathId: string | null = null;
      if (!isAdmin) {
        const { data: profile } = await supabaseAdmin
          .from("profiles")
          .select("panchayath_id")
          .eq("id", context.userId)
          .maybeSingle();
        expertPanchayathId = profile?.panchayath_id ?? null;
      }

      let available: StitchingBookingView[] = [];
      if (isAdmin || expertPanchayathId) {
        let availQuery = supabaseAdmin
          .from("stitching_bookings")
          .select(BOOKING_SELECT)
          .eq("status", "pending")
          .is("assigned_measurement_expert_id", null)
          .order("created_at", { ascending: false })
          .limit(50);

        if (!isAdmin && expertPanchayathId) {
          availQuery = availQuery.eq("panchayath_id", expertPanchayathId);
        }

        const { data: availRows, error: availErr } = await availQuery;
        if (!availErr && availRows) {
          const availEnriched = await enrichBookings(
            availRows as unknown as Array<Record<string, unknown>>,
          );
          available = availEnriched.map((b) => ({
            ...b,
            customerId: null,
            customerName: null,
            customerPhone: null,
            pickupAddressSnapshot: null,
            customerNotes: null,
          }));
        }
      }

      // 3) Published garment models for the dashboard overview
      const { data: modelRows } = await supabaseAdmin
        .from("garment_models")
        .select("id, code, name, category, published_version")
        .eq("status", "published")
        .order("name", { ascending: true });

      const models: ExpertModelSummary[] = (modelRows ?? []).map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        category: m.category,
        publishedVersion: m.published_version,
      }));

      return { ok: true, bookings: enriched, available, models };
    },
  );

/** Assigned Measurement Expert accepts a measurement request (or claims a pending same-panchayath booking) */
export const acceptExpertBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => acceptExpertBookingSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isExpert = roles.includes("measurement_expert");
    if (!isAdmin && !isExpert) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
            .select("id, status, panchayath_id, assigned_measurement_expert_id, cutting_verified_at")

      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };

    const nowIso = new Date().toISOString();

    // Case A: Claiming an unassigned pending booking from the same panchayath
    if (booking.status === "pending" && !booking.assigned_measurement_expert_id) {
      if (!isAdmin) {
        const { data: profile } = await supabaseAdmin
          .from("profiles")
          .select("panchayath_id")
          .eq("id", context.userId)
          .maybeSingle();

        if (!profile?.panchayath_id || profile.panchayath_id !== booking.panchayath_id) {
          return {
            ok: false,
            error: "ഈ പഞ്ചായത്തിലെ ബുക്കിംഗ് സ്വീകരിക്കാൻ അനുമതിയില്ല (Different panchayath)",
          };
        }
      }

      const { data: claimed, error: claimErr } = await supabaseAdmin
        .from("stitching_bookings")
        .update({
          assigned_measurement_expert_id: context.userId,
          measurement_expert_accepted_at: nowIso,
          status: "measurement_in_progress",
        } as never)
        .eq("id", data.bookingId)
        .eq("status", "pending")
        .is("assigned_measurement_expert_id", null)
        .select("id")
        .maybeSingle();

      if (claimErr) {
        return { ok: false, error: "സ്വീകരിക്കാൻ കഴിഞ്ഞില്ല (Could not accept booking)" };
      }
      if (!claimed) {
        return {
          ok: false,
          error: "ഈ ബുക്കിംഗ് മറ്റൊരു എക്സ്പെർട്ട് ഇതിനകം സ്വീകരിച്ചു (Already accepted by another expert)",
        };
      }

      await supabaseAdmin.from("stitching_booking_status_history").insert({
        booking_id: data.bookingId,
        from_status: "pending",
        to_status: "measurement_in_progress",
        changed_by_staff_id: context.userId,
        note: "Measurement expert accepted pending booking",
      });

      return { ok: true };
    }

    // Case B: Accepting an already-assigned booking
    if (!isAdmin && booking.assigned_measurement_expert_id !== context.userId) {
      return { ok: false, error: "ഈ ബുക്കിംഗ് നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }
    if (!canTransitionStitchingStatus(booking.status, "measurement_in_progress")) {
      return { ok: false, error: "ഈ സ്റ്റാറ്റസിൽ സ്വീകരിക്കാനാവില്ല (Invalid status transition)" };
    }

    const { error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        measurement_expert_accepted_at: nowIso,
        status: "measurement_in_progress",
      } as never)
      .eq("id", data.bookingId);

    if (error) {
      return { ok: false, error: "സ്വീകരിക്കാൻ കഴിഞ്ഞില്ല (Could not accept booking)" };
    }

    await supabaseAdmin.from("stitching_booking_status_history").insert({
      booking_id: data.bookingId,
      from_status: booking.status,
      to_status: "measurement_in_progress",
      changed_by_staff_id: context.userId,
      note: "Measurement expert accepted the request",
    });

    return { ok: true };
  });

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readImageString(images: Record<string, unknown>, key: string): string {
  const value = images[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : "";
}

function readExpertModelImages(raw: unknown): ExpertModelImages {
  if (!isJsonRecord(raw)) return { main: "", front: "", back: "", side: "" };
  const images = raw["images"];
  if (!isJsonRecord(images)) return { main: "", front: "", back: "", side: "" };
  return {
    main: readImageString(images, "main"),
    front: readImageString(images, "front"),
    back: readImageString(images, "back"),
    side: readImageString(images, "side"),
  };
}

function readExpertModelImage(raw: unknown): string | null {
  const images = readExpertModelImages(raw);
  return images.main || images.front || images.back || images.side || null;
}
function readModelPricing(raw: unknown): {
  basePrice: number | null;
  additionalCharge: number;
  isPaidModel: boolean;
  modelPurchaseCharge: number;
  notes: string | null;
} {
  if (!isJsonRecord(raw)) {
    return {
      basePrice: null,
      additionalCharge: 0,
      isPaidModel: false,
      modelPurchaseCharge: 0,
      notes: null,
    };
  }
  const pricing = raw["pricing"];
  if (!isJsonRecord(pricing)) {
    return {
      basePrice: null,
      additionalCharge: 0,
      isPaidModel: false,
      modelPurchaseCharge: 0,
      notes: null,
    };
  }
  const baseRaw = pricing["baseStitchingPrice"];
  const addRaw = pricing["additionalCharge"];
  const purchaseRaw = pricing["modelPurchaseCharge"];
  const isPaidRaw = pricing["isPaidModel"];
  const notesRaw = pricing["notes"];
  const validPurchase =
    typeof purchaseRaw === "number" && Number.isFinite(purchaseRaw) && purchaseRaw >= 0
      ? purchaseRaw
      : 0;
  const isPaidModel = isPaidRaw === true || validPurchase > 0;
  return {
    basePrice:
      typeof baseRaw === "number" && Number.isFinite(baseRaw) && baseRaw >= 0 ? baseRaw : null,
    additionalCharge:
      typeof addRaw === "number" && Number.isFinite(addRaw) && addRaw >= 0 ? addRaw : 0,
    isPaidModel,
    modelPurchaseCharge: isPaidModel ? validPurchase : 0,
    notes: typeof notesRaw === "string" && notesRaw.trim() ? notesRaw.trim() : null,
  };
}


function readExpertMeasurementPoints(raw: unknown): ExpertMeasurementPoint[] {
  if (!isJsonRecord(raw) || !Array.isArray(raw["measurements"])) return [];
  const points: ExpertMeasurementPoint[] = [];
  for (const item of raw["measurements"]) {
    if (!isJsonRecord(item)) continue;
    if (
      typeof item["id"] !== "string" ||
      typeof item["name"] !== "string" ||
      typeof item["nameMl"] !== "string" ||
      typeof item["bodyArea"] !== "string" ||
      (item["unit"] !== "inch" && item["unit"] !== "cm") ||
      typeof item["required"] !== "boolean"
    ) {
      continue;
    }
    points.push({
      id: item["id"],
      name: item["name"],
      nameMl: item["nameMl"],
      bodyArea: item["bodyArea"],
      unit: item["unit"],
      required: item["required"],
      instructionEn: typeof item["instructionEn"] === "string" ? item["instructionEn"] : "",
      instructionMl: typeof item["instructionMl"] === "string" ? item["instructionMl"] : "",
      referenceImage:
        typeof item["referenceImage"] === "string" ? item["referenceImage"].trim() : "",
      videoUrl: typeof item["videoUrl"] === "string" ? item["videoUrl"].trim() : "",
    });
  }
  return points;
}


/** Load published models + customer measurements for completing a booking measurement */
export const getExpertBookingOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ customerId: z.string().uuid() }).parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{ ok: boolean; options: ExpertBookingOptions; error?: string }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      if (!canManageStitching(roles) && !roles.includes("measurement_expert")) {
        return {
          ok: false,
          options: { models: [], measurements: [] },
          error: "അനുമതിയില്ല (Forbidden)",
        };
      }



      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [modelsRes, measRes] = await Promise.all([
        supabaseAdmin
          .from("garment_models")
          .select("id, code, name, published_version, data")
          .eq("status", "published")
          .order("name", { ascending: true }),
        supabaseAdmin
          .from("customer_measurements")
          .select("id, model_id, model_version, unit, status, measured_at, values, notes")
          .eq("customer_id", data.customerId)
          .order("measured_at", { ascending: false }),
      ]);

      return {
        ok: true,
        options: {
                          models: (modelsRes.data ?? []).map((m) => {
            const pricing = readModelPricing(m.data);
            return {
              id: m.id,
              code: m.code,
              name: m.name,
              publishedVersion: m.published_version ?? 1,
                           basePrice: pricing.basePrice,
              additionalCharge: pricing.additionalCharge,
              isPaidModel: pricing.isPaidModel,
              modelPurchaseCharge: pricing.modelPurchaseCharge,
              pricingNotes: pricing.notes,

              imageUrl: readExpertModelImage(m.data),
              images: readExpertModelImages(m.data),
              measurementPoints: readExpertMeasurementPoints(m.data),
            };
          }),


          measurements: (measRes.data ?? []).map((m) => ({
            id: m.id,
            modelId: m.model_id,
            modelVersion: m.model_version,
            unit: m.unit,
            status: m.status,
            measuredAt: m.measured_at,
            values: isJsonRecord(m.values) ? m.values : {},
            notes: m.notes ?? null,
          })),
        },
      };
    },
  );

/** Assigned Measurement Expert uses existing OR saves new measurement and completes booking */
export const completeExpertMeasurement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => completeExpertMeasurementSchema.parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{ ok: boolean; measurementId?: string; error?: string }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      const isAdmin = canManageStitching(roles);
      const isExpert = roles.includes("measurement_expert");
      if (!isAdmin && !isExpert) {
        return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
           const { data: booking } = await supabaseAdmin
        .from("stitching_bookings")
        .select(
          "id, customer_id, status, assigned_measurement_expert_id, quantity, collection_charge, additional_charges, pricing_snapshot",
        )
        .eq("id", data.bookingId)
        .maybeSingle();


      if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
      if (!booking.customer_id) {
        return { ok: false, error: "കസ്റ്റമർ വിവരം ലഭ്യമല്ല (Customer missing)" };
      }
      if (!isAdmin && booking.assigned_measurement_expert_id !== context.userId) {
        return { ok: false, error: "ഈ ബുക്കിംഗ് നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
      }
      if (!canTransitionStitchingStatus(booking.status, "measurement_completed")) {
        return {
          ok: false,
          error: "ആദ്യം അഭ്യർത്ഥന സ്വീകരിക്കുക (Accept the request before completing measurement)",
        };
      }

      let finalModelId = data.modelId;
      let finalModelVersion = data.modelVersion;
      let finalMeasurementId = "";

      if (data.mode === "existing") {
        const { data: existingMeas } = await supabaseAdmin
          .from("customer_measurements")
          .select("id, customer_id, model_id, model_version")
          .eq("id", data.measurementId)
          .maybeSingle();

        if (!existingMeas || existingMeas.customer_id !== booking.customer_id) {
          return {
            ok: false,
            error: "തിരഞ്ഞെടുത്ത അളവ് ഈ ഉപഭോക്താവിന്റേതല്ല (Measurement does not belong to customer)",
          };
        }

        finalMeasurementId = existingMeas.id;
        finalModelId = existingMeas.model_id;
        finalModelVersion = existingMeas.model_version;
      } else {
        const { data: model } = await supabaseAdmin
          .from("garment_models")
          .select("id, published_version, status, data")
          .eq("id", data.modelId)
          .maybeSingle();

        if (!model || model.status !== "published") {
          return { ok: false, error: "സാധുവായ Published മോഡൽ തിരഞ്ഞെടുക്കുക (Select a published model)" };
        }

        const points = readExpertMeasurementPoints(model.data);
        const cleanedValues: Record<string, string> = {};
        for (const p of points) {
          const val = (data.values[p.id] ?? "").trim();
          if (p.required && !val) {
            return {
              ok: false,
              error: `ആവശ്യമായ അളവ് നൽകുക: ${p.nameMl} (${p.name})`,
            };
          }
          if (val) {
            cleanedValues[p.id] = val;
          }
        }

        // Preserve any extra keys submitted
        for (const [k, v] of Object.entries(data.values)) {
          const trimmed = v.trim();
          if (trimmed && !(k in cleanedValues)) {
            cleanedValues[k] = trimmed;
          }
        }

        const now = new Date().toISOString();
        const { data: insertedMeas, error: insertError } = await supabaseAdmin
          .from("customer_measurements")
          .insert({
            customer_id: booking.customer_id,
            model_id: model.id,
            model_version: model.published_version ?? data.modelVersion,
            unit: data.unit,
            values: cleanedValues as never,
            notes: data.notes?.trim() || null,
         
            status: "locked",

            measured_by: context.userId,
            measured_at: now,
            approved_by: context.userId,
            approved_at: now,
            created_at: now,
            updated_at: now,
          })
          .select("id")
          .single();

        if (insertError || !insertedMeas) {
          return {
            ok: false,
            error: "പുതിയ അളവ് കസ്റ്റമർ പ്രൊഫൈലിൽ സേവ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Could not save measurement)",
          };
        }

        finalMeasurementId = insertedMeas.id;
        finalModelId = model.id;
        finalModelVersion = model.published_version ?? data.modelVersion;
      }

           const { data: finalModelRow } = await supabaseAdmin
        .from("garment_models")
        .select("data")
        .eq("id", finalModelId)
        .maybeSingle();
      const modelPricing = readModelPricing(finalModelRow?.data);

            const qty = Math.max(1, Number(booking.quantity ?? 1));
      const collectionCharge = Number(booking.collection_charge ?? 0);
      const modelPurchaseCharge = modelPricing.isPaidModel ? modelPricing.modelPurchaseCharge : 0;
      const additionalCharges =
        modelPricing.additionalCharge > 0
          ? modelPricing.additionalCharge
          : Number(booking.additional_charges ?? 0);
      const totalAmount =
        Number(data.stitchingPrice) * qty +
        modelPurchaseCharge +
        collectionCharge +
        additionalCharges;

      const existingSnapshot = isJsonRecord(booking.pricing_snapshot) ? booking.pricing_snapshot : {};
      const nextSnapshot = {
        ...existingSnapshot,
        source: modelPricing.basePrice != null ? "model_pricing" : "expert_manual",
        model_base_stitching_price: modelPricing.basePrice,
        is_paid_model: modelPricing.isPaidModel,
        model_purchase_charge: modelPurchaseCharge,
        stitching_price: Number(data.stitchingPrice),
        additional_charges: additionalCharges,
        collection_charge: collectionCharge,
        quantity: qty,
        pricing_verified: true,
        pricing_verified_by: context.userId,
        pricing_verified_at: new Date().toISOString(),
      };

      const { error } = await supabaseAdmin
        .from("stitching_bookings")
        .update({
          model_id: finalModelId,
          model_version: finalModelVersion,
          measurement_id: finalMeasurementId,
          stitching_price: data.stitchingPrice,
          additional_charges: additionalCharges,
          total_amount: totalAmount,
          pricing_snapshot: nextSnapshot as never,
          status: "measurement_completed",
        } as never)
        .eq("id", data.bookingId);

      if (error) {
        return { ok: false, error: "അളവ് വിവരങ്ങൾ സേവ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Could not save measurement)" };
      }

      await supabaseAdmin.from("stitching_booking_status_history").insert({
        booking_id: data.bookingId,
        from_status: booking.status,
        to_status: "measurement_completed",
        changed_by_staff_id: context.userId,
        note:
          data.note ??
          `Measurement completed (${data.mode}): ${finalModelId} (v${finalModelVersion}), ₹${data.stitchingPrice} × ${qty} (pricing verified)`,
      });


      return { ok: true, measurementId: finalMeasurementId };
    },
  );

    



/** Admin OR assigned Measurement Expert assigns a same-panchayath Tailor */
export const assignTailor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => assignTailorSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isExpert = roles.includes("measurement_expert");
    if (!isAdmin && !isExpert) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, panchayath_id, assigned_measurement_expert_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!booking.panchayath_id) {
      return { ok: false, error: "ഈ ബുക്കിംഗിന് പഞ്ചായത്ത് നൽകിയിട്ടില്ല (Booking has no panchayath)" };
    }
    if (!isAdmin && booking.assigned_measurement_expert_id !== context.userId) {
      return { ok: false, error: "ഈ ബുക്കിംഗ് നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }

    const [tailorProfileRes, tailorRolesRes] = await Promise.all([
      supabaseAdmin
        .from("profiles")
        .select("id, panchayath_id, full_name")
        .eq("id", data.tailorId)
        .maybeSingle(),
      supabaseAdmin.from("user_roles").select("role").eq("user_id", data.tailorId),
    ]);

    const tailorProfile = tailorProfileRes.data;
    const tailorHasRole = (tailorRolesRes.data ?? []).some((r) => r.role === "tailor");
    if (!tailorProfile || !tailorHasRole) {
      return { ok: false, error: "സാധുവായ ടെയ്‌ലർ അല്ല (Invalid tailor)" };
    }
    if (tailorProfile.panchayath_id !== booking.panchayath_id) {
      return {
        ok: false,
        error: "ഒരേ പഞ്ചായത്തിലെ ടെയ്‌ലറെ മാത്രമേ നിയോഗിക്കാനാകൂ (Tailor must belong to the same panchayath)",
      };
    }

    const nextStatus =
      booking.status === "measurement_completed" ||
      booking.status === "awaiting_customer_approval" ||
      booking.status === "confirmed" ||
      booking.status === "fabric_received" ||
      booking.status === "measurement_verified"
        ? "tailor_assigned"
        : booking.status;

    const { data: updated, error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        assigned_tailor_id: data.tailorId,
        tailor_assigned_by: context.userId,
        tailor_assigned_at: new Date().toISOString(),
        status: nextStatus,
      } as never)
      .eq("id", data.bookingId)
      .select("id")
      .maybeSingle();

    if (error || !updated) {
      console.error("assignTailor: booking update failed", {
        bookingId: data.bookingId,
        tailorId: data.tailorId,
        code: error?.code,
        message: error?.message,
        details: error?.details,
      });
      const code = error?.code ?? "NO_ROW";
      return {
        ok: false,
        error: `ടെയ്‌ലറെ നിയോഗിക്കാൻ കഴിഞ്ഞില്ല (Could not assign tailor) [${code}]`,
      };
    }

    const { error: historyError } = await supabaseAdmin
      .from("stitching_booking_status_history")
      .insert({
        booking_id: data.bookingId,
        from_status: booking.status,
        to_status: nextStatus,
        changed_by_staff_id: context.userId,
        note: data.note ?? `Assigned tailor: ${tailorProfile.full_name}`,
      });
    if (historyError) {
      console.error("assignTailor: history insert failed", {
        bookingId: data.bookingId,
        code: historyError.code,
        message: historyError.message,
      });
    }

    return { ok: true };
  });

/** List stitching jobs for the Tailor dashboard */
export const listTailorBookings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{ ok: boolean; bookings: StitchingBookingView[]; error?: string }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      const isAdmin = canManageStitching(roles);
      const isTailor = roles.includes("tailor");
      if (!isAdmin && !isTailor) {
        return { ok: false, bookings: [], error: "അനുമതിയില്ല (Forbidden)" };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let query = supabaseAdmin
        .from("stitching_bookings")
        .select(BOOKING_SELECT)
        .order("updated_at", { ascending: false })
        .limit(100);

      if (!isAdmin) {
        query = query.eq("assigned_tailor_id", context.userId);
      } else {
        query = query.not("assigned_tailor_id", "is", null);
      }

      const { data: rows, error } = await query;
      if (error || !rows) {
        return { ok: false, bookings: [], error: "ജോലികൾ ലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Failed to load)" };
      }

      const enriched = await enrichBookings(rows as unknown as Array<Record<string, unknown>>);
      return { ok: true, bookings: enriched };
    },
  );

/** Assigned Tailor advances stitching job status */
export const updateTailorJobStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateTailorJobStatusSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isTailor = roles.includes("tailor");
    if (!isAdmin && !isTailor) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, assigned_tailor_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!isAdmin && booking.assigned_tailor_id !== context.userId) {
      return { ok: false, error: "ഈ ജോലി നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }
    if (!canTransitionStitchingStatus(booking.status, data.status)) {
      return { ok: false, error: "ഈ സ്റ്റാറ്റസ് മാറ്റം അനുവദനീയമല്ല (Invalid status transition)" };
    }

    const { error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({ status: data.status } as never)
      .eq("id", data.bookingId);

    if (error) {
      return { ok: false, error: "സ്റ്റാറ്റസ് അപ്ഡേറ്റ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Could not update status)" };
    }

    await supabaseAdmin.from("stitching_booking_status_history").insert({
      booking_id: data.bookingId,
      from_status: booking.status,
      to_status: data.status,
      changed_by_staff_id: context.userId,
      note: data.note ?? `Tailor updated status to ${data.status}`,
    });

    return { ok: true };
  });
function normalizeCuttingVarKey(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "M_$1");
}

function readLayoutConfig(raw: unknown): BookingCuttingLayoutConfig | null {
  if (!isJsonRecord(raw)) return null;
  const outputUnit = raw["outputUnit"] === "cm" ? "cm" : "inch";
  const fabricMode = raw["fabricMode"] === "folded" ? "folded" : "open";
  const materialWidth = Number(raw["materialWidth"]);
  const materialLength = Number(raw["materialLength"]);
  const gap = Number(raw["gap"]);
  if (
    !Number.isFinite(materialWidth) ||
    materialWidth <= 0 ||
    !Number.isFinite(materialLength) ||
    materialLength <= 0
  ) {
    return null;
  }

  const config: BookingCuttingLayoutConfig = {
    outputUnit,
    fabricMode,
    materialWidth,
    materialLength,
    gap: Number.isFinite(gap) && gap >= 0 ? gap : outputUnit === "cm" ? 0.65 : 0.25,
    oneWayPrint: Boolean(raw["oneWayPrint"]),
  };

  if (isJsonRecord(raw["viewOptions"])) {
    const vo = raw["viewOptions"];
    config.viewOptions = {
      ...(typeof vo["showGrid"] === "boolean" ? { showGrid: vo["showGrid"] } : {}),
      ...(typeof vo["includeDimensions"] === "boolean"
        ? { includeDimensions: vo["includeDimensions"] }
        : {}),
      ...(typeof vo["showRulers"] === "boolean" ? { showRulers: vo["showRulers"] } : {}),
      ...(typeof vo["showPointScales"] === "boolean"
        ? { showPointScales: vo["showPointScales"] }
        : {}),
    };
  }

  if (isJsonRecord(raw["sketches"])) {
    config.sketches = raw["sketches"] as unknown as BookingCuttingLayoutConfig["sketches"];
  }
  if (isJsonRecord(raw["customSettings"])) {
    config.customSettings =
      raw["customSettings"] as unknown as BookingCuttingLayoutConfig["customSettings"];
  }
  if (Array.isArray(raw["customPieces"])) {
    config.customPieces =
      raw["customPieces"] as unknown as BookingCuttingLayoutConfig["customPieces"];
  }
  if (Array.isArray(raw["customRules"])) {
    config.customRules =
      raw["customRules"] as unknown as BookingCuttingLayoutConfig["customRules"];
  }

  return config;
}


/** Load measurement values + model Smart Cutting settings, pieces & drafting rules for Expert/Tailor/Admin */
export const getBookingCuttingData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ bookingId: z.string().uuid() }).parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{ ok: boolean; cutting?: BookingCuttingData; error?: string }> => {
      const roles = await getCallerRoles(context.supabase, context.userId);
      const isAdmin = canManageStitching(roles);
      const isExpert = roles.includes("measurement_expert");
      const isTailor = roles.includes("tailor");
      if (!isAdmin && !isExpert && !isTailor) {
        return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: booking } = await supabaseAdmin
        .from("stitching_bookings")
        .select(
          "id, booking_number, status, model_id, model_version, measurement_id, assigned_measurement_expert_id, assigned_tailor_id, cutting_verified_at, cutting_verified_by, cutting_verified_note, cutting_diagram_config",
        )
        .eq("id", data.bookingId)
        .maybeSingle();

      if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };

      const assignedExpert = booking.assigned_measurement_expert_id === context.userId;
      const assignedTailor = booking.assigned_tailor_id === context.userId;
      if (!isAdmin && !assignedExpert && !assignedTailor) {
        return { ok: false, error: "ഈ ബുക്കിംഗ് കാണാൻ അനുമതിയില്ല (Not assigned to you)" };
      }

      if (!booking.model_id) {
        return { ok: false, error: "ആദ്യം മോഡലും അളവും ചേർക്കുക (Complete model & measurement first)" };
      }

      const modelVersion = booking.model_version ?? 1;

      const [modelRes, settingsRes, piecesRes, rulesRes, measRes] = await Promise.all([
        supabaseAdmin
          .from("garment_models")
          .select("id, code, name, published_version, data")
          .eq("id", booking.model_id)
          .maybeSingle(),
        supabaseAdmin
          .from("garment_cutting_settings")
          .select(
            "model_id, fit_type, fabric_type, fabric_stretch, ease_unit, ease_config, front_back_distribution, shoulder_adjustment, armhole_adjustment, default_seam_allowance, default_hem_allowance, lining_config",
          )
          .eq("model_id", booking.model_id)
          .maybeSingle(),
        supabaseAdmin
          .from("garment_pattern_pieces")
          .select(
            "id, model_id, code, name_en, name_ml, piece_type, cut_quantity, fabric_layer, fold_requirement, grainline, seam_allowance, hem_allowance, allowance_unit, drafting_rule_ref, diagram_config, notes, sort_order",
          )
          .eq("model_id", booking.model_id)
          .order("sort_order", { ascending: true }),
        supabaseAdmin
          .from("garment_drafting_rules")
          .select(
            "id, model_id, model_version, piece_id, rule_key, name_en, name_ml, target_dimension, formula_expression, measurement_refs, derived_refs, unit, description_en, description_ml, sort_order, is_enabled",
          )
          .eq("model_id", booking.model_id)
          .eq("model_version", modelVersion)
          .order("sort_order", { ascending: true }),
        booking.measurement_id
          ? supabaseAdmin
              .from("customer_measurements")
              .select("id, unit, values, notes")
              .eq("id", booking.measurement_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const model = modelRes.data;
      if (!model) return { ok: false, error: "മോഡൽ കണ്ടെത്താനായില്ല (Model not found)" };

      const points = readExpertMeasurementPoints(model.data);
      const pointById = new Map(points.map((p) => [p.id, p]));
      const rawValues = measRes.data && isJsonRecord(measRes.data.values) ? measRes.data.values : {};
      const measUnit: "inch" | "cm" = measRes.data?.unit === "cm" ? "cm" : "inch";

      const measurementValues: Record<string, number> = {};
      const measurementDisplay: BookingCuttingData["measurementDisplay"] = [];

      for (const [k, rawVal] of Object.entries(rawValues)) {
        const strVal = rawVal == null ? "" : String(rawVal).trim();
        if (!strVal) continue;
        const pt = pointById.get(k);
        const varKey = normalizeCuttingVarKey(pt ? pt.name : k);
        const num = Number(strVal);
        if (varKey && Number.isFinite(num)) {
          measurementValues[varKey] = num;
        }
        measurementDisplay.push({
          key: k,
          nameMl: pt ? pt.nameMl : k,
          nameEn: pt ? pt.name : k,
          value: strVal,
          unit: measUnit,
        });
      }

      const sRow = settingsRes.data;
      const easeObj = sRow && isJsonRecord(sRow.ease_config) ? sRow.ease_config : {};
      const distObj =
        sRow && isJsonRecord(sRow.front_back_distribution) ? sRow.front_back_distribution : {};
      const liningObj = sRow && isJsonRecord(sRow.lining_config) ? sRow.lining_config : {};

      const easeConfig: Record<string, number> = {};
      for (const key of ["bust", "waist", "hip", "sleeve"]) {
        if (typeof easeObj[key] === "number") easeConfig[key] = easeObj[key];
      }
      const frontBackDistribution: Record<string, number> = {};
      for (const key of ["frontShare", "backShare"]) {
        if (typeof distObj[key] === "number") frontBackDistribution[key] = distObj[key];
      }

      const cutting: BookingCuttingData = {
        bookingId: booking.id,
        bookingNumber: booking.booking_number,
        status: booking.status,
        modelId: model.id,
        modelName: model.name,
        modelCode: model.code,
        modelVersion,
        measurementId: booking.measurement_id,
        measurementUnit: measUnit,
        measurementValues,
        measurementDisplay,
        measurementNotes: measRes.data?.notes ?? null,
        cuttingVerifiedAt: booking.cutting_verified_at ?? null,
        cuttingVerifiedBy: booking.cutting_verified_by ?? null,
        cuttingVerifiedNote: booking.cutting_verified_note ?? null,
        layoutConfig: readLayoutConfig(booking.cutting_diagram_config),
        settings: {
          modelId: model.id,
          fitType: sRow?.fit_type ?? "regular",
          fabricType: sRow?.fabric_type ?? "",
          fabricStretch: sRow?.fabric_stretch ?? "none",
          easeUnit: sRow?.ease_unit === "cm" ? "cm" : "inch",
          easeConfig,
          frontBackDistribution,
          shoulderAdjustment: Number(sRow?.shoulder_adjustment ?? 0),
          armholeAdjustment: Number(sRow?.armhole_adjustment ?? 0),
          defaultSeamAllowance: Number(sRow?.default_seam_allowance ?? 0.5),
          defaultHemAllowance: Number(sRow?.default_hem_allowance ?? 1.0),
          liningConfig: {
            required: Boolean(liningObj["required"]),
            type: typeof liningObj["type"] === "string" ? liningObj["type"] : "",
            fullLength:
              typeof liningObj["fullLength"] === "boolean" ? liningObj["fullLength"] : true,
            notes: typeof liningObj["notes"] === "string" ? liningObj["notes"] : "",
          },
        },
        pieces: (piecesRes.data ?? []).map((p) => {
          const dc = isJsonRecord(p.diagram_config) ? p.diagram_config : {};
          const silhouette = dc["silhouette"];
          const diagramConfig: BookingCuttingData["pieces"][number]["diagramConfig"] = {};
          if (
            silhouette === "auto" ||
            silhouette === "rectangle" ||
            silhouette === "bodice" ||
            silhouette === "sleeve" ||
            silhouette === "bottom"
          ) {
            diagramConfig.silhouette = silhouette;
          }
          if (typeof dc["showNotches"] === "boolean") {
            diagramConfig.showNotches = dc["showNotches"];
          }
          if (typeof dc["showAllowances"] === "boolean") {
            diagramConfig.showAllowances = dc["showAllowances"];
          }
          return {
            id: p.id,
            modelId: p.model_id,
            code: p.code,
            nameEn: p.name_en,
            nameMl: p.name_ml,
            pieceType: p.piece_type,
            cutQuantity: p.cut_quantity,
            fabricLayer: p.fabric_layer,
            foldRequirement: p.fold_requirement,
            grainline: p.grainline,
            seamAllowance: Number(p.seam_allowance),
            hemAllowance: Number(p.hem_allowance),
            allowanceUnit: p.allowance_unit === "cm" ? "cm" : "inch",
            ...(p.drafting_rule_ref ? { draftingRuleRef: p.drafting_rule_ref } : {}),
            diagramConfig,
            notes: p.notes ?? "",
            sortOrder: p.sort_order,
          };
        }),
        rules: (rulesRes.data ?? []).map((r) => ({
          id: r.id,
          modelId: r.model_id,
          modelVersion: r.model_version,
          pieceId: r.piece_id,
          ruleKey: r.rule_key,
          nameEn: r.name_en,
          nameMl: r.name_ml,
          targetDimension: r.target_dimension,
          expression: r.formula_expression,
          measurementRefs: r.measurement_refs ?? [],
          derivedRefs: r.derived_refs ?? [],
          unit: r.unit === "cm" ? "cm" : "inch",
          descriptionEn: r.description_en ?? "",
          descriptionMl: r.description_ml ?? "",
          sortOrder: r.sort_order,
          isEnabled: r.is_enabled,
        })),
      };

      return { ok: true, cutting };
    },
  );

/** Assigned Measurement Expert (or Admin) verifies the Smart Cutting drawing before tailor allocation */
export const verifyBookingDrawing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => verifyBookingDrawingSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isExpert = roles.includes("measurement_expert");
    if (!isAdmin && !isExpert) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, model_id, measurement_id, assigned_measurement_expert_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!isAdmin && booking.assigned_measurement_expert_id !== context.userId) {
      return { ok: false, error: "ഈ ബുക്കിംഗ് നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }
    if (!booking.model_id || !booking.measurement_id) {
      return {
        ok: false,
        error: "ഡ്രോയിംഗ് അംഗീകരിക്കുന്നതിന് മുമ്പ് മോഡലും അളവും പൂർത്തിയാക്കുക (Complete measurement first)",
      };
    }

    const nowIso = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        cutting_verified_at: nowIso,
        cutting_verified_by: context.userId,
        cutting_verified_note: data.note?.trim() || null,
        cutting_diagram_config: data.layoutConfig as never,
      } as never)
      .eq("id", data.bookingId);

    if (error) {
      return { ok: false, error: "ഡ്രോയിംഗ് അംഗീകരിക്കാൻ കഴിഞ്ഞില്ല (Could not verify drawing)" };
    }

    await supabaseAdmin.from("stitching_booking_status_history").insert({
      booking_id: data.bookingId,
      from_status: booking.status,
      to_status: booking.status,
      changed_by_staff_id: context.userId,
      note: `Cutting drawing verified${data.note?.trim() ? `: ${data.note.trim()}` : ""}`,
    });

    return { ok: true };
  });

/** Assigned Measurement Expert (or Admin) revokes accepted work with a reason, releasing it back to pending */
export const revokeExpertBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => revokeWorkSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isExpert = roles.includes("measurement_expert");
    if (!isAdmin && !isExpert) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, assigned_measurement_expert_id, assigned_tailor_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!isAdmin && booking.assigned_measurement_expert_id !== context.userId) {
      return { ok: false, error: "ഈ ബുക്കിംഗ് നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }
    if (
      ["cutting", "stitching", "in_progress", "quality_check", "ready_for_delivery", "delivered", "completed", "cancelled"].includes(
        booking.status,
      )
    ) {
      return {
        ok: false,
        error: "ഈ ഘട്ടത്തിൽ വർക്ക് പിൻവലിക്കാൻ കഴിയില്ല (Cannot revoke at this stage)",
      };
    }

    const { error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        assigned_measurement_expert_id: null,
        measurement_expert_accepted_at: null,
        assigned_tailor_id: null,
        tailor_assigned_by: null,
        tailor_assigned_at: null,
        cutting_verified_at: null,
        cutting_verified_by: null,
        cutting_verified_note: null,
        cutting_diagram_config: null,
        status: "pending",
      } as never)
      .eq("id", data.bookingId);

    if (error) {
      return { ok: false, error: "പിൻവലിക്കാൻ കഴിഞ്ഞില്ല (Could not revoke booking)" };
    }

    await supabaseAdmin.from("stitching_booking_status_history").insert({
      booking_id: data.bookingId,
      from_status: booking.status,
      to_status: "pending",
      changed_by_staff_id: context.userId,
      note: `Expert revoked work: ${data.reason}`,
    });

    return { ok: true };
  });

/** Assigned Tailor (or Admin) revokes an accepted job with a reason so the Expert can reassign */
export const revokeTailorJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => revokeWorkSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const roles = await getCallerRoles(context.supabase, context.userId);
    const isAdmin = canManageStitching(roles);
    const isTailor = roles.includes("tailor");
    if (!isAdmin && !isTailor) {
      return { ok: false, error: "അനുമതിയില്ല (Forbidden)" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: booking } = await supabaseAdmin
      .from("stitching_bookings")
      .select("id, status, assigned_tailor_id")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (!booking) return { ok: false, error: "ബുക്കിംഗ് കണ്ടെത്താനായില്ല (Booking not found)" };
    if (!isAdmin && booking.assigned_tailor_id !== context.userId) {
      return { ok: false, error: "ഈ ജോലി നിങ്ങൾക്ക് നിയോഗിച്ചിട്ടില്ല (Not assigned to you)" };
    }
    if (["ready_for_delivery", "delivered", "completed", "cancelled"].includes(booking.status)) {
      return {
        ok: false,
        error: "ഈ ഘട്ടത്തിൽ ജോലി പിൻവലിക്കാൻ കഴിയില്ല (Cannot revoke at this stage)",
      };
    }

    const nextStatus = "measurement_completed";
    const { error } = await supabaseAdmin
      .from("stitching_bookings")
      .update({
        assigned_tailor_id: null,
        tailor_assigned_by: null,
        tailor_assigned_at: null,
        status: nextStatus,
      } as never)
      .eq("id", data.bookingId);

    if (error) {
      return { ok: false, error: "ജോലി പിൻവലിക്കാൻ കഴിഞ്ഞില്ല (Could not revoke job)" };
    }

    await supabaseAdmin.from("stitching_booking_status_history").insert({
      booking_id: data.bookingId,
      from_status: booking.status,
      to_status: nextStatus,
      changed_by_staff_id: context.userId,
      note: `Tailor revoked job: ${data.reason}`,
    });

    return { ok: true };
  });

