"use client";

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Archive,
  ArchiveRestore,
  AudioLines,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_CATEGORY_LABELS,
  EVIDENCE_SOURCES,
  EVIDENCE_SOURCE_LABELS,
  EVIDENCE_STATUSES,
  EVIDENCE_STATUS_LABELS,
  EVIDENCE_STATUS_TEXT_CLASS,
  formatDuration,
  formatEvidenceBytes,
  formatEvidenceTimestamp,
  type EvidenceCaseOption,
  type EvidenceDetailItem,
} from "../types";
import { EVIDENCE_MOTION_DURATION, EVIDENCE_MOTION_EASE } from "../motion";
import {
  EVIDENCE_CONTROL_CLASS,
  EVIDENCE_LABEL_CLASS,
  EvidenceSearchableCombobox,
  EvidenceSelect,
  type ControlOption,
} from "./evidence-form-controls";

export interface EvidenceUpdatePatch {
  title?: string;
  description?: string;
  source?: string;
  status?: string;
  caseId?: string;
  locationFound?: string;
  tags?: string[];
}

interface EvidencePreviewPanelProps {
  item: EvidenceDetailItem | null;
  loading: boolean;
  cases: EvidenceCaseOption[];
  editRequest?: { id: string; nonce: number } | null;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onDownload: (item: EvidenceDetailItem) => void;
  onDelete: (item: EvidenceDetailItem) => void;
  onUpdateEvidence: (id: string, patch: EvidenceUpdatePatch) => Promise<void>;
}

/**
 * Real Web Audio API waveform decoded only from the authorized audio file bytes.
 * Never fabricates random waveform bars.
 */
