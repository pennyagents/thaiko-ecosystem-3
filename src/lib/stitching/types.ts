import { z } from "zod";

export const STITCHING_STATUSES = [
  "pending",
  "expert_assigned",
  "measurement_in_progress",
  "measurement_completed",
  "awaiting_customer_approval",
  "confirmed",
  "tailor_assigned",
  "awaiting_fabric",
  "fabric_received",
  "measurement_verified",
  "cutting",
  "stitching",
  "in_progress",
  "quality_check",
  "ready_for_delivery",
  "delivered",
  "completed",
  "cancelled",
] as const;


export type StitchingStatus = (typeof STITCHING_STATUSES)[number];

export const COLLECTION_METHODS = [
  "home_pickup",
  "collection_point",
  "special_collection",
] as const;

export type CollectionMethod = (typeof COLLECTION_METHODS)[number];

export const FABRIC_CONDITIONS = [
  "good",
  "minor_defect",
  "damaged",
  "insufficient",
] as const;

export type FabricCondition = (typeof FABRIC_CONDITIONS)[number];

export const pickupAddressSchema = z.object({
  name: z.string().trim().min(2, "പേര് നൽകുക (Enter name)").max(120),
  phone: z.string().trim().min(10, "10 അക്ക മൊബൈൽ നമ്പർ നൽകുക (Enter valid mobile)"),
  panchayathId: z.string().uuid().nullable().optional(),
  wardNumber: z.number().int().min(1).max(200).nullable().optional(),
  address: z.string().trim().min(5, "വിലാസം നൽകുക (Enter address)").max(500),
});

export const createSimpleStitchingRequestSchema = z
  .object({
    panchayathId: z.string().uuid("പഞ്ചായത്ത് തിരഞ്ഞെടുക്കുക (Select panchayath)"),
    collectionMethod: z.enum(COLLECTION_METHODS),
    collectionPointId: z.string().uuid().nullable().optional(),
    pickupAddress: pickupAddressSchema.nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .superRefine((val, ctx) => {
    if (val.collectionMethod === "collection_point" && !val.collectionPointId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collectionPointId"],
        message: "കളക്ഷൻ പോയിന്റ് തിരഞ്ഞെടുക്കുക (Select a collection point)",
      });
    }
    if (val.collectionMethod !== "collection_point" && !val.pickupAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pickupAddress"],
        message: "പിക്കപ്പ് വിലാസം നൽകുക (Enter pickup address)",
      });
    }
  });



export const createStitchingBookingSchema = z
  .object({
    modelId: z.string().trim().min(1, "മോഡൽ തിരഞ്ഞെടുക്കുക (Select model)").max(120),
    modelVersion: z.number().int().min(1),
    measurementId: z.string().uuid("അളവ് തിരഞ്ഞെടുക്കുക (Select measurement)"),
    quantity: z.number().int().min(1).max(50).default(1),
    fabricDetails: z.string().trim().max(500).optional(),
    requirements: z.string().trim().max(1000).optional(),
    collectionMethod: z.enum(COLLECTION_METHODS),
    collectionPointId: z.string().uuid().nullable().optional(),
    pickupAddress: pickupAddressSchema.nullable().optional(),
    customerNotes: z.string().trim().max(500).optional(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .superRefine((val, ctx) => {
    if (val.collectionMethod === "collection_point" && !val.collectionPointId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collectionPointId"],
        message: "കളക്ഷൻ പോയിന്റ് തിരഞ്ഞെടുക്കുക (Select a collection point)",
      });
    }
    if (val.collectionMethod !== "collection_point" && !val.pickupAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pickupAddress"],
        message: "പിക്കപ്പ് വിലാസം നൽകുക (Enter pickup address)",
      });
    }
  });

export const updateStitchingStatusSchema = z.object({
  bookingId: z.string().uuid(),
  status: z.enum(STITCHING_STATUSES),
  note: z.string().trim().max(500).optional(),
});

