import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTER,
  isFilterActive,
  matchesFilter,
  normalizeFilter,
  parsePlaysInput,
} from "./filters";
import type { TrackMeta } from "./types";

const meta = (overrides: Partial<TrackMeta> = {}): TrackMeta => ({
  uri: "spotify:track:1",
  title: "Test Song",
  artist: "Test Artist",
  album: "Test Album",
  popularity: 70,
  plays: 1_500_000,
  genres: ["Dance Pop", "House"],
  djBpm: 124,
  djKey: "8A",
  ...overrides,
});

describe("filters", () => {
  it("detects active criteria and normalizes ranges/keys", () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    const f = normalizeFilter({ ...EMPTY_FILTER, bpmMin: 140, bpmMax: 120, keys: ["8a", "8A"], genre: " House " });
    expect(f.bpmMin).toBe(120);
    expect(f.bpmMax).toBe(140);
    expect(f.keys).toEqual(["8A"]);
    expect(f.genre).toBe("House");
    expect(isFilterActive(f)).toBe(true);
  });

  it("parses raw and shorthand play counts", () => {
    expect(parsePlaysInput("500K")).toBe(500_000);
    expect(parsePlaysInput("1.5m")).toBe(1_500_000);
    expect(parsePlaysInput("2B")).toBe(2_000_000_000);
    expect(parsePlaysInput("123456")).toBe(123456);
    expect(parsePlaysInput("")).toBeNull();
  });

  it("matches all criteria together", () => {
    const filter = normalizeFilter({
      ...EMPTY_FILTER,
      bpmMin: 120,
      bpmMax: 130,
      popularityMin: 60,
      playsMin: 1_000_000,
      keys: ["8A", "9A"],
      genre: "house",
    });
    expect(matchesFilter(meta(), { uri: "spotify:track:1" }, filter)).toBe(true);
    expect(matchesFilter(meta({ djBpm: 150 }), { uri: "spotify:track:1" }, filter)).toBe(false);
    expect(matchesFilter(meta({ djKey: "10A" }), { uri: "spotify:track:1" }, filter)).toBe(false);
    expect(matchesFilter(meta({ popularity: 40 }), { uri: "spotify:track:1" }, filter)).toBe(false);
    expect(matchesFilter(meta({ plays: 10_000 }), { uri: "spotify:track:1" }, filter)).toBe(false);
    expect(matchesFilter(meta({ genres: ["Rock"] }), { uri: "spotify:track:1" }, filter)).toBe(false);
  });

  it("prefers native hydrated bpm/key and applies text search", () => {
    const filter = normalizeFilter({ ...EMPTY_FILTER, bpmMin: 125, keys: ["5B"], text: "tinashe" });
    const item = {
      uri: "spotify:track:1",
      name: "Native Track",
      bpm: 128,
      key: { camelotKey: "5B" },
      artists: [{ name: "Tinashe" }],
    };
    expect(
      matchesFilter(meta({ title: "Different", djBpm: 100, djKey: "8A" }), item, filter)
    ).toBe(true);
  });
});