function RealAudioPreview({ url, fileName }: { url: string; fileName: string }) {
  const [peaks, setPeaks] = React.useState<number[] | null>(null);
  const [decoding, setDecoding] = React.useState(false);
  const [error, setError] = React.useState(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const loadWaveform = async () => {
    if (decoding || peaks) return;
    setDecoding(true);
    setError(false);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw new Error("Unable to fetch audio");
      const arrBuf = await res.arrayBuffer();
      if (controller.signal.aborted) return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const audioBuf = await ctx.decodeAudioData(arrBuf);
      const channel = audioBuf.getChannelData(0);
      const bars = 48;
      const blockSize = Math.max(1, Math.floor(channel.length / bars));
      const computed: number[] = [];
      let maxVal = 0.0001;
      for (let i = 0; i < bars; i++) {
        let sum = 0;
        const start = i * blockSize;
        for (let j = 0; j < blockSize; j++) {
          sum += Math.abs(channel[start + j] || 0);
        }
        const avg = sum / blockSize;
        if (avg > maxVal) maxVal = avg;
        computed.push(avg);
      }
      if (!controller.signal.aborted) {
        setPeaks(computed.map((p) => Math.max(0.12, p / maxVal)));
      }
      await ctx.close();
      audioCtxRef.current = null;
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(true);
      }
    } finally {
      if (!controller.signal.aborted) setDecoding(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-[10px] bg-zinc-950 p-4 ring-1 ring-border/70">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <AudioLines className="size-4 shrink-0 text-[#a594fd]" />
          <span className="truncate text-xs font-medium text-zinc-200">{fileName}</span>
        </div>
        {!peaks && (
          <button
            type="button"
            disabled={decoding}
            onClick={() => void loadWaveform()}
            className="shrink-0 text-[11px] font-medium text-[#a594fd] hover:text-[#c4b8ff] disabled:opacity-50 cursor-pointer"
          >
            {decoding ? "Analyzing..." : error ? "Waveform unavailable" : "Load waveform"}
          </button>
        )}
      </div>

      {peaks && (
        <div
          aria-label="Audio waveform"
          className="flex h-14 items-center gap-[2px]"
        >
          {peaks.map((amp, i) => (
            <span
              key={i}
              className="flex-1 rounded-full bg-[#665AEF]/85"
              style={{ height: `${Math.round(amp * 100)}%` }}
            />
          ))}
        </div>
      )}

      <audio controls preload="none" src={url} className="w-full" />
    </div>
  );
}

function MediaViewer({
  item,
  onDownload,
}: {
  item: EvidenceDetailItem;
  onDownload: () => void;
}) {
  const [zoom, setZoom] = React.useState(1);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [imgFailed, setImgFailed] = React.useState(false);

  const previewSrc = item.previewUrl || item.downloadUrl;

  if (item.category === "IMAGE" && !imgFailed) {
    return (
      <>
        <div className="relative overflow-hidden rounded-[10px] bg-zinc-950 ring-1 ring-border/70">
          <div className="flex aspect-[16/10] w-full items-center justify-center overflow-auto">
            <img
              src={previewSrc}
              alt={item.title}
              onError={() => setImgFailed(true)}
              style={{
                transform: `scale(${zoom})`,
                transition: "transform 180ms ease",
              }}
              className="max-h-full max-w-full object-contain select-none"
            />
          </div>
          <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-black/75 p-1 backdrop-blur-sm">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
            >
              <ZoomOut className="size-3.5" />
            </button>
            <span className="min-w-[38px] text-center text-[10.5px] font-medium text-zinc-200 tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
            >
              <ZoomIn className="size-3.5" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                aria-label="Reset zoom"
                onClick={() => setZoom(1)}
                className="rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label="Fullscreen preview"
              onClick={() => setFullscreen(true)}
              className="rounded p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </div>
        </div>

        <Dialog open={fullscreen} onOpenChange={setFullscreen}>
          <DialogContent className="max-w-[92vw] border-2 border-zinc-800 bg-black p-4 sm:max-w-[90vw]">
            <DialogTitle className="sr-only">{item.title}</DialogTitle>
            <div className="flex max-h-[82dvh] items-center justify-center overflow-auto">
              <img
                src={`/api/storage?key=${encodeURIComponent(item.storageKey)}`}
                alt={item.title}
                className="max-h-[80dvh] w-auto object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  if (item.category === "VIDEO") {
    return (
      <div className="overflow-hidden rounded-[10px] bg-black ring-1 ring-border/70">
        <video
          controls
          preload="metadata"
          src={`/api/storage?key=${encodeURIComponent(item.storageKey)}`}
          className="aspect-[16/10] w-full bg-black object-contain"
        />
      </div>
    );
  }

  if (item.category === "AUDIO") {
    return (
      <RealAudioPreview
        url={`/api/storage?key=${encodeURIComponent(item.storageKey)}`}
        fileName={item.fileName}
      />
    );
  }

  if (item.mimeType === "application/pdf") {
    return (
      <div className="overflow-hidden rounded-[10px] bg-zinc-950 ring-1 ring-border/70">
        <iframe
          title={item.title}
          src={`/api/storage?key=${encodeURIComponent(item.storageKey)}`}
          className="h-[280px] w-full border-0 bg-zinc-900"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-[10px] bg-zinc-950 px-6 py-10 text-center ring-1 ring-border/70">
      <FileText className="size-8 text-zinc-500" />
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-zinc-200">
          Preview unavailable for {item.fileExt} files
        </p>
        <p className="text-[11.5px] text-zinc-500">
          Download the untouched original file to inspect locally.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onDownload}
        className="h-8 gap-1.5 rounded-lg border-2 border-border/80 text-xs cursor-pointer"
      >
        <Download className="size-3.5" />
        Download Original
      </Button>
    </div>
  );
}

const SOURCE_EDIT_OPTIONS: ControlOption[] = EVIDENCE_SOURCES.map((s) => ({
  value: s,
  label: EVIDENCE_SOURCE_LABELS[s],
}));

function EvidenceEditForm({
  item,
  saving,
  onSave,
  onCancel,
}: {
  item: EvidenceDetailItem;
  saving: boolean;
  onSave: (patch: EvidenceUpdatePatch) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = React.useState(item.title);
  const [source, setSource] = React.useState(item.source);
  const [locationFound, setLocationFound] = React.useState(item.locationFound || "");
  const [description, setDescription] = React.useState(item.description || "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error("Evidence title cannot be empty.");
      return;
    }
    await onSave({
      title: cleanTitle,
      source,
      locationFound: locationFound.trim(),
      description: description.trim(),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-[10px] border-2 border-zinc-800 bg-zinc-950/60 p-3.5"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="insp-edit-title" className={EVIDENCE_LABEL_CLASS}>
          Title
        </label>
        <Input
          id="insp-edit-title"
          value={title}
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
          className={EVIDENCE_CONTROL_CLASS}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="insp-edit-source" className={EVIDENCE_LABEL_CLASS}>
          Source
        </label>
        <EvidenceSelect
          id="insp-edit-source"
          value={source}
          onValueChange={setSource}
          options={SOURCE_EDIT_OPTIONS}
          ariaLabel="Evidence source"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="insp-edit-loc" className={EVIDENCE_LABEL_CLASS}>
          Location
        </label>
        <Input
          id="insp-edit-loc"
          value={locationFound}
          maxLength={200}
          placeholder="Collection location"
          onChange={(e) => setLocationFound(e.target.value)}
          className={EVIDENCE_CONTROL_CLASS}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="insp-edit-desc" className={EVIDENCE_LABEL_CLASS}>
          Description
        </label>
        <Textarea
          id="insp-edit-desc"
          rows={3}
          value={description}
          maxLength={2000}
          placeholder="Context or handling observations..."
          onChange={(e) => setDescription(e.target.value)}
          className="min-h-[76px] resize-y rounded-[9px] border-2 border-zinc-800 bg-zinc-900/75 dark:bg-zinc-900/75 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20"
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={onCancel}
          className="h-8 rounded-lg border-2 border-zinc-800 px-3 text-xs text-zinc-300 hover:bg-zinc-800/70 hover:text-zinc-100 cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={saving}
          className="h-8 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-3 text-xs font-medium text-white hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
        >
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

export function EvidencePreviewPanel({
  item,
  loading,
  cases,
  editRequest,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onDownload,
  onDelete,
  onUpdateEvidence,
}: EvidencePreviewPanelProps) {
  const reducedMotion = useReducedMotion();
  const [addingTagId, setAddingTagId] = React.useState<string | null>(null);
  const [tagDraft, setTagDraft] = React.useState("");
  const [savingTag, setSavingTag] = React.useState(false);
  const [savingMeta, setSavingMeta] = React.useState(false);
  const [movingCaseId, setMovingCaseId] = React.useState<string | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [custodyOpen, setCustodyOpen] = React.useState(false);
  const lastNonceRef = React.useRef<number>(0);

  const editing = Boolean(item && editingId === item.id);
  const movingCase = Boolean(item && movingCaseId === item.id);
  const addingTag = Boolean(item && addingTagId === item.id);

  React.useEffect(() => {
    if (!editRequest || !item || editRequest.id !== item.id) return;
    if (editRequest.nonce === lastNonceRef.current) return;
    lastNonceRef.current = editRequest.nonce;
    const raf = requestAnimationFrame(() => {
      if (item.canEdit) setEditingId(item.id);
    });
    return () => cancelAnimationFrame(raf);
  }, [editRequest, item]);

  const caseOptions = React.useMemo<ControlOption[]>(
    () =>
      cases.map((c) => ({
        value: c.id,
        label: c.caseNumber,
        subtitle: c.title,
      })),
    [cases]
  );

  const statusOptions = React.useMemo<ControlOption[]>(() => {
    if (!item) return [];
    return EVIDENCE_STATUSES.filter((s) => {
      if (item.canVerify) return true;
      if (s === item.status) return true;
      return s !== "VERIFIED" && s !== "REJECTED";
    }).map((s) => ({
      value: s,
      label: EVIDENCE_STATUS_LABELS[s] || s,
    }));
  }, [item]);

  const handleSaveEdit = async (patch: EvidenceUpdatePatch) => {
    if (!item || savingMeta) return;
    setSavingMeta(true);
    try {
      await onUpdateEvidence(item.id, patch);
      setEditingId(null);
      toast.success("Evidence details updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update evidence.");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleStatusChange = async (nextStatus: string) => {
    if (!item || nextStatus === item.status || savingMeta) return;
    setSavingMeta(true);
    try {
      await onUpdateEvidence(item.id, { status: nextStatus });
      toast.success(`Status updated to ${EVIDENCE_STATUS_LABELS[nextStatus] || nextStatus}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update status.");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleMoveCase = async (nextCaseId: string) => {
    if (!item || !nextCaseId || nextCaseId === item.caseId || savingMeta) {
      setMovingCaseId(null);
      return;
    }
    setSavingMeta(true);
    try {
      await onUpdateEvidence(item.id, { caseId: nextCaseId });
      setMovingCaseId(null);
      const target = cases.find((c) => c.id === nextCaseId);
      toast.success(
        target ? `Moved evidence to ${target.caseNumber}.` : "Moved evidence to selected case."
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to move evidence.");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!item || savingMeta) return;
    const nextStatus = item.status === "ARCHIVED" ? "PENDING" : "ARCHIVED";
    setSavingMeta(true);
    try {
      await onUpdateEvidence(item.id, { status: nextStatus });
      toast.success(nextStatus === "ARCHIVED" ? "Evidence archived." : "Evidence restored.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update archive state.");
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !tagDraft.trim() || savingTag) return;
    const clean = tagDraft.trim();
    if (item.tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTagDraft("");
      setAddingTagId(null);
      return;
    }
    setSavingTag(true);
    try {
      await onUpdateEvidence(item.id, { tags: [...item.tags, clean] });
      setTagDraft("");
      setAddingTagId(null);
    } catch {
      toast.error("Unable to save tag.");
    } finally {
      setSavingTag(false);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    if (!item || savingTag) return;
    setSavingTag(true);
    try {
      await onUpdateEvidence(item.id, {
        tags: item.tags.filter((t) => t !== tag),
      });
    } catch {
      toast.error("Unable to remove tag.");
    } finally {
      setSavingTag(false);
    }
  };

  const durationLabel = item ? formatDuration(item.durationSec) : null;
  const isArchived = item?.status === "ARCHIVED";

  return (
    <div className="flex h-full flex-col bg-[#0F0F13] text-foreground">
      {/* Compact Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b-2 border-border/60 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            aria-label="Previous evidence"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            aria-label="Next evidence"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="size-4" />
          </button>
          <span className="ml-1 truncate text-xs font-medium text-muted-foreground">
            {item?.shortId || "Inspector"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {item?.canEdit && (
            <button
              type="button"
              onClick={() => setEditingId((prev) => (prev === item.id ? null : item.id))}
              aria-label="Edit evidence"
              className={cn(
                "rounded-md p-1.5 transition-colors cursor-pointer",
                editing
                  ? "bg-[#665AEF]/20 text-[#c4b8ff]"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <Pencil className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <ScrollArea className="flex-1 min-h-0">
        {loading && !item ? (
          <div className="flex items-center justify-center gap-2 py-20 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-[#a594fd]" />
            Loading evidence...
          </div>
        ) : item ? (
          <AnimatePresence mode="wait">
            <motion.div
              key={item.id}
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0 }}
              transition={{
                duration: EVIDENCE_MOTION_DURATION.viewSwitch,
                ease: EVIDENCE_MOTION_EASE.framer,
              }}
              className="flex flex-col gap-5 px-5 py-4"
            >
              <MediaViewer key={item.id} item={item} onDownload={() => onDownload(item)} />

              {editing ? (
                <EvidenceEditForm
                  key={`${item.id}-${item.updatedAt}`}
                  item={item}
                  saving={savingMeta}
                  onSave={handleSaveEdit}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <h2 className="font-heading text-base leading-snug font-semibold text-foreground break-words">
                    {item.title}
                  </h2>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.fileName}
                  </p>
                </div>
              )}

              {/* Minimal two-column metadata (no bordered sub-cards or row icons) */}
              <dl className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 border-t-2 border-border/50 pt-4 text-xs">
                <dt className="text-muted-foreground">Evidence ID</dt>
                <dd className="font-mono text-zinc-200 tabular-nums">{item.shortId}</dd>

                <dt className="text-muted-foreground">Case ID</dt>
                <dd className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/case-details/${item.caseNumber}`}
                      className="truncate font-medium text-foreground tabular-nums hover:text-[#a594fd] hover:underline"
                    >
                      {item.caseNumber}
                    </Link>
                    {item.canEdit && cases.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setMovingCaseId((prev) => (prev === item.id ? null : item.id))
                        }
                        className="shrink-0 text-[11px] font-medium text-[#a594fd] hover:text-[#c4b8ff] cursor-pointer"
                      >
                        {movingCase ? "Cancel" : "Move"}
                      </button>
                    )}
                  </div>
                  {movingCase && (
                    <EvidenceSearchableCombobox
                      value={item.caseId}
                      disabled={savingMeta}
                      onValueChange={(nextId) => void handleMoveCase(nextId)}
                      options={caseOptions}
                      placeholder="Select case..."
                      searchPlaceholder="Search case ID or title..."
                      emptyText="No matching cases."
                      ariaLabel="Move evidence to case"
                      className="h-8 text-xs"
                    />
                  )}
                </dd>

                <dt className="text-muted-foreground">Type</dt>
                <dd className="text-zinc-200">
                  {EVIDENCE_CATEGORY_LABELS[item.category]} · {item.fileExt}
                </dd>

                <dt className="text-muted-foreground">Source</dt>
                <dd className="text-zinc-200">
                  {EVIDENCE_SOURCE_LABELS[item.source] || item.source}
                </dd>

                <dt className="text-muted-foreground">Uploaded</dt>
                <dd className="text-zinc-200 tabular-nums">
                  {formatEvidenceTimestamp(item.uploadedAt)}
                </dd>

                <dt className="text-muted-foreground">Uploaded By</dt>
                <dd className="text-zinc-200">{item.uploadedByName}</dd>

                <dt className="text-muted-foreground">File Size</dt>
                <dd className="text-zinc-200 tabular-nums">
                  {formatEvidenceBytes(item.fileSize)}
                </dd>

                {item.dimensions && (
                  <>
                    <dt className="text-muted-foreground">Dimensions</dt>
                    <dd className="text-zinc-200 tabular-nums">{item.dimensions}</dd>
                  </>
                )}

                {durationLabel && (
                  <>
                    <dt className="text-muted-foreground">Duration</dt>
                    <dd className="text-zinc-200 tabular-nums">{durationLabel}</dd>
                  </>
                )}

                {item.locationFound && (
                  <>
                    <dt className="text-muted-foreground">Location</dt>
                    <dd className="text-zinc-200 break-words">{item.locationFound}</dd>
                  </>
                )}

                <dt className="text-muted-foreground">Status</dt>
                <dd className="flex min-w-0 flex-col gap-1">
                  {item.canEdit ? (
                    <EvidenceSelect
                      value={item.status}
                      disabled={savingMeta}
                      onValueChange={(next) => void handleStatusChange(next)}
                      options={statusOptions}
                      ariaLabel="Verification status"
                      className={cn(
                        "h-8 data-[size=default]:h-8 text-xs font-medium",
                        EVIDENCE_STATUS_TEXT_CLASS[item.status] || "text-zinc-200"
                      )}
                    />
                  ) : (
                    <span
                      className={cn(
                        "font-medium",
                        EVIDENCE_STATUS_TEXT_CLASS[item.status] || "text-zinc-300"
                      )}
                    >
                      {EVIDENCE_STATUS_LABELS[item.status] || item.status}
                    </span>
                  )}
                  {item.verifiedBy && (
                    <span className="text-[11px] text-muted-foreground/80">
                      Verified by {item.verifiedBy}
                      {item.verifiedAt
                        ? ` · ${formatEvidenceTimestamp(item.verifiedAt)}`
                        : ""}
                    </span>
                  )}
                </dd>

                <dt className="text-muted-foreground">SHA-256</dt>
                <dd
                  title={item.sha256Hash}
                  className="truncate font-mono text-[11px] text-zinc-400"
                >
                  {item.sha256Hash}
                </dd>
              </dl>

              {/* Description */}
              {!editing && (
                <section className="flex flex-col gap-1.5 border-t-2 border-border/50 pt-4">
                  <h3 className="text-xs font-semibold text-foreground">Description</h3>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    {item.description || "No description recorded for this evidence item."}
                  </p>
                </section>
              )}

              {/* Compact Tags */}
              <section className="flex flex-col gap-2 border-t-2 border-border/50 pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-foreground">Tags</h3>
                  {item.canEdit && !addingTag && (
                    <button
                      type="button"
                      onClick={() => setAddingTagId(item.id)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#a594fd] hover:text-[#c4b8ff] cursor-pointer"
                    >
                      <Plus className="size-3" />
                      Add Tag
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {item.tags.length === 0 && !addingTag && (
                    <span className="text-xs text-muted-foreground/70">No tags assigned</span>
                  )}
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-md border-2 border-border/80 bg-zinc-900 px-2 py-0.5 text-[11.5px] text-zinc-300"
                    >
                      {tag}
                      {item.canEdit && (
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() => void handleRemoveTag(tag)}
                          className="text-zinc-500 hover:text-zinc-100 cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>

                {addingTag && (
                  <form onSubmit={handleAddTag} className="flex items-center gap-2">
                    <Input
                      autoFocus
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      placeholder="Enter tag..."
                      maxLength={32}
                      className="h-8 rounded-lg border-2 border-border/80 bg-background text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingTag || !tagDraft.trim()}
                      className="h-8 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] px-3 text-xs text-white hover:bg-[#5749DF] cursor-pointer"
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setAddingTagId(null);
                        setTagDraft("");
                      }}
                      className="h-8 px-2 text-xs cursor-pointer"
                    >
                      Cancel
                    </Button>
                  </form>
                )}
              </section>

              {/* Expandable Real Chain of Custody */}
              <section className="flex flex-col gap-2 border-t-2 border-border/50 pt-4">
                <button
                  type="button"
                  onClick={() => setCustodyOpen((o) => !o)}
                  className="flex items-center justify-between text-left text-xs font-semibold text-foreground cursor-pointer"
                >
                  <span>Chain of Custody ({item.custodyTimeline.length})</span>
                  <ChevronDown
                    className={cn(
                      "size-3.5 text-muted-foreground transition-transform duration-150",
                      custodyOpen && "rotate-180"
                    )}
                  />
                </button>
                {custodyOpen && (
                  <div className="flex flex-col gap-2.5 pt-1">
                    {item.custodyTimeline.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No custody audit entries recorded yet.
                      </p>
                    ) : (
                      item.custodyTimeline.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex flex-col gap-0.5 border-l-2 border-border/70 pl-3 text-xs"
                        >
                          <span className="font-medium text-zinc-200">{ev.action}</span>
                          <span className="text-muted-foreground">{ev.details}</span>
                          <span className="text-[11px] text-muted-foreground/75 tabular-nums">
                            {ev.actorName} · {formatEvidenceTimestamp(ev.createdAt)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </motion.div>
          </AnimatePresence>
        ) : null}
      </ScrollArea>

      {/* Fixed Inspector Actions Footer */}
      {item && (
        <div className="flex shrink-0 flex-col gap-2 border-t-2 border-border/60 bg-[#0C0C10] px-5 py-3.5">
          <Button
            render={<Link href={`/case-details/${item.caseNumber}`} />}
            nativeButton={false}
            className="h-9 w-full gap-2 rounded-lg border-2 border-[#665AEF] bg-[#665AEF] text-xs font-medium text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
          >
            <span>Open Related Case</span>
            <ExternalLink className="size-3.5" />
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onDownload(item)}
              className="h-9 flex-1 gap-1.5 rounded-lg border-2 border-border/80 bg-transparent text-xs font-medium text-foreground hover:bg-muted/60 cursor-pointer"
            >
              <Download className="size-3.5" />
              Download
            </Button>
            {item.canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingMeta}
                onClick={() => void handleArchiveToggle()}
                aria-label={isArchived ? "Restore evidence" : "Archive evidence"}
                className="h-9 gap-1.5 rounded-lg border-2 border-border/80 bg-transparent px-3 text-xs text-zinc-300 hover:bg-muted/60 hover:text-zinc-100 cursor-pointer"
              >
                {isArchived ? (
                  <ArchiveRestore className="size-3.5" />
                ) : (
                  <Archive className="size-3.5" />
                )}
              </Button>
            )}
            {item.canDelete && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onDelete(item)}
                aria-label="Delete evidence"
                className="h-9 rounded-lg border-2 border-border/80 bg-transparent px-3 text-xs text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