export const recordFabricReceiptSchema = z.object({
  bookingId: z.string().uuid(),
  receivedVia: z.enum(COLLECTION_METHODS),
  collectionPointId: z.string().uuid().nullable().optional(),
  fabricCondition: z.enum(FABRIC_CONDITIONS),
  measuredLengthM: z.number().min(0).max(100).nullable().optional(),
  colorNotes: z.string().trim().max(300).optional(),
  conditionNotes: z.string().trim().max(500).optional(),
});

export const upsertPricingSchema = z
  .object({
    id: z.string().uuid().optional(),
    pricingType: z.enum(["model", "category", "collection"]),
    modelId: z.string().trim().min(1).nullable().optional(),
    categoryId: z.string().trim().min(1).nullable().optional(),
    collectionMethod: z.enum(COLLECTION_METHODS).nullable().optional(),
    baseStitchingPrice: z.number().min(0).nullable().optional(),
    collectionCharge: z.number().min(0).nullable().optional(),
    additionalCharge: z.number().min(0).default(0),
    labelMl: z.string().trim().max(120).optional(),
    labelEn: z.string().trim().max(120).optional(),
    isActive: z.boolean().default(true),
    effectiveFrom: z.string().datetime().optional(),
    effectiveTo: z.string().datetime().nullable().optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.pricingType === "model" && (!val.modelId || val.baseStitchingPrice == null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "മോഡലും തയ്യൽ നിരക്കും ആവശ്യമാണ് (Model and base price required)",
      });
    }
    if (val.pricingType === "category" && (!val.categoryId || val.baseStitchingPrice == null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "വിഭാഗവും തയ്യൽ നിരക്കും ആവശ്യമാണ് (Category and base price required)",
      });
    }
    if (val.pricingType === "collection" && (!val.collectionMethod || val.collectionCharge == null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "കളക്ഷൻ രീതിയും നിരക്കും ആവശ്യമാണ് (Collection method and charge required)",
      });
    }
  });
export type StitchingJsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: StitchingJsonValue | undefined }
  | StitchingJsonValue[];

export type StitchingJsonObject = {
  [key: string]: StitchingJsonValue | undefined;
};

export interface CollectionPointView {
  id: string;
  nameMl: string;
  nameEn: string;
  panchayathId: string | null;
  wardNumber: number | null;
  address: string;
  contactPhone: string | null;
  openingHours: string | null;
}

export interface StitchingBookingView {
  id: string;
  bookingNumber: string;
  bookingType: string;
  panchayathId: string | null;
 
  measurementId: string | null;
    modelId: string | null;
  modelName?: string | null;
  modelCode?: string | null;
  modelVersion: number | null;

  quantity: number;
  fabricDetails: string | null;
  requirements: string | null;
  collectionMethod: string | null;
   collectionPointSnapshot: StitchingJsonObject | null;
  pickupAddressSnapshot: StitchingJsonObject | null;
  customerNotes: string | null;
  status: string;
  stitchingPrice: number;
  collectionCharge: number;
  additionalCharges: number;
  totalAmount: number;
  pricingSnapshot: StitchingJsonObject | null;
  customerId?: string | null;
  panchayathName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  assignedMeasurementExpertId?: string | null;
  assignedMeasurementExpertName?: string | null;
  measurementExpertAcceptedAt?: string | null;
  assignedTailorId?: string | null;
  assignedTailorName?: string | null;
  tailorAssignedBy?: string | null;
  tailorAssignedAt?: string | null;
  cuttingVerifiedAt?: string | null;
  cuttingVerifiedBy?: string | null;
  cuttingVerifiedNote?: string | null;
  cuttingDiagramConfig?: StitchingJsonObject | null;

  createdAt: string;
  updatedAt: string;
}

