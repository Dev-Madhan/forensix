"use client";

import * as React from "react";
import { FileUp, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import {
  ALL_ALLOWED_DROP_ACCEPT,
  TIGRIS_UPLOAD_LIMITS,
  tigrisEvidenceValidator,
} from "@/lib/evidence-upload-config";
import {
  EVIDENCE_SOURCES,
  EVIDENCE_SOURCE_LABELS,
  formatEvidenceBytes,
  type EvidenceCaseOption,
  type EvidenceDetailItem,
} from "../types";
import {
  EVIDENCE_CONTROL_CLASS,
  EVIDENCE_LABEL_CLASS,
  EvidenceSearchableCombobox,
  EvidenceSelect,
  type ControlOption,
} from "./evidence-form-controls";

interface QueuedFile {
  id: string;
  file: File;
  progress: number;
  status: "ready" | "uploading" | "done" | "error" | "duplicate" | "cancelled";
  error?: string;
}

interface EvidenceUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cases: EvidenceCaseOption[];
  onUploaded: (item?: EvidenceDetailItem) => void;
}

const CONTROL_CLASS = EVIDENCE_CONTROL_CLASS;

const CATEGORY_OPTIONS: ControlOption[] = [
  { value: "AUTO", label: "Auto-detect from file" },
  { value: "IMAGE", label: "Image" },
  { value: "VIDEO", label: "Video" },
  { value: "DOCUMENT", label: "Document" },
  { value: "AUDIO", label: "Audio" },
  { value: "PHYSICAL", label: "Physical" },
  { value: "BIOMETRIC", label: "Biometric" },
  { value: "BALLISTIC", label: "Ballistic" },
];

const SOURCE_OPTIONS: ControlOption[] = EVIDENCE_SOURCES.map((s) => ({
  value: s,
  label: EVIDENCE_SOURCE_LABELS[s],
}));

const CONFIDENTIALITY_OPTIONS: ControlOption[] = [
  { value: "INTERNAL", label: "Internal Use" },
  { value: "LAW_ENFORCEMENT_SENSITIVE", label: "Law Enforcement Sensitive" },
  { value: "CONFIDENTIAL", label: "Confidential" },
  { value: "RESTRICTED", label: "Restricted Disclosure" },
];

