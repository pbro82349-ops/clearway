"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Place } from "@/lib/types";

type Props = {
  label: string;
  pinLetter: "A" | "B";
  value: Place | null;
  near: { lat: number; lng: number };
  placeholder: string;
  onSelect: (place: Place | null) => void;
  onError: (message: string) => void;
};

export default function SearchField({ label, pinLetter, value, near, placeholder, onSelect, onError }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState(value?.label ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typedRef = useRef(false);
  const nearRef = useRef(near);
  nearRef.current = near;

  // Keep the box in sync when the place is set from the map
  useEffect(() => {
    typedRef.current = false;
    setText(value?.label ?? "");
    setOpen(false);
  }, [value]);

  // Debounced address search
  useEffect(() => {
    if (!typedRef.current) return;
    const q = text.trim();
    if (q.length < 3) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { lat, lng } = nearRef.current;
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lat=${lat}&lng=${lng}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          onError(data.error ?? "Address search failed.");
          return;
        }
        setResults(data.places ?? []);
        setActive(-1);
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") onError("Couldn't reach address search.");
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, onError]);

  function choose(place: Place) {
    onSelect(place);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active >= 0 ? active : 0]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        <span className={`dot dot-${pinLetter === "A" ? "start" : "end"}`} aria-hidden>
          {pinLetter}
        </span>
        {label}
      </label>
      <div className="field-input">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            typedRef.current = true;
            setText(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onFocus={() => results.length > 0 && typedRef.current && setOpen(true)}
        />
        {text && (
          <button
            type="button"
            className="clear"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              typedRef.current = false;
              setText("");
              setResults([]);
              onSelect(null);
            }}
          >
            ×
          </button>
        )}
      </div>
      {open && results.length > 0 && (
        <ul id={listId} role="listbox" className="suggestions">
          {results.map((place, i) => (
            <li
              key={`${place.lng},${place.lat},${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(place);
              }}
            >
              {place.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