export interface StitchingPricingView {
  id: string;
  pricingType: "model" | "category" | "collection";
  modelId: string | null;
  categoryId: string | null;
  collectionMethod: CollectionMethod | null;
  baseStitchingPrice: number | null;
  collectionCharge: number | null;
  additionalCharge: number;
  labelMl: string | null;
  labelEn: string | null;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
}
export const upsertCollectionPointSchema = z.object({
  id: z.string().uuid().optional(),
  nameMl: z.string().trim().min(2, "മലയാളം പേര് നൽകുക (Enter Malayalam name)").max(120),
  nameEn: z.string().trim().min(2, "ഇംഗ്ലീഷ് പേര് നൽകുക (Enter English name)").max(120),
  panchayathId: z.string().uuid().nullable().optional(),
  wardNumber: z.number().int().min(1).max(200).nullable().optional(),
  address: z.string().trim().min(5, "വിലാസം നൽകുക (Enter address)").max(500),
  contactPhone: z.string().trim().max(20).nullable().optional(),
  openingHours: z.string().trim().max(120).nullable().optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});

export interface AdminCollectionPointView extends CollectionPointView {
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface StitchingModelOption {
  id: string;
  code: string;
  name: string;
  category: string;
  publishedVersion: number;
  basePrice: number | null;
  additionalCharge: number;
  isPaidModel?: boolean;
  modelPurchaseCharge?: number;
}

export interface StitchingMeasurementOption {
  id: string;
  modelId: string;
  modelVersion: number;
  unit: string;
  measuredAt: string;
  approvedAt: string | null;
}

export interface StitchingCollectionChargeOption {
  collectionMethod: CollectionMethod;
  charge: number | null;
  additionalCharge: number;
  labelMl: string | null;
  labelEn: string | null;
  configured: boolean;
}

export interface StitchingStatusHistoryView {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  createdAt: string;
}

export interface FabricReceiptView {
  id: string;
  receivedVia: CollectionMethod;
  collectionPointId: string | null;
  fabricCondition: FabricCondition;
  measuredLengthM: number | null;
  colorNotes: string | null;
  conditionNotes: string | null;
  receivedAt: string;
}

export interface StitchingMeasurementValueView {
  id: string;
  nameMl: string;
  nameEn: string;
  value: string;
  unit: string;
}

export interface StitchingMeasurementDetailView {
  id: string;
  modelId: string | null;
  modelVersion: number | null;
  status: string;
  unit: string;
  measuredAt: string | null;
  measuredByName: string | null;
  notes: string | null;
  values: StitchingMeasurementValueView[];
}

export interface StitchingBookingDetailView extends StitchingBookingView {
  history: StitchingStatusHistoryView[];
  fabricReceipt: FabricReceiptView | null;
  modelName?: string | null;
  modelCode?: string | null;
  assignedExpertName?: string | null;
  measurement?: StitchingMeasurementDetailView | null;
}


export const STITCHING_STATUS_LABELS: Record<StitchingStatus, { ml: string; en: string }> = {
  pending: { ml: "പരിഗണനയിൽ", en: "Pending" },
  confirmed: { ml: "സ്ഥിരീകരിച്ചു", en: "Confirmed" },
  awaiting_fabric: { ml: "തുണി ലഭിക്കാനിരിക്കുന്നു", en: "Awaiting Fabric" },
  fabric_received: { ml: "തുണി ലഭിച്ചു", en: "Fabric Received" },
  measurement_verified: { ml: "അളവ് പരിശോധിച്ചു", en: "Measurement Verified" },
  cutting: { ml: "കട്ടിംഗ്", en: "Cutting" },
  stitching: { ml: "തയ്യൽ", en: "Stitching" },
  in_progress: { ml: "പുരോഗമിക്കുന്നു", en: "In Progress" },
  quality_check: { ml: "ഗുണനിലവാര പരിശോധന", en: "Quality Check" },
  ready_for_delivery: { ml: "ഡെലിവറിക്ക് തയ്യാർ", en: "Ready for Delivery" },
  delivered: { ml: "കൈമാറി", en: "Delivered" },
  completed: { ml: "പൂർത്തിയായി", en: "Completed" },
  cancelled: { ml: "റദ്ദാക്കി", en: "Cancelled" },
  expert_assigned: { ml: "എക്സ്പെർട്ടിനെ നിയോഗിച്ചു", en: "Expert Assigned" },
  measurement_in_progress: { ml: "അളവെടുപ്പ് പുരോഗമിക്കുന്നു", en: "Measurement In Progress" },
  measurement_completed: { ml: "അളവെടുപ്പ് പൂർത്തിയായി", en: "Measurement Completed" },
  awaiting_customer_approval: { ml: "കസ്റ്റമർ അംഗീകാരത്തിന്", en: "Awaiting Customer Approval" },
  tailor_assigned: { ml: "ടെയ്‌ലറെ നിയോഗിച്ചു", en: "Tailor Assigned" },

  
};

export const COLLECTION_METHOD_LABELS: Record<CollectionMethod, { ml: string; en: string }> = {
  collection_point: { ml: "കളക്ഷൻ പോയിന്റ്", en: "Collection Point Drop-off" },
  home_pickup: { ml: "വീട്ടിൽ നിന്ന് പിക്കപ്പ്", en: "Home Pickup" },
  special_collection: { ml: "സ്പെഷ്യൽ കളക്ഷൻ", en: "Special Collection" },
};
export const ALLOWED_STITCHING_TRANSITIONS: Record<StitchingStatus, readonly StitchingStatus[]> = {
  pending: ["confirmed", "awaiting_fabric", "cancelled"],
  confirmed: ["awaiting_fabric", "fabric_received", "cancelled"],
  awaiting_fabric: ["fabric_received", "cancelled"],
  fabric_received: ["measurement_verified", "cutting", "cancelled"],
  measurement_verified: ["cutting", "cancelled"],
  cutting: ["stitching", "in_progress", "cancelled"],
  stitching: ["in_progress", "quality_check", "cancelled"],
  in_progress: ["stitching", "quality_check", "ready_for_delivery", "cancelled"],
  quality_check: ["stitching", "in_progress", "ready_for_delivery", "cancelled"],
  ready_for_delivery: ["delivered", "completed", "cancelled"],
  expert_assigned: ["measurement_in_progress", "cancelled"],
  measurement_in_progress: ["measurement_completed", "cancelled"],
  measurement_completed: ["awaiting_customer_approval", "tailor_assigned", "cancelled"],
  awaiting_customer_approval: ["tailor_assigned", "confirmed", "cancelled"],
  tailor_assigned: ["cutting", "stitching", "in_progress", "cancelled"],

  
  delivered: ["completed"],
  completed: [],
  cancelled: [],
};

export function canTransitionStitchingStatus(from: string, to: StitchingStatus): boolean {
  if (!(from in ALLOWED_STITCHING_TRANSITIONS)) return false;
  return ALLOWED_STITCHING_TRANSITIONS[from as StitchingStatus].includes(to);
}
export interface PanchayathStaffOption {
  id: string;
  fullName: string;
  phone: string | null;
  panchayathId: string | null;
  role: "measurement_expert" | "tailor";
}
export interface ExpertMeasurementPoint {
  id: string;
  name: string;
  nameMl: string;
  bodyArea: string;
  unit: "inch" | "cm";
  required: boolean;
  instructionEn: string;
  instructionMl: string;
  referenceImage: string;
  videoUrl: string;
}

export interface ExpertModelImages {
  main: string;
  front: string;
  back: string;
  side: string;
}
export interface ExpertBookingOptions {
  models: Array<{
    id: string;
    code: string;
    name: string;
    publishedVersion: number;
    basePrice: number | null;
    additionalCharge: number;
    isPaidModel: boolean;
    modelPurchaseCharge: number;
    pricingNotes: string | null;
    imageUrl: string | null;
    images: ExpertModelImages;
    measurementPoints: ExpertMeasurementPoint[];
  }>;


