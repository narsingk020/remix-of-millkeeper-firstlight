import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Camera, Upload, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language";

const BUCKET = "godown-photos";

export async function getSignedGodownUrl(path: string, expiresIn = 3600): Promise<string | null> {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, expiresIn);
  if (error) {
    console.error("Godown photo link could not be made:", error);
    return null;
  }
  return data?.signedUrl ?? null;
}

export function GodownPhotoThumb({
  path,
  className,
}: {
  path: string | null | undefined;
  className?: string;
}) {
  const { t } = useLanguage();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!path) {
      setUrl(null);
      return;
    }
    getSignedGodownUrl(path)
      .then((u) => {
        if (!active) return;
        setUrl(u);
        setFailed(!u);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path]);
  if (!path) return null;
  if (failed) {
    return (
      <div
        className={`${className ?? "h-24 w-24 rounded"} grid place-items-center border bg-muted p-1 text-center text-[10px] text-muted-foreground`}
      >
        {t("Photo could not be loaded")}
      </div>
    );
  }
  if (!url) return <div className={className ?? "h-24 w-24 rounded bg-muted animate-pulse"} />;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      <img
        src={url}
        alt={t("Godown storage")}
        className={className ?? "h-24 w-24 rounded object-cover border"}
      />
    </a>
  );
}

type Props = {
  value: string | null;
  onChange: (path: string | null) => void;
  label?: string;
  /** subfolder inside the bucket */
  folder?: string;
};

export function GodownPhotoInput({
  value,
  onChange,
  label = "Godown Photo (optional)",
  folder = "intake",
}: Props) {
  const { t } = useLanguage();
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  // Photos uploaded from this form and not kept: only these are deleted when removed or replaced.
  const uploadedHere = useRef<Set<string>>(new Set());
  const discard = (path: string | null) => {
    if (!path || !uploadedHere.current.has(path)) return;
    uploadedHere.current.delete(path);
    void supabase.storage
      .from(BUCKET)
      .remove([path])
      .then(({ error }: { error: unknown }) => {
        if (error) console.error("Godown photo could not be deleted:", error);
      });
  };

  useEffect(() => {
    let active = true;
    setPreviewFailed(false);
    if (!value) {
      setPreviewUrl(null);
      return;
    }
    getSignedGodownUrl(value)
      .then((u) => {
        if (!active) return;
        setPreviewUrl(u);
        setPreviewFailed(!u);
      })
      .catch(() => {
        if (active) setPreviewFailed(true);
      });
    return () => {
      active = false;
    };
  }, [value]);

  async function handleFile(f: File | undefined | null) {
    if (!f) return;
    setUploading(true);
    try {
      const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, f, {
        contentType: f.type || "image/jpeg",
        upsert: false,
      });
      if (error) throw error;
      discard(value);
      uploadedHere.current.add(path);
      onChange(path);
      toast.success(t("Photo uploaded"));
    } catch (e: any) {
      toast.error(e.message || t("Upload failed"));
    } finally {
      setUploading(false);
      if (uploadRef.current) uploadRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <Label>{label === "Godown Photo (optional)" ? t(label) : label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => cameraRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
          ) : (
            <Camera className="h-4 w-4 mr-1" />
          )}
          {t("Take Photo")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => uploadRef.current?.click()}
        >
          <Upload className="h-4 w-4 mr-1" /> {t("Upload")}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              discard(value);
              onChange(null);
            }}
          >
            <X className="h-4 w-4 mr-1" /> {t("Remove")}
          </Button>
        )}
        {value && previewFailed && (
          <span className="ml-auto text-xs text-muted-foreground">
            {t("Photo could not be loaded")}
          </span>
        )}
        {previewUrl && (
          <a href={previewUrl} target="_blank" rel="noreferrer" className="ml-auto">
            <img
              src={previewUrl}
              alt={t("Preview")}
              className="h-16 w-16 rounded object-cover border"
            />
          </a>
        )}
      </div>
    </div>
  );
}
