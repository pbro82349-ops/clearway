"use client";

import { useEffect, useRef, useState } from "react";
import HazardIcon from "./HazardIcon";
import { HAZARDS, HAZARD_TYPES, type HazardType } from "@/lib/hazards";
import type { Mode } from "@/lib/ors";

type Props = {
  mode: Mode;
  onSubmit: (input: { type: HazardType; note: string; photo?: string }) => Promise<void>;
  onCancel: () => void;
};

const MAX_NOTE = 140;

/** Shrink a photo in the browser so reports stay small and fast. */
async function shrinkPhoto(file: File, maxSide = 900): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't a photo we can read."));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.72;
    let data = canvas.toDataURL("image/jpeg", quality);
    while (data.length > 550_000 && quality > 0.35) {
      quality -= 0.12;
      data = canvas.toDataURL("image/jpeg", quality);
    }
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Put the types that matter for the current mode first
function orderedTypes(mode: Mode): HazardType[] {
  return [...HAZARD_TYPES].sort(
    (a, b) => Number(HAZARDS[b].affects.includes(mode)) - Number(HAZARDS[a].affects.includes(mode)),
  );
}

export default function ReportSheet({ mode, onSubmit, onCancel }: Props) {
  const [type, setType] = useState<HazardType | null>(null);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!type) {
      setError("Choose what kind of hazard it is.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ type, note: note.trim(), photo });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="report-sheet" role="dialog" aria-labelledby="report-title" onSubmit={submit}>
      <h2 id="report-title">What&apos;s here?</h2>
      <p className="hint">Tap a different spot on the map to move the pin.</p>

      <div className="hz-grid" role="radiogroup" aria-label="Hazard type">
        {orderedTypes(mode).map((t, i) => (
          <button
            key={t}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            role="radio"
            aria-checked={type === t}
            className={`hz-option hz-${t}${type === t ? " is-selected" : ""}`}
            onClick={() => {
              setType(t);
              setError(null);
            }}
          >
            <span className="hz-option-icon">
              <HazardIcon type={t} size={20} />
            </span>
            <span className="hz-option-label">{HAZARDS[t].label}</span>
          </button>
        ))}
      </div>
      {type && <p className="hz-hint">{HAZARDS[type].hint}</p>}

      <label className="report-field">
        <span>Note (optional)</span>
        <input
          type="text"
          maxLength={MAX_NOTE}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Ice under the snow by the bus stop"
        />
      </label>

      <label className="report-field photo-field">
        <span>Photo (optional)</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return setPhoto(undefined);
            try {
              setPhoto(await shrinkPhoto(file));
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo} alt="Your photo" className="photo-preview" />}
      </label>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="report-actions">
        <button type="button" className="btn-quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Posting…" : "Post report"}
        </button>
      </div>
    </form>
  );
}
