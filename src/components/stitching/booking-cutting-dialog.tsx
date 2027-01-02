import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Maximize2,
  Pencil,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";

import { SmartCuttingStep } from "@/components/garments/smart-cutting-step";
import {
  EMPTY_SKETCH,
  SvgSketchCanvas,
  SvgSketchToolbar,
  hasSketchContent,
  injectSketchIntoSvg,
  parseSvgViewBox,
  type PieceSketch,
  type SketchColor,
  type SketchTool,
} from "@/components/garments/svg-sketch-overlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { bi } from "@/lib/bilingual";
import { calculateCuttingPlan, type CalculatedPiece } from "@/lib/cutting/engine";
import { formatCalculatedValue } from "@/lib/cutting/formula-parser";
import { calculateMaterialLayout, type FabricMode } from "@/lib/cutting/layout-engine";
import { generateLayoutSvg } from "@/lib/cutting/layout-svg-generator";
import { generatePieceSvg } from "@/lib/cutting/svg-generator";
import {
  FOLD_REQUIREMENTS,
  type AllowanceUnit,
  type CuttingSettings,
  type DraftingRule,
  type PatternDiagramConfig,
  type PatternPiece,
} from "@/lib/cutting/types";
import type { MeasurementPoint } from "@/lib/garment-models";
import {
  getBookingCuttingData,
  verifyBookingDrawing,
} from "@/lib/stitching/stitching.functions";
import type { BookingCuttingData } from "@/lib/stitching/types";