export function EvidenceUploadDialog({
  open,
  onOpenChange,
  cases,
  onUploaded,
}: EvidenceUploadDialogProps) {
  const [files, setFiles] = React.useState<QueuedFile[]>([]);
  const [dragActive, setDragActive] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [caseId, setCaseId] = React.useState(cases[0]?.id || "");
  const [category, setCategory] = React.useState("AUTO");
  const [source, setSource] = React.useState("CRIME_SCENE");
  const [description, setDescription] = React.useState("");
  const [locationFound, setLocationFound] = React.useState("");
  const [collectedAt, setCollectedAt] = React.useState("");
  const [collectedBy, setCollectedBy] = React.useState("");
  const [confidentiality, setConfidentiality] = React.useState("LAW_ENFORCEMENT_SENSITIVE");
  const [tags, setTags] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [uploading, setUploading] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const xhrMapRef = React.useRef<Map<string, XMLHttpRequest>>(new Map());
  const cancelledAllRef = React.useRef(false);

  React.useEffect(() => {
    const xhrMap = xhrMapRef.current;
    return () => {
      xhrMap.forEach((xhr) => xhr.abort());
      xhrMap.clear();
    };
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming).slice(0, TIGRIS_UPLOAD_LIMITS.MAX_BATCH_FILES);
    const additions: QueuedFile[] = [];

    for (const f of list) {
      const err = tigrisEvidenceValidator(f);
      if (err) {
        toast.error(err.message);
        continue;
      }
      additions.push({
        id: `${f.name}-${f.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: f,
        progress: 0,
        status: "ready",
      });
    }

    if (additions.length > 0) {
      setFiles((prev) => [...prev, ...additions].slice(0, TIGRIS_UPLOAD_LIMITS.MAX_BATCH_FILES));
      setErrors((prev) => ({ ...prev, files: "" }));
      if (!title.trim() && additions.length === 1) {
        const baseName = additions[0].file.name.replace(/\.[^/.]+$/, "");
        setTitle(baseName);
      }
    }
  };

  const removeFile = (id: string) => {
    const active = xhrMapRef.current.get(id);
    if (active) {
      active.abort();
      xhrMapRef.current.delete(id);
    }
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const cancelSingleUpload = (id: string) => {
    const active = xhrMapRef.current.get(id);
    if (active) {
      active.abort();
      xhrMapRef.current.delete(id);
    }
  };

  const resetAll = () => {
    xhrMapRef.current.forEach((xhr) => xhr.abort());
    xhrMapRef.current.clear();
    setFiles([]);
    setTitle("");
    setDescription("");
    setLocationFound("");
    setCollectedAt("");
    setCollectedBy("");
    setTags("");
    setErrors({});
    setCategory("AUTO");
    setSource("CRIME_SCENE");
  };

  const uploadSingleFile = (
    qItem: QueuedFile,
    totalQueueCount: number,
    allowDuplicate = false
  ): Promise<EvidenceDetailItem | undefined> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhrMapRef.current.set(qItem.id, xhr);

      setFiles((prev) =>
        prev.map((f) =>
          f.id === qItem.id ? { ...f, progress: 0, status: "uploading", error: undefined } : f
        )
      );

      const formData = new FormData();
      formData.append("file", qItem.file);
      formData.append("caseId", caseId);
      formData.append(
        "title",
        totalQueueCount === 1 && title.trim() ? title.trim() : qItem.file.name
      );
      formData.append("category", category);
      formData.append("source", source);
      if (description.trim()) formData.append("description", description.trim());
      if (locationFound.trim()) formData.append("locationFound", locationFound.trim());
      if (collectedAt) formData.append("collectedAt", collectedAt);
      if (collectedBy.trim()) formData.append("collectedBy", collectedBy.trim());
      formData.append("confidentiality", confidentiality);
      if (tags.trim()) formData.append("tags", tags.trim());
      if (allowDuplicate) formData.append("allowDuplicate", "1");

      xhr.upload.onprogress = (ev) => {
        if (!ev.lengthComputable) return;
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        setFiles((prev) =>
          prev.map((f) => (f.id === qItem.id ? { ...f, progress: pct, status: "uploading" } : f))
        );
      };

      xhr.onload = () => {
        xhrMapRef.current.delete(qItem.id);
        let parsed: { error?: string; item?: EvidenceDetailItem; duplicateId?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          // ignore
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          setFiles((prev) =>
            prev.map((f) =>
              f.id === qItem.id ? { ...f, progress: 100, status: "done", error: undefined } : f
            )
          );
          resolve(parsed.item);
        } else if (xhr.status === 409) {
          const msg = parsed.error || "Identical file already exists in this case.";
          setFiles((prev) =>
            prev.map((f) =>
              f.id === qItem.id ? { ...f, progress: 0, status: "duplicate", error: msg } : f
            )
          );
          reject(new Error(msg));
        } else {
          const msg = parsed.error || "Upload failed.";
          setFiles((prev) =>
            prev.map((f) =>
              f.id === qItem.id ? { ...f, progress: 0, status: "error", error: msg } : f
            )
          );
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => {
        xhrMapRef.current.delete(qItem.id);
        setFiles((prev) =>
          prev.map((f) =>
            f.id === qItem.id
              ? { ...f, progress: 0, status: "error", error: "Network error" }
              : f
          )
        );
        reject(new Error("Network error while uploading."));
      };

      xhr.onabort = () => {
        xhrMapRef.current.delete(qItem.id);
        setFiles((prev) =>
          prev.map((f) =>
            f.id === qItem.id
              ? { ...f, progress: 0, status: "cancelled", error: "Upload cancelled" }
              : f
          )
        );
        reject(new DOMException("Upload cancelled", "AbortError"));
      };

      xhr.open(
        "POST",
        allowDuplicate ? "/api/evidence/upload?allowDuplicate=1" : "/api/evidence/upload"
      );
      xhr.send(formData);
    });

  const handleRetrySingle = async (qItem: QueuedFile, allowDuplicate = false) => {
    if (uploading || !caseId) return;
    setUploading(true);
    try {
      const created = await uploadSingleFile(qItem, files.length, allowDuplicate);
      toast.success(`Uploaded ${qItem.file.name}.`);
      onUploaded(created);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        toast.error(err instanceof Error ? err.message : `Failed to upload ${qItem.file.name}`);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;

    const nextErrors: Record<string, string> = {};
    if (files.length === 0) nextErrors.files = "Select at least one evidence file.";
    if (!caseId) nextErrors.caseId = "Select an associated case.";
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    cancelledAllRef.current = false;
    setUploading(true);
    let lastItem: EvidenceDetailItem | undefined;
    let successCount = 0;
    let failureCount = 0;
    const totalCount = files.length;

    for (const qItem of files) {
      if (cancelledAllRef.current) break;
      if (qItem.status === "done") continue;
      try {
        lastItem = await uploadSingleFile(qItem, totalCount, false);
        successCount += 1;
      } catch (err) {
        failureCount += 1;
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          toast.error(err instanceof Error ? err.message : `Failed to upload ${qItem.file.name}`);
        }
      }
    }

    setUploading(false);
    if (successCount > 0) {
      onUploaded(lastItem);
      toast.success(
        `Uploaded ${successCount} evidence ${successCount === 1 ? "file" : "files"}.`
      );
      if (failureCount === 0 && !cancelledAllRef.current) {
        resetAll();
        onOpenChange(false);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !uploading && onOpenChange(next)}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[88dvh] w-full max-w-[calc(100vw-32px)] flex-col gap-0 overflow-hidden rounded-[16px] border-2 border-zinc-800/90 bg-[#121215] p-0 text-zinc-100 ring-0 shadow-[0_24px_64px_rgba(0,0,0,0.65)] sm:max-w-[680px]"
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b-2 border-zinc-800/80 px-5 py-4 sm:px-6">
          <div className="flex flex-col gap-1">
            <DialogTitle className="font-heading text-[19px] font-semibold text-zinc-100">
              Upload Evidence
            </DialogTitle>
            <DialogDescription className="text-[13px] text-zinc-400">
              Add files and supporting information to an investigation.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={uploading}
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
            className="size-8 rounded-lg text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100 cursor-pointer"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Scrollable Content + Fixed Footer */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto px-5 py-5 sm:px-6">
            <div className="flex flex-col gap-5 pb-2">
              {/* Drop Zone */}
              <div className="flex flex-col gap-2">
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border-2 border-dashed px-5 py-6 text-center transition-colors duration-150",
                    dragActive
                      ? "border-[#665AEF] bg-[#665AEF]/10"
                      : "border-zinc-700/80 bg-zinc-900/45 hover:border-zinc-600 hover:bg-zinc-900/75"
                  )}
                >
                  <FileUp className="size-5 text-[#a594fd]" />
                  <div className="text-[13.5px] font-medium text-zinc-200">
                    Drop files here or <span className="text-[#a594fd] underline">browse</span>
                  </div>
                  <p className="text-[11.5px] text-zinc-500">
                    Images, documents &amp; audio up to 25 MB · Videos up to 100 MB (originals preserved)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ALL_ALLOWED_DROP_ACCEPT.join(",")}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
                {errors.files && (
                  <FieldError className="text-xs text-rose-400">{errors.files}</FieldError>
                )}

                {files.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {files.map((q) => (
                      <div
                        key={q.id}
                        className={cn(
                          "flex flex-col gap-1.5 rounded-[8px] border-2 bg-zinc-900/65 px-3 py-2 text-xs",
                          q.status === "done"
                            ? "border-emerald-500/40"
                            : q.status === "error" || q.status === "duplicate"
                            ? "border-rose-500/40"
                            : "border-zinc-800"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-zinc-200">
                            {q.file.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-2 text-zinc-400 tabular-nums">
                            <span>{formatEvidenceBytes(q.file.size)}</span>
                            {q.status === "uploading" && (
                              <>
                                <span>{q.progress}%</span>
                                <button
                                  type="button"
                                  onClick={() => cancelSingleUpload(q.id)}
                                  aria-label={`Cancel ${q.file.name}`}
                                  className="text-[11px] font-medium text-rose-400 hover:text-rose-300 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {q.status === "done" && (
                              <span className="text-[11px] font-medium text-emerald-400">
                                Uploaded
                              </span>
                            )}
                            {!uploading && q.status !== "uploading" && (
                              <button
                                type="button"
                                onClick={() => removeFile(q.id)}
                                aria-label={`Remove ${q.file.name}`}
                                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                              >
                                <X className="size-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {q.status === "uploading" && <Progress value={q.progress} />}
                        {q.error && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={cn(
                                "text-[11px]",
                                q.status === "cancelled" ? "text-amber-400" : "text-rose-400"
                              )}
                            >
                              {q.error}
                            </span>
                            {!uploading && (
                              <div className="flex items-center gap-2.5">
                                {q.status === "duplicate" && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRetrySingle(q, true)}
                                    className="text-[11px] font-medium text-amber-300 hover:text-amber-200 cursor-pointer"
                                  >
                                    Upload anyway
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleRetrySingle(q, false)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a594fd] hover:text-[#c4b8ff] cursor-pointer"
                                >
                                  <RotateCcw className="size-3" />
                                  Retry
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Details Grid */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field className="gap-1.5 sm:col-span-2">
                  <FieldLabel htmlFor="ev-title" className="text-[13px] font-medium text-zinc-200">
                    Evidence Title
                  </FieldLabel>
                  <Input
                    id="ev-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Auto-filled from file name"
                    className={CONTROL_CLASS}
                  />
                </Field>

                <Field className="gap-1.5" data-invalid={Boolean(errors.caseId) || undefined}>
                  <FieldLabel htmlFor="ev-case" className={EVIDENCE_LABEL_CLASS}>
                    Related Case
                  </FieldLabel>
                  <EvidenceSearchableCombobox
                    id="ev-case"
                    value={caseId}
                    onValueChange={(v) => {
                      setCaseId(v);
                      setErrors((p) => ({ ...p, caseId: "" }));
                    }}
                    options={cases.map((c) => ({
                      value: c.id,
                      label: c.caseNumber,
                      subtitle: c.title,
                    }))}
                    placeholder="Select case..."
                    searchPlaceholder="Search case ID or title..."
                    emptyText="No matching cases."
                    ariaLabel="Related case"
                  />
                  {errors.caseId && (
                    <FieldError className="text-xs text-rose-400">{errors.caseId}</FieldError>
                  )}
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-cat" className={EVIDENCE_LABEL_CLASS}>
                    Category
                  </FieldLabel>
                  <EvidenceSelect
                    id="ev-cat"
                    value={category}
                    onValueChange={setCategory}
                    options={CATEGORY_OPTIONS}
                    ariaLabel="Evidence category"
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-source" className={EVIDENCE_LABEL_CLASS}>
                    Evidence Source
                  </FieldLabel>
                  <EvidenceSelect
                    id="ev-source"
                    value={source}
                    onValueChange={setSource}
                    options={SOURCE_OPTIONS}
                    ariaLabel="Evidence source"
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-conf" className={EVIDENCE_LABEL_CLASS}>
                    Confidentiality
                  </FieldLabel>
                  <EvidenceSelect
                    id="ev-conf"
                    value={confidentiality}
                    onValueChange={setConfidentiality}
                    options={CONFIDENTIALITY_OPTIONS}
                    ariaLabel="Confidentiality level"
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-loc" className="text-[13px] font-medium text-zinc-200">
                    Collection Location <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Input
                    id="ev-loc"
                    value={locationFound}
                    onChange={(e) => setLocationFound(e.target.value)}
                    placeholder="e.g. Main entrance corridor"
                    className={CONTROL_CLASS}
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-date" className="text-[13px] font-medium text-zinc-200">
                    Collection Date <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Input
                    id="ev-date"
                    type="datetime-local"
                    value={collectedAt}
                    onChange={(e) => setCollectedAt(e.target.value)}
                    className={CONTROL_CLASS}
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-by" className="text-[13px] font-medium text-zinc-200">
                    Collected By <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Input
                    id="ev-by"
                    value={collectedBy}
                    onChange={(e) => setCollectedBy(e.target.value)}
                    placeholder="Officer name"
                    className={CONTROL_CLASS}
                  />
                </Field>

                <Field className="gap-1.5">
                  <FieldLabel htmlFor="ev-tags" className="text-[13px] font-medium text-zinc-200">
                    Tags <span className="font-normal text-zinc-500">(comma separated)</span>
                  </FieldLabel>
                  <Input
                    id="ev-tags"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="e.g. Weapon, CCTV, Primary"
                    className={CONTROL_CLASS}
                  />
                </Field>

                <Field className="gap-1.5 sm:col-span-2">
                  <FieldLabel htmlFor="ev-desc" className="text-[13px] font-medium text-zinc-200">
                    Description <span className="font-normal text-zinc-500">(optional)</span>
                  </FieldLabel>
                  <Textarea
                    id="ev-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Context or handling observations..."
                    className="min-h-[80px] resize-y rounded-[8px] border-2 border-zinc-800 bg-zinc-900/65 dark:bg-zinc-900/65 px-3 py-2 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus-visible:border-[#665AEF] focus-visible:ring-2 focus-visible:ring-[#665AEF]/20"
                  />
                </Field>
              </div>
            </div>
          </div>

          {/* Fixed Footer */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-t-2 border-zinc-800/80 bg-[#0F0F13] px-5 py-3.5 sm:px-6">
            <span className="text-xs text-zinc-500 tabular-nums">
              {files.length} {files.length === 1 ? "file" : "files"} selected
            </span>
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (uploading) {
                    cancelledAllRef.current = true;
                    xhrMapRef.current.forEach((xhr) => xhr.abort());
                    xhrMapRef.current.clear();
                    return;
                  }
                  onOpenChange(false);
                }}
                className="h-9 rounded-[8px] border-2 border-zinc-800 bg-transparent px-4 text-[13px] font-medium text-zinc-300 hover:bg-zinc-800/60 hover:text-zinc-100 cursor-pointer"
              >
                {uploading ? "Cancel Upload" : "Cancel"}
              </Button>
              <Button
                type="submit"
                disabled={uploading}
                className="h-9 gap-2 rounded-[8px] border-2 border-[#665AEF] bg-[#665AEF] px-4 text-[13px] font-medium text-white shadow-sm shadow-[#665AEF]/25 hover:border-[#5749DF] hover:bg-[#5749DF] cursor-pointer"
              >
                {uploading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <FileUp className="size-4" />
                    <span>Upload Evidence</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