  measurements: Array<{
    id: string;
    modelId: string;
    modelVersion: number;
    unit: string;
    status: string;
    measuredAt: string;
    values: StitchingJsonObject;
    notes: string | null;
  }>;
}


export const TAILOR_NEXT_STATUSES = [
  "cutting",
  "stitching",
  "quality_check",
  "ready_for_delivery",
] as const;

export type TailorNextStatus = (typeof TAILOR_NEXT_STATUSES)[number];

export const assignMeasurementExpertSchema = z.object({
  bookingId: z.string().uuid(),
  expertId: z.string().uuid(),
  note: z.string().trim().max(300).optional(),
});

export const acceptExpertBookingSchema = z.object({
  bookingId: z.string().uuid(),
});

const completeExpertMeasurementBaseSchema = z.object({
  bookingId: z.string().uuid(),
  modelId: z.string().trim().min(1, "മോഡൽ തിരഞ്ഞെടുക്കുക (Select a model)"),
  modelVersion: z.number().int().min(1),
  stitchingPrice: z.number().finite().min(0, "തുക 0-നേക്കാൾ കുറയരുത് (Price cannot be negative)"),
  pricingVerified: z.boolean().refine((val) => val === true, {
    message: "നിരക്ക് വിവരങ്ങൾ പരിശോധിച്ച് സ്ഥിരീകരിക്കുക (Verify pricing details before completing)",
  }),
  note: z.string().trim().max(300).optional(),
});

export const completeExpertMeasurementSchema = z.discriminatedUnion("mode", [
  completeExpertMeasurementBaseSchema.extend({
    mode: z.literal("existing"),
    measurementId: z.string().uuid("സാധുവായ അളവ് തിരഞ്ഞെടുക്കുക (Select a measurement)"),
  }),
  completeExpertMeasurementBaseSchema.extend({
    mode: z.literal("new"),
    unit: z.enum(["inch", "cm"]),
    values: z.record(z.string(), z.string().trim().max(60)),
    notes: z.string().trim().max(1000).optional(),
  }),
]);

export type CompleteExpertMeasurementInput = z.infer<typeof completeExpertMeasurementSchema>;


export const assignTailorSchema = z.object({
  bookingId: z.string().uuid(),
  tailorId: z.string().uuid(),
  note: z.string().trim().max(300).optional(),
});

export const updateTailorJobStatusSchema = z.object({
  bookingId: z.string().uuid(),
  status: z.enum(TAILOR_NEXT_STATUSES),
  note: z.string().trim().max(300).optional(),
});
export interface BookingCuttingViewOptions {
  showGrid?: boolean;
  includeDimensions?: boolean;
  showRulers?: boolean;
  showPointScales?: boolean;
}

export interface BookingSketchLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: "red" | "green";
  cx?: number;
  cy?: number;
}