function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function downloadSvg(svg: string, filename: string) {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatDimension(value: number | null, unit: AllowanceUnit): string {
  return value === null ? "—" : `${formatCalculatedValue(value)} ${unit}`;
}

export function BookingCuttingDialog({
  bookingId,
  bookingNumber,
  open,
  onOpenChange,
  canVerify = false,
  onVerified,
}: {
  bookingId: string | null;
  bookingNumber?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canVerify?: boolean;
  onVerified?: () => void | Promise<void>;
}) {
  const getCuttingFn = useServerFn(getBookingCuttingData);
  const verifyFn = useServerFn(verifyBookingDrawing);

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<BookingCuttingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"preview" | "editor">("preview");

  // Layout & preview controls
  const [outputUnit, setOutputUnit] = useState<AllowanceUnit>("inch");
  const [fabricMode, setFabricMode] = useState<FabricMode>("open");
  const [materialWidth, setMaterialWidth] = useState("44");
  const [materialLength, setMaterialLength] = useState("98");
  const [gap, setGap] = useState("0.25");
  const [oneWayPrint, setOneWayPrint] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [includeDimensions, setIncludeDimensions] = useState(true);
  const [showRulers, setShowRulers] = useState(true);
  const [showPointScales, setShowPointScales] = useState(true);

  // Booking-only Smart Cutting editor state
  const [pieces, setPieces] = useState<PatternPiece[]>([]);
  const [settings, setSettings] = useState<CuttingSettings | null>(null);
  const [rules, setRules] = useState<DraftingRule[]>([]);
  const [hasCustomEdits, setHasCustomEdits] = useState(false);

  // Full-screen zoom & sketch overlay state
  const [expandedPiece, setExpandedPiece] = useState<{
    piece: CalculatedPiece;
    diagramConfig: PatternDiagramConfig;
    previewUrl: string;
    viewBox: { width: number; height: number };
  } | null>(null);
  const [popupZoom, setPopupZoom] = useState(1);
  const [sketchesByPieceId, setSketchesByPieceId] = useState<Record<string, PieceSketch>>({});
  const [sketchHistoryByPieceId, setSketchHistoryByPieceId] = useState<
    Record<string, PieceSketch[]>
  >({});
  const [sketchTool, setSketchTool] = useState<SketchTool>("select");
  const [sketchTextColor, setSketchTextColor] = useState<SketchColor>("red");
  const [selectedSketchId, setSelectedSketchId] = useState<string | null>(null);

  const [verifyNote, setVerifyNote] = useState("");
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (!open || !bookingId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setData(null);
    setExpandedPiece(null);
    setActiveTab("preview");

    void getCuttingFn({ data: { bookingId } })
      .then((res) => {
        if (!active) return;
        if (!res.ok || !res.cutting) {
          setError(res.error ?? "വിവരങ്ങൾ ലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല (Failed to load)");
          return;
        }
        const cutting = res.cutting;
        setData(cutting);
        setVerifyNote(cutting.cuttingVerifiedNote ?? "");

        const lc = cutting.layoutConfig;
        const effectiveSettings = (lc?.customSettings ?? cutting.settings) as unknown as CuttingSettings;
        const effectivePieces = (lc?.customPieces ?? cutting.pieces) as unknown as PatternPiece[];
        const effectiveRules = (lc?.customRules ?? cutting.rules) as unknown as DraftingRule[];

        setSettings(effectiveSettings);
        setPieces(effectivePieces);
        setRules(effectiveRules);
        setHasCustomEdits(Boolean(lc?.customSettings || lc?.customPieces || lc?.customRules));
        setSketchesByPieceId((lc?.sketches as Record<string, PieceSketch> | undefined) ?? {});
        setSketchHistoryByPieceId({});

        if (lc) {
          setOutputUnit(lc.outputUnit);
          setFabricMode(lc.fabricMode);
          setMaterialWidth(String(lc.materialWidth));
          setMaterialLength(String(lc.materialLength));
          setGap(String(lc.gap));
          setOneWayPrint(lc.oneWayPrint);
          setShowGrid(lc.viewOptions?.showGrid ?? false);
          setIncludeDimensions(lc.viewOptions?.includeDimensions ?? true);
          setShowRulers(lc.viewOptions?.showRulers ?? true);
          setShowPointScales(lc.viewOptions?.showPointScales ?? true);
        } else {
          const u = effectiveSettings.easeUnit;
          setOutputUnit(u);
          setFabricMode("open");
          setMaterialWidth(u === "cm" ? "112" : "44");
          setMaterialLength(u === "cm" ? "250" : "98");
          setGap(u === "cm" ? "0.65" : "0.25");
          setOneWayPrint(false);
          setShowGrid(false);
          setIncludeDimensions(true);
          setShowRulers(true);
          setShowPointScales(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, bookingId, getCuttingFn]);

  const editorMeasurements = useMemo<MeasurementPoint[]>(() => {
    if (!data) return [];
    return data.measurementDisplay.map((m) => ({
      id: m.key,
      name: m.nameEn,
      nameMl: m.nameMl,
      bodyArea: "",
      unit: m.unit === "cm" ? "cm" : "inch",
      required: true,
      instructionEn: "",
      instructionMl: "",
      referenceImage: "",
      videoUrl: "",
    }));
  }, [data]);

  const diagramConfigs = useMemo(() => {
    const map: Record<string, PatternDiagramConfig> = {};
    for (const p of pieces) {
      map[p.id] = p.diagramConfig;
    }
    return map;
  }, [pieces]);

  const result = useMemo(() => {
    if (!data || !settings) return null;
    return calculateCuttingPlan({
      pieces,
      settings,
      rules,
      measurements: data.measurementValues,
      measurementUnit: data.measurementUnit,
      outputUnit,
    });
  }, [data, pieces, settings, rules, outputUnit]);

  const layoutResult = useMemo(() => {
    if (!result || result.pieces.length === 0) return null;
    const w = Number(materialWidth);
    const l = Number(materialLength);
    const g = Number(gap);
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(l) || l <= 0) return null;
    return calculateMaterialLayout({
      pieces: result.pieces,
      materialWidth: w,
      materialLength: l,
      unit: outputUnit,
      fabricMode,
      gap: Number.isFinite(g) && g >= 0 ? g : outputUnit === "cm" ? 0.65 : 0.25,
      oneWayPrint,
    });
  }, [result, materialWidth, materialLength, gap, outputUnit, fabricMode, oneWayPrint]);

  const activePieceId = expandedPiece?.piece.pieceId ?? null;
  const activeSketch = activePieceId
    ? (sketchesByPieceId[activePieceId] ?? EMPTY_SKETCH)
    : EMPTY_SKETCH;
  const activeHistory = activePieceId ? (sketchHistoryByPieceId[activePieceId] ?? []) : [];
  const selectedLine = activeSketch.lines.find((l) => l.id === selectedSketchId) ?? null;

  function openPiecePopup(
    piece: CalculatedPiece,
    diagramConfig: PatternDiagramConfig,
    rawSvg: string,
    previewUrl: string,
  ) {
    setPopupZoom(1);
    setSelectedSketchId(null);
    setSketchTool(canVerify ? "select" : "pan");
    setExpandedPiece({
      piece,
      diagramConfig,
      previewUrl,
      viewBox: parseSvgViewBox(rawSvg),
    });
  }

  function updateActiveSketch(next: PieceSketch, recordHistory = false) {
    if (!activePieceId) return;
    if (recordHistory) {
      const prev = sketchesByPieceId[activePieceId] ?? EMPTY_SKETCH;
      setSketchHistoryByPieceId((h) => ({
        ...h,
        [activePieceId]: [...(h[activePieceId] ?? []).slice(-29), prev],
      }));
    }
    setSketchesByPieceId((map) => ({ ...map, [activePieceId]: next }));
  }

  function handleUndoSketch() {
    if (!activePieceId || activeHistory.length === 0) return;
    const previous = activeHistory[activeHistory.length - 1] ?? EMPTY_SKETCH;
    setSketchHistoryByPieceId((h) => ({
      ...h,
      [activePieceId]: activeHistory.slice(0, -1),
    }));
    setSketchesByPieceId((map) => ({ ...map, [activePieceId]: previous }));
    setSelectedSketchId(null);
  }

  function handleStraightenSelected() {
    if (!selectedLine) return;
    updateActiveSketch(
      {
        ...activeSketch,
        lines: activeSketch.lines.map((line) => {
          if (line.id !== selectedLine.id) return line;
          const { cx: _cx, cy: _cy, ...straight } = line;
          return straight;
        }),
      },
      true,
    );
  }

  function handleDeleteSelected() {
    if (!selectedSketchId) return;
    updateActiveSketch(
      {
        lines: activeSketch.lines.filter((l) => l.id !== selectedSketchId),
        texts: activeSketch.texts.filter((t) => t.id !== selectedSketchId),
      },
      true,
    );
    setSelectedSketchId(null);
  }

  function handleClearSketch() {
    if (!activePieceId || !hasSketchContent(activeSketch)) return;
    updateActiveSketch(EMPTY_SKETCH, true);
    setSelectedSketchId(null);
  }

  function handleResetToModelDefaults() {
    if (!data) return;
    setSettings(data.settings as unknown as CuttingSettings);
    setPieces(data.pieces as unknown as PatternPiece[]);
    setRules(data.rules as unknown as DraftingRule[]);
    setHasCustomEdits(false);
    toast.success("മോഡലിന്റെ യഥാർത്ഥ ക്രമീകരണങ്ങളിലേക്ക് മാറ്റി (Reset to model defaults)");
  }

  async function handleVerify() {
    if (!data || !settings) return;
    const w = Number(materialWidth);
    const l = Number(materialLength);
    const g = Number(gap);
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(l) || l <= 0) {
      toast.error("സാധുവായ തുണി അളവ് നൽകുക (Enter valid material width & length)");
      return;
    }

    // Only persist non-empty sketches
    const nonEmptySketches: Record<string, PieceSketch> = {};
    for (const [pid, sk] of Object.entries(sketchesByPieceId)) {
      if (hasSketchContent(sk)) nonEmptySketches[pid] = sk;
    }

    setVerifying(true);
    try {
      const res = await verifyFn({
        data: {
          bookingId: data.bookingId,
          note: verifyNote.trim() || undefined,
          layoutConfig: {
            outputUnit,
            fabricMode,
            materialWidth: w,
            materialLength: l,
            gap: Number.isFinite(g) && g >= 0 ? g : outputUnit === "cm" ? 0.65 : 0.25,
            oneWayPrint,
            viewOptions: {
              showGrid,
              includeDimensions,
              showRulers,
              showPointScales,
            },
            ...(Object.keys(nonEmptySketches).length > 0 ? { sketches: nonEmptySketches } : {}),
            ...(hasCustomEdits
              ? {
                  customSettings: settings,
                  customPieces: pieces,
                  customRules: rules,
                }
              : {}),
          },
        },
      });
      if (!res.ok) {
        toast.error(res.error ?? "അംഗീകരിക്കാൻ കഴിഞ്ഞില്ല");
        return;
      }
      toast.success(
        "കട്ടിംഗ് ഡ്രോയിംഗ് ഈ ബുക്കിംഗിലേക്ക് സേവ് ചെയ്ത് അംഗീകരിച്ചു (Saved & verified for this booking)",
      );
      if (onVerified) await onVerified();
      onOpenChange(false);
    } finally {
      setVerifying(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              അളവുകളും സ്മാർട്ട് കട്ടിംഗ് ഡ്രോയിംഗും (Measurements &amp; Cutting Drawing)
              {bookingNumber ? ` · ${bookingNumber}` : ""}
            </DialogTitle>
          </DialogHeader>

          {loading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              കട്ടിംഗ് ഡാറ്റ ലോഡ് ചെയ്യുന്നു... (Loading cutting data...)
            </div>
          ) : error ? (
            <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              {error}
            </p>
          ) : data && result && settings ? (
            <div className="space-y-5">
              {/* Safety Warning */}
              <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/60 p-3 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>
                  <strong>ശ്രദ്ധിക്കുക (Visual Guide):</strong> ഈ ഡയഗ്രങ്ങൾ ദൃശ്യ സഹായി മാത്രമാണ്.
                  യഥാർത്ഥ തുണിയിൽ മുറിക്കുന്നതിന് മുമ്പ് പാറ്റേൺ എക്സ്പെർട്ട് സാമ്പിൾ തുണിയിൽ
                  പരിശോധിച്ച് ഉറപ്പാക്കണം. (These diagrams are visual guides; verify on sample fabric
                  before production cutting.)
                </p>
              </div>

              {/* Summary & Status */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-semibold text-foreground">{data.modelName}</span>{" "}
                  <span className="text-muted-foreground">
                    ({data.modelCode} · v{data.modelVersion})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {hasCustomEdits ? (
                    <Badge variant="outline">
                      ഈ ബുക്കിംഗിന് മാത്രമായി തിരുത്തിയത് (Booking Override)
                    </Badge>
                  ) : null}
                  {data.cuttingVerifiedAt ? (
                    <Badge variant="default" className="gap-1">
                      <CheckCircle2 className="size-3.5" />
                      ഡ്രോയിംഗ് അംഗീകരിച്ചു (Verified{" "}
                      {new Date(data.cuttingVerifiedAt).toLocaleDateString()})
                    </Badge>
                  ) : (
                    <Badge variant="secondary">
                      അംഗീകാരം കാത്തിരിക്കുന്നു (Not Verified Yet)
                    </Badge>
                  )}
                </div>
              </div>

              {/* Customer Measurements */}
              <Card className="rounded-xl">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    ഉപഭോക്താവിന്റെ അളവുകൾ (Customer Measurements ·{" "}
                    {data.measurementUnit.toUpperCase()})
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.measurementDisplay.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      അളവുകൾ ലഭ്യമല്ല (No measurements recorded).
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                      {data.measurementDisplay.map((m) => (
                        <div
                          key={m.key}
                          className="rounded-lg border bg-background px-3 py-2 text-xs"
                        >
                          <p className="truncate text-muted-foreground">
                            {m.nameMl} ({m.nameEn})
                          </p>
                          <p className="font-semibold text-foreground">
                            {m.value} {m.unit}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  {data.measurementNotes ? (
                    <p className="pt-1 text-xs text-muted-foreground">
                      കുറിപ്പ് (Notes):{" "}
                      <span className="text-foreground">{data.measurementNotes}</span>
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              <Tabs
                value={activeTab}
                onValueChange={(v) => setActiveTab(v === "editor" ? "editor" : "preview")}
              >
                <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-grid">
                  <TabsTrigger value="preview">
                    {bi("ഡയഗ്രം & ലേഔട്ട്", "Diagrams & Layout")}
                  </TabsTrigger>
                  <TabsTrigger value="editor">
                    <Pencil className="mr-1.5 size-3.5" />
                    {canVerify
                      ? bi("പീസ് / റൂൾസ് തിരുത്തുക", "Edit Pieces & Rules")
                      : bi("പീസ് / റൂൾസ് കാണുക", "View Pieces & Rules")}
                  </TabsTrigger>
                </TabsList>

                {/* PREVIEW & LAYOUT TAB */}
                <TabsContent value="preview" className="mt-4 space-y-5">
                  {/* Layout Controls */}
                  <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="space-y-1">
                      <Label className="text-xs">യൂണിറ്റ് (Unit)</Label>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={outputUnit === "inch" ? "default" : "outline"}
                          onClick={() => setOutputUnit("inch")}
                        >
                          in
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={outputUnit === "cm" ? "default" : "outline"}
                          onClick={() => setOutputUnit("cm")}
                        >
                          cm
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">തുണി (Fabric)</Label>
                      <div className="flex gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={fabricMode === "open" ? "default" : "outline"}
                          onClick={() => setFabricMode("open")}
                        >
                          Open
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={fabricMode === "folded" ? "default" : "outline"}
                          onClick={() => setFabricMode("folded")}
                        >
                          Fold
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">വീതി (Width)</Label>
                      <Input
                        type="number"
                        min={1}
                        value={materialWidth}
                        onChange={(e) => setMaterialWidth(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">നീളം (Length)</Label>
                      <Input
                        type="number"
                        min={1}
                        value={materialLength}
                        onChange={(e) => setMaterialLength(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">ഗ്യാപ്പ് (Gap)</Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.05"
                        value={gap}
                        onChange={(e) => setGap(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col justify-center gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs">1-Way</Label>
                        <Switch checked={oneWayPrint} onCheckedChange={setOneWayPrint} />
                      </div>
                    </div>
                  </div>

                  {/* Diagram Preview Toggles */}
                  <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-background px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="booking-show-grid"
                        checked={showGrid}
                        onCheckedChange={setShowGrid}
                      />
                      <Label htmlFor="booking-show-grid" className="text-xs">
                        {bi("ഗ്രിഡ്", "Grid")}
                      </Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        id="booking-show-dimensions"
                        checked={includeDimensions}
                        onCheckedChange={setIncludeDimensions}
                      />
                      <Label htmlFor="booking-show-dimensions" className="text-xs">
                        {bi("അളവ് ലേബലുകൾ", "Show dimension labels")}
                      </Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        id="booking-show-rulers"
                        checked={showRulers}
                        onCheckedChange={setShowRulers}
                      />
                      <Label htmlFor="booking-show-rulers" className="text-xs">
                        {bi("റൂളറുകൾ", "Rulers")}
                      </Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        id="booking-show-points"
                        checked={showPointScales}
                        onCheckedChange={setShowPointScales}
                      />
                      <Label htmlFor="booking-show-points" className="text-xs">
                        {bi("പോയിന്റ് അളവുകൾ", "Point Measurements")}
                      </Label>
                    </div>
                  </div>

                  {/* Calculation Errors / Warnings */}
                  {result.issues.length > 0 ? (
                    <ul
                      className="space-y-2"
                      aria-label={bi("കണക്കുകൂട്ടൽ സന്ദേശങ്ങൾ", "Calculation messages")}
                    >
                      {result.issues.map((issue, index) => (
                        <li
                          key={`${issue.code}-${issue.pieceId ?? "all"}-${issue.ruleKey ?? ""}-${index}`}
                          className={`rounded-lg border p-3 text-xs ${
                            issue.severity === "error"
                              ? "border-destructive/40 bg-destructive/5 text-destructive"
                              : "border-primary/40 bg-muted text-foreground"
                          }`}
                        >
                          <Badge variant={issue.severity === "error" ? "destructive" : "outline"}>
                            {issue.severity === "error"
                              ? bi("പിശക്", "Error")
                              : bi("മുന്നറിയിപ്പ്", "Warning")}
                          </Badge>
                          <span className="ml-2">
                            {issue.ml} ({issue.en})
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {/* Calculation Table with Fold · Quantity & Rule Results */}
                  {result.pieces.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
                      ഈ മോഡലിൽ പാറ്റേൺ പീസുകൾ ചേർത്തിട്ടില്ല (No pattern pieces configured for this
                      model).
                    </p>
                  ) : (
                    <>
                      <div className="overflow-x-auto rounded-xl border">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b bg-muted/50 text-muted-foreground">
                            <tr>
                              <th className="px-3 py-2">{bi("പാറ്റേൺ പീസ്", "Pattern Piece")}</th>
                              <th className="px-3 py-2">{bi("നെറ്റ് W × L", "Net W × L")}</th>
                              <th className="px-3 py-2">{bi("കട്ട് W × L", "Cut W × L")}</th>
                              <th className="px-3 py-2">{bi("മടക്ക് · എണ്ണം", "Fold · Quantity")}</th>
                              <th className="px-3 py-2">{bi("റൂൾ ഫലങ്ങൾ", "Rule Results")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {result.pieces.map((p) => {
                              const fold = FOLD_REQUIREMENTS.find(
                                (item) => item.id === p.foldRequirement,
                              );
                              const pieceRules = rules
                                .filter((rule) => rule.pieceId === p.pieceId)
                                .sort((a, b) => a.sortOrder - b.sortOrder);
                              return (
                                <tr key={p.pieceId} className="align-top">
                                  <td className="min-w-40 px-3 py-2.5 font-medium text-foreground">
                                    <span className="block">
                                      {p.nameMl}{" "}
                                      <span className="text-muted-foreground">· {p.nameEn}</span>
                                    </span>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      {p.code}
                                    </span>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5">
                                    {formatDimension(p.netWidth, outputUnit)} ×<br />
                                    {formatDimension(p.netLength, outputUnit)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold">
                                    {formatDimension(p.cutWidth, outputUnit)} ×<br />
                                    {formatDimension(p.cutLength, outputUnit)}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="block">
                                      {fold ? bi(fold.ml, fold.en) : "—"}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">
                                      {bi("കട്ട് എണ്ണം", "Cut Qty")}: {p.cutQuantity}
                                    </span>
                                  </td>
                                  <td className="min-w-56 px-3 py-2.5">
                                    {pieceRules.length > 0 ? (
                                      <ul className="space-y-1.5">
                                        {pieceRules.map((rule) => {
                                          const dim = p.dimensions.find(
                                            (item) => item.ruleKey === rule.ruleKey,
                                          );
                                          return (
                                            <li key={rule.id} className="border-l-2 pl-2">
                                              <span className="block font-medium text-foreground">
                                                {rule.nameMl}{" "}
                                                <span className="text-muted-foreground">
                                                  · {rule.nameEn}
                                                </span>
                                              </span>
                                              <span className="block font-mono text-[11px] text-muted-foreground">
                                                {rule.ruleKey}: {rule.expression}
                                              </span>
                                              {!rule.isEnabled ? (
                                                <span className="text-[11px] text-muted-foreground">
                                                  {bi("നിർജ്ജീവം", "Disabled")}
                                                </span>
                                              ) : dim?.error ? (
                                                <span className="text-[11px] text-destructive">
                                                  {dim.error.ml} ({dim.error.en})
                                                </span>
                                              ) : dim ? (
                                                <span className="text-[11px] font-semibold text-foreground">
                                                  {dim.formattedNet}
                                                </span>
                                              ) : (
                                                <span className="text-[11px] text-muted-foreground">
                                                  —
                                                </span>
                                              )}
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    ) : (
                                      <span className="text-muted-foreground">
                                        {bi("റൂളുകൾ ഇല്ല", "No rules")}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Combined Material Layout */}
                      {layoutResult && layoutResult.sheets.length > 0 ? (
                        <div className="space-y-3">
                          <h3 className="text-sm font-semibold text-foreground">
                            മെറ്റീരിയൽ ലേഔട്ട് (Combined Material Layout)
                          </h3>
                          {layoutResult.sheets.map((sheet) => {
                            const svg = generateLayoutSvg(sheet, {
                              showGrid,
                              includeDimensions,
                              showRulers,
                              showCalibrationSquare: true,
                              diagramConfigs,
                            });
                            const downloadContent = generateLayoutSvg(sheet, {
                              showGrid,
                              includeDimensions,
                              showRulers,
                              showCalibrationSquare: true,
                              actualSize: true,
                              diagramConfigs,
                            });
                            return (
                              <Card key={sheet.group} className="rounded-xl">
                                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                                  <div className="space-y-0.5">
                                    <CardTitle className="text-sm">
                                      {sheet.labelMl} ({sheet.labelEn})
                                    </CardTitle>
                                    <p className="text-xs text-muted-foreground">
                                      Used: {sheet.usedLength.toFixed(1)} {sheet.unit} · Remaining:{" "}
                                      {sheet.remainingLength.toFixed(1)} {sheet.unit} · Utilization:{" "}
                                      {sheet.utilizationPercent.toFixed(1)}% · Wastage:{" "}
                                      {sheet.wastagePercent.toFixed(1)}%
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge variant={sheet.fitsAll ? "default" : "destructive"}>
                                      {sheet.fitsAll
                                        ? "Fits"
                                        : `Overflow (${sheet.overflow.length})`}
                                    </Badge>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        downloadSvg(
                                          downloadContent,
                                          `${data.bookingNumber}-layout-${sheet.group}.svg`,
                                        )
                                      }
                                    >
                                      <Download className="mr-1.5 size-3.5" />
                                      SVG
                                    </Button>
                                  </div>
                                </CardHeader>
                                <CardContent>
                                  <div className="overflow-auto rounded-lg border bg-card p-2">
                                    <img
                                      src={svgToDataUri(svg)}
                                      alt={`${sheet.labelEn} layout`}
                                      className="mx-auto max-w-full"
                                    />
                                  </div>
                                </CardContent>
                              </Card>
                            );
                          })}
                        </div>
                      ) : null}

                      {/* Individual Piece Diagrams (with Expand / Zoom / Sketch) */}
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-foreground">
                          ഓരോ പീസിന്റെയും ഡയഗ്രം (Individual Piece Diagrams)
                        </h3>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {result.pieces.map((p) => {
                            const cfg = diagramConfigs[p.pieceId] ?? {};
                            const sketch = sketchesByPieceId[p.pieceId];
                            const rawSvg = generatePieceSvg(p, {
                              showGrid,
                              includeDimensions,
                              showPointScales,
                              showRulers,
                              showCalibrationSquare: true,
                              diagramConfig: cfg,
                            });
                            const rawWithSketch = injectSketchIntoSvg(rawSvg, sketch);
                            const previewUrl = svgToDataUri(rawSvg);
                            const previewWithSketchUrl = svgToDataUri(rawWithSketch);
                            const downloadContent = injectSketchIntoSvg(
                              generatePieceSvg(p, {
                                showGrid,
                                includeDimensions,
                                showPointScales,
                                showRulers,
                                showCalibrationSquare: true,
                                actualSize: true,
                                diagramConfig: cfg,
                              }),
                              sketch,
                            );

                            return (
                              <Card key={p.pieceId} className="rounded-xl">
                                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                                  <div className="min-w-0">
                                    <CardTitle className="truncate text-sm">
                                      {p.code} · {p.nameMl}
                                    </CardTitle>
                                    {hasSketchContent(sketch) ? (
                                      <Badge variant="secondary" className="mt-1 text-[10px]">
                                        {bi("സ്കെച്ച് ചേർത്തു", "Annotated")}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      downloadSvg(
                                        downloadContent,
                                        `${data.bookingNumber}-${p.code}.svg`,
                                      )
                                    }
                                  >
                                    <Download className="mr-1 size-3.5" />
                                    SVG
                                  </Button>
                                </CardHeader>
                                <CardContent>
                                  <button
                                    type="button"
                                    className="group relative w-full overflow-hidden rounded-lg border bg-card p-1 text-left"
                                    onClick={() => openPiecePopup(p, cfg, rawSvg, previewUrl)}
                                  >
                                    <img
                                      src={previewWithSketchUrl}
                                      alt={`${p.nameEn} cutting diagram`}
                                      className="mx-auto max-h-96 w-auto"
                                    />
                                    <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border bg-background/90 px-2 py-1 text-xs font-medium text-foreground shadow-sm">
                                      <Maximize2 className="size-3.5" />
                                      {canVerify
                                        ? bi("വലുതാക്കി വരയ്ക്കുക", "Expand & Sketch")
                                        : bi("വലുതാക്കുക", "Expand")}
                                    </span>
                                  </button>
                                </CardContent>
                              </Card>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </TabsContent>

                {/* BOOKING-ONLY SMART CUTTING EDITOR TAB */}
                <TabsContent value="editor" className="mt-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-muted/40 p-3 text-xs">
                    <p>
                      {canVerify
                        ? bi(
                            "ഇവിടെ വരുത്തുന്ന മാറ്റങ്ങൾ ഈ ബുക്കിംഗിന് മാത്രമായി സേവ് ചെയ്യും; യഥാർത്ഥ മോഡൽ ടെംപ്ലേറ്റ് മാറില്ല.",
                            "Changes here save only for this booking (visible to its tailor); the shared model template stays unchanged.",
                          )
                        : bi(
                            "എക്സ്പെർട്ട് തയ്യാറാക്കിയ ഈ ബുക്കിംഗിന്റെ പീസ്, സെറ്റിംഗ്സ്, റൂളുകൾ (വായിക്കാൻ മാത്രം).",
                            "Read-only view of the pieces, settings, and drafting rules for this booking.",
                          )}
                    </p>
                    {canVerify && hasCustomEdits ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleResetToModelDefaults}
                      >
                        <RotateCcw className="mr-1.5 size-3.5" />
                        {bi("മോഡൽ ഡീഫോൾട്ട്", "Reset to Model Defaults")}
                      </Button>
                    ) : null}
                  </div>

                  <SmartCuttingStep
                    modelId={data.modelId}
                    modelVersion={data.modelVersion}
                    measurements={editorMeasurements}
                    pieces={pieces}
                    settings={settings}
                    rules={rules}
                    readOnly={!canVerify}
                    onPiecesChange={(next) => {
                      setPieces(next);
                      setHasCustomEdits(true);
                    }}
                    onSettingsChange={(next) => {
                      setSettings(next);
                      setHasCustomEdits(true);
                    }}
                    onRulesChange={(next) => {
                      setRules(next);
                      setHasCustomEdits(true);
                    }}
                  />
                </TabsContent>
              </Tabs>

              {/* Expert Verify / Save Gate */}
              {canVerify ? (
                <Card className="rounded-xl border-primary/40 bg-muted/30">
                  <CardContent className="space-y-3 pt-4">
                    <div className="space-y-1">
                      <Label htmlFor="verify-drawing-note">
                        ഡ്രോയിംഗ് പരിശോധന കുറിപ്പ് (Verification Note — Optional)
                      </Label>
                      <Textarea
                        id="verify-drawing-note"
                        rows={2}
                        value={verifyNote}
                        onChange={(e) => setVerifyNote(e.target.value)}
                        placeholder="ഉദാ: അളവുകളും ലേഔട്ടും പരിശോധിച്ചു ശരിയാണ് (Checked measurements & layout)"
                      />
                    </div>
                    <Button
                      type="button"
                      className="w-full"
                      disabled={verifying}
                      onClick={() => void handleVerify()}
                    >
                      {verifying ? (
                        <Loader2 className="mr-2 size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 size-4" />
                      )}
                      {data.cuttingVerifiedAt
                        ? "മാറ്റങ്ങൾ സേവ് ചെയ്ത് വീണ്ടും അംഗീകരിക്കുക (Save & Re-verify Drawing)"
                        : "സേവ് ചെയ്ത് ഡ്രോയിംഗ് അംഗീകരിക്കുക (Save & Verify Drawing)"}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Full-Screen Zoom & Sketch Overlay */}
      <Dialog
        open={expandedPiece !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setExpandedPiece(null);
        }}
      >
        <DialogContent className="fixed inset-0 top-0 left-0 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0">
          {expandedPiece && data ? (
            <>
              <DialogHeader className="shrink-0 flex-row items-center justify-between gap-2 space-y-0 border-b bg-background px-3 py-2 pr-12 text-left">
                <div className="min-w-0 flex-1">
                  <DialogTitle className="truncate text-sm font-semibold">
                    {expandedPiece.piece.nameMl}{" "}
                    <span className="font-normal text-muted-foreground">
                      · {expandedPiece.piece.nameEn}
                    </span>
                  </DialogTitle>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    {expandedPiece.piece.code} · {expandedPiece.piece.unit}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <div className="inline-flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={bi("ചെറുതാക്കുക", "Zoom out")}
                      disabled={popupZoom <= 0.5}
                      onClick={() =>
                        setPopupZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
                      }
                    >
                      <ZoomOut className="size-3.5" />
                    </Button>
                    <span className="min-w-9 text-center font-mono text-[11px] font-medium text-foreground">
                      {Math.round(popupZoom * 100)}%
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={bi("വലുതാക്കുക", "Zoom in")}
                      disabled={popupZoom >= 3}
                      onClick={() =>
                        setPopupZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))
                      }
                    >
                      <ZoomIn className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={bi("സാധാരണ വലിപ്പം", "Reset zoom")}
                      onClick={() => setPopupZoom(1)}
                    >
                      <RotateCcw className="size-3.5" />
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-8"
                    aria-label={bi("SVG ഡൗൺലോഡ് ചെയ്യുക", "Download SVG")}
                    title={bi("SVG ഡൗൺലോഡ് ചെയ്യുക", "Download SVG")}
                    onClick={() => {
                      const svg = injectSketchIntoSvg(
                        generatePieceSvg(expandedPiece.piece, {
                          showGrid,
                          includeDimensions,
                          showPointScales,
                          showRulers,
                          showCalibrationSquare: true,
                          actualSize: true,
                          diagramConfig: expandedPiece.diagramConfig,
                        }),
                        activeSketch,
                      );
                      downloadSvg(
                        svg,
                        `${data.bookingNumber}-${expandedPiece.piece.code}.svg`,
                      );
                    }}
                  >
                    <Download className="size-4" />
                  </Button>
                </div>
              </DialogHeader>

              <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-card p-2 sm:p-4">
                <SvgSketchCanvas
                  previewUrl={expandedPiece.previewUrl}
                  alt={bi(
                    expandedPiece.piece.nameMl,
                    `${expandedPiece.piece.code} pattern diagram`,
                  )}
                  viewBox={expandedPiece.viewBox}
                  zoom={popupZoom}
                  tool={canVerify ? sketchTool : "pan"}
                  textColor={sketchTextColor}
                  sketch={activeSketch}
                  selectedId={selectedSketchId}
                  onSelect={setSelectedSketchId}
                  onChange={canVerify ? updateActiveSketch : () => {}}
                />
              </div>

              {canVerify ? (
                <SvgSketchToolbar
                  tool={sketchTool}
                  onToolChange={setSketchTool}
                  textColor={sketchTextColor}
                  onTextColorChange={setSketchTextColor}
                  selectedLineIsCurved={Boolean(
                    selectedLine &&
                      (selectedLine.cx !== undefined || selectedLine.cy !== undefined),
                  )}
                  hasSelection={selectedSketchId !== null}
                  canUndo={activeHistory.length > 0}
                  hasAnySketch={hasSketchContent(activeSketch)}
                  onStraightenSelected={handleStraightenSelected}
                  onDeleteSelected={handleDeleteSelected}
                  onUndo={handleUndoSketch}
                  onClear={handleClearSketch}
                />
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
