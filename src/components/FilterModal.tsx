import React from "react";
import {
  CAMELOT_KEYS,
  EMPTY_FILTER,
  formatPlaysFilterValue,
  normalizeFilter,
  parseNumberInput,
  parsePlaysInput,
  type PlaylistFilter,
} from "../lib/filters";

interface Props {
  initial: PlaylistFilter;
  onSave: (filter: PlaylistFilter) => void;
  onClear: () => void;
  onClose: () => void;
}

interface FormState {
  bpmMin: string;
  bpmMax: string;
  popularityMin: string;
  popularityMax: string;
  playsMin: string;
  playsMax: string;
  keys: string[];
  genre: string;
  text: string;
}

function numberToInput(n: number | null) {
  return n == null ? "" : String(n);
}

function filterToForm(filter: PlaylistFilter): FormState {
  return {
    bpmMin: numberToInput(filter.bpmMin),
    bpmMax: numberToInput(filter.bpmMax),
    popularityMin: numberToInput(filter.popularityMin),
    popularityMax: numberToInput(filter.popularityMax),
    playsMin: formatPlaysFilterValue(filter.playsMin),
    playsMax: formatPlaysFilterValue(filter.playsMax),
    keys: [...filter.keys],
    genre: filter.genre,
    text: filter.text,
  };
}

export function FilterModal({ initial, onSave, onClear, onClose }: Props) {
  const [form, setForm] = React.useState<FormState>(() => filterToForm(initial));

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleKey = (key: string) => {
    setForm((prev) => ({
      ...prev,
      keys: prev.keys.includes(key) ? prev.keys.filter((k) => k !== key) : [...prev.keys, key],
    }));
  };

  const save = () => {
    const filter = normalizeFilter({
      bpmMin: parseNumberInput(form.bpmMin),
      bpmMax: parseNumberInput(form.bpmMax),
      popularityMin: parseNumberInput(form.popularityMin),
      popularityMax: parseNumberInput(form.popularityMax),
      playsMin: parsePlaysInput(form.playsMin),
      playsMax: parsePlaysInput(form.playsMax),
      keys: form.keys,
      genre: form.genre,
      text: form.text,
    });
    onSave(filter);
    onClose();
  };

  return (
    <div className="ptc-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ptc-modal ptc-modal-wide" onClick={(e) => e.stopPropagation()}>
        <h2>Filter Playlist View</h2>
        <p>
          Show only tracks matching every criterion. View-only — the playlist itself isn&rsquo;t changed. Leave a field
          blank to ignore it.
        </p>

        <div className="ptc-section">
          <h3>BPM range</h3>
          <div className="ptc-range-row">
            <input
              type="number"
              inputMode="decimal"
              placeholder="Min BPM"
              value={form.bpmMin}
              onChange={(e) => set("bpmMin", e.target.value)}
            />
            <span>to</span>
            <input
              type="number"
              inputMode="decimal"
              placeholder="Max BPM"
              value={form.bpmMax}
              onChange={(e) => set("bpmMax", e.target.value)}
            />
          </div>
        </div>

        <div className="ptc-section">
          <h3>Key (Camelot)</h3>
          <p className="ptc-section-hint">No selection = any key. Select one or more keys to include.</p>
          <div className="ptc-key-grid">
            {CAMELOT_KEYS.map((key) => (
              <label
                key={key}
                className={`ptc-key-chip${form.keys.includes(key) ? " ptc-key-chip-selected" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={form.keys.includes(key)}
                  onChange={() => toggleKey(key)}
                />
                <span>{key}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="ptc-section">
          <h3>Popularity range</h3>
          <p className="ptc-section-hint">
            No upper cap — Spotify popularity can exceed 100 (some tracks reach 160+). Enter any value.
          </p>
          <div className="ptc-range-row">
            <input
              type="number"
              inputMode="numeric"
              placeholder="Min (e.g. 100)"
              value={form.popularityMin}
              onChange={(e) => set("popularityMin", e.target.value)}
            />
            <span>to</span>
            <input
              type="number"
              inputMode="numeric"
              placeholder="Max (e.g. 200)"
              value={form.popularityMax}
              onChange={(e) => set("popularityMax", e.target.value)}
            />
          </div>
        </div>

        <div className="ptc-section">
          <h3>Plays range</h3>
          <p className="ptc-section-hint">Accepts raw counts or shorthand: <code>500K</code>, <code>1M</code>, <code>1.5B</code>.</p>
          <div className="ptc-range-row">
            <input
              type="text"
              placeholder="Min plays (e.g. 1M)"
              value={form.playsMin}
              onChange={(e) => set("playsMin", e.target.value)}
            />
            <span>to</span>
            <input
              type="text"
              placeholder="Max plays"
              value={form.playsMax}
              onChange={(e) => set("playsMax", e.target.value)}
            />
          </div>
        </div>

        <div className="ptc-section">
          <h3>Genre &amp; text</h3>
          <div className="ptc-filter-text-row">
            <label>
              Genre contains
              <input
                type="text"
                placeholder="e.g. House"
                value={form.genre}
                onChange={(e) => set("genre", e.target.value)}
              />
            </label>
            <label>
              Title / artist / album contains
              <input
                type="text"
                placeholder="e.g. Tinashe"
                value={form.text}
                onChange={(e) => set("text", e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="ptc-modal-actions">
          <button
            className="ptc-btn-secondary"
            type="button"
            onClick={() => {
              setForm(filterToForm(EMPTY_FILTER));
              onClear();
              onClose();
            }}
          >
            Clear filter
          </button>
          <button className="ptc-btn-secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="ptc-btn-primary" type="button" onClick={save}>
            Apply filter
          </button>
        </div>
      </div>
    </div>
  );
}