export interface BookingSketchText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: "red" | "green";
}

export interface BookingPieceSketch {
  lines: BookingSketchLine[];
  texts: BookingSketchText[];
}

export interface BookingCuttingLayoutConfig {
  outputUnit: "inch" | "cm";
  fabricMode: "open" | "folded";
  materialWidth: number;
  materialLength: number;
  gap: number;
  oneWayPrint: boolean;
  viewOptions?: BookingCuttingViewOptions;
  sketches?: Record<string, BookingPieceSketch>;
  /** Booking-only overrides; never modify the master garment model */
  customSettings?: BookingCuttingData["settings"];
  customPieces?: BookingCuttingData["pieces"];
  customRules?: BookingCuttingData["rules"];
}


export interface BookingCuttingData {
  bookingId: string;
  bookingNumber: string;
  status: string;
  modelId: string;
  modelName: string;
  modelCode: string;
  modelVersion: number;
  measurementId: string | null;
  measurementUnit: "inch" | "cm";
  measurementValues: Record<string, number>;
  measurementDisplay: Array<{
    key: string;
    nameMl: string;
    nameEn: string;
    value: string;
    unit: string;
  }>;
  measurementNotes: string | null;
  cuttingVerifiedAt: string | null;
  cuttingVerifiedBy: string | null;
  cuttingVerifiedNote: string | null;
  layoutConfig: BookingCuttingLayoutConfig | null;
  settings: {
    modelId: string;
    fitType: string;
    fabricType: string;
    fabricStretch: string;
    easeUnit: "inch" | "cm";
    easeConfig: Record<string, number>;
    frontBackDistribution: Record<string, number>;
    shoulderAdjustment: number;
    armholeAdjustment: number;
    defaultSeamAllowance: number;
    defaultHemAllowance: number;
    liningConfig: {
      required: boolean;
      type: string;
      fullLength: boolean;
      notes: string;
    };
  };
  pieces: Array<{
    id: string;
    modelId: string;
    code: string;
    nameEn: string;
    nameMl: string;
    pieceType: string;
    cutQuantity: number;
    fabricLayer: string;
    foldRequirement: string;
    grainline: string;
    seamAllowance: number;
    hemAllowance: number;
    allowanceUnit: "inch" | "cm";
    draftingRuleRef?: string;
    diagramConfig: {
      silhouette?: "auto" | "rectangle" | "bodice" | "sleeve" | "bottom";
      showNotches?: boolean;
      showAllowances?: boolean;
    };
    notes: string;
    sortOrder: number;
  }>;
  rules: Array<{
    id: string;
    modelId: string;
    modelVersion: number;
    pieceId: string;
    ruleKey: string;
    nameMl: string;
    nameEn: string;
    targetDimension: string;
    expression: string;
    measurementRefs: string[];
    derivedRefs: string[];
    unit: "inch" | "cm";
    descriptionMl: string;
    descriptionEn: string;
    sortOrder: number;
    isEnabled: boolean;
  }>;
}

export const const sketchColorSchema = z.enum(["red", "green"]);

const bookingPieceSketchSchema = z.object({
  lines: z.array(
    z.object({
      id: z.string(),
      x1: z.number().finite(),
      y1: z.number().finite(),
      x2: z.number().finite(),
      y2: z.number().finite(),
      color: sketchColorSchema,
      cx: z.number().finite().optional(),
      cy: z.number().finite().optional(),
    }),
  ),
  texts: z.array(
    z.object({
      id: z.string(),
      x: z.number().finite(),
      y: z.number().finite(),
      text: z.string().max(300),
      color: sketchColorSchema,
    }),
  ),
});

export const verifyBookingDrawingSchema = z.object({
  bookingId: z.string().uuid(),
  note: z.string().trim().max(500).optional(),
  layoutConfig: z.object({
    outputUnit: z.enum(["inch", "cm"]),
    fabricMode: z.enum(["open", "folded"]),
    materialWidth: z.number().finite().positive().max(500),
    materialLength: z.number().finite().positive().max(2000),
    gap: z.number().finite().min(0).max(20),
    oneWayPrint: z.boolean(),
    viewOptions: z
      .object({
        showGrid: z.boolean().optional(),
        includeDimensions: z.boolean().optional(),
        showRulers: z.boolean().optional(),
        showPointScales: z.boolean().optional(),
      })
      .optional(),
    sketches: z.record(z.string(), bookingPieceSketchSchema).optional(),
    customSettings: z.unknown().optional(),
    customPieces: z.unknown().optional(),
    customRules: z.unknown().optional(),
  }),
});

export const revokeWorkSchema = z.object({
  bookingId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(5, "കാരണം കുറഞ്ഞത് 5 അക്ഷരങ്ങളായിരിക്കണം (Enter a reason of at least 5 characters)")
    .max(500),
});
export interface ExpertModelSummary {
  id: string;
  code: string;
  name: string;
  category: string;
  publishedVersion: number;
}
