import { describe, expect, it } from "vitest";
import { AnimationClip } from "three";
// @ts-ignore plain JS module
import { makeEmotes } from "../src/internal/avatar/vrm/emotes";

describe("built-in emotes", () => {
  const emotes = makeEmotes();

  it("builds the moves, the hoverboard, water and home clips", () => {
    expect(Object.keys(emotes).sort()).toEqual([
      "BOW",
      "CHEER",
      "CLAP",
      "COOKING",
      "DANCE1",
      "DANCE2",
      "EATING",
      "ENERGY_BLAST",
      "FLOATDOWN",
      "HOVERBOARD",
      "HOVERCHARGE",
      "HOVERFAIL",
      "HOVERKICK",
      "HOVEROLLIE",
      "HOVERPUSH",
      "HOVERSHOVE",
      "HOVERVARIAL",
      "POINT",
      "SHRUG",
      "SITTINGFLOOR",
      "SLEEPING",
      "SWIM",
      "TREAD",
      "WAVE",
      "YOGA",
    ]);
  });

  it("gives clips three.js can parse, with finite unit rotations", () => {
    for (const e of Object.values<any>(emotes)) {
      const clip = AnimationClip.parse(e.clip);
      expect(clip.duration).toBeGreaterThan(0);
      expect(clip.tracks.length).toBeGreaterThan(10);
      for (const t of clip.tracks) {
        expect(t.name.startsWith("mixamorig")).toBe(true);
        for (const v of t.values) expect(Number.isFinite(v)).toBe(true);
        if (t.name.endsWith(".quaternion")) {
          for (let i = 0; i < t.values.length; i += 4) {
            const n = Math.hypot(t.values[i], t.values[i + 1], t.values[i + 2], t.values[i + 3]);
            expect(n).toBeCloseTo(1, 5);
          }
        }
      }
    }
  });

  it("loops the poses and plays the wave and energy blast once", () => {
    expect(emotes.SITTINGFLOOR.emote.loop).toBe("repeat");
    for (const name of ["WAVE", "CLAP", "POINT", "CHEER", "SHRUG", "BOW"]) expect(emotes[name].emote.loop).toBe("once");
    expect(emotes.ENERGY_BLAST.emote.loop).toBe("once");
    expect(emotes.HOVERBOARD.emote.loop).toBe("repeat");
    expect(emotes.HOVERKICK.emote.loop).toBe("once");
    expect(emotes.HOVERPUSH.emote.loop).toBe("repeat");
    expect(emotes.HOVERSHOVE.emote.loop).toBe("once");
    expect(emotes.HOVERVARIAL.emote.loop).toBe("once");
    expect(emotes.HOVERCHARGE.emote.loop).toBe("once");
    expect(emotes.HOVEROLLIE.emote.loop).toBe("once");
    expect(emotes.HOVERFAIL.emote.loop).toBe("once");
  });
});

describe("hips turn", () => {
  it("turns the hips in the hoverboard stance (side-on)", () => {
    const e = makeEmotes();
    const clip = AnimationClip.parse(e.HOVERBOARD.clip);
    const hips = clip.tracks.find((t) => t.name === "mixamorigHips.quaternion")!;
    // 90 degrees about Y: y component ~ sin(45 deg)
    expect(Math.abs(hips.values[1])).toBeGreaterThan(0.6);
  });
});

describe("in the water", () => {
  const { SWIM, TREAD } = makeEmotes();

  it("both loop, and end where they start", () => {
    for (const e of [SWIM, TREAD]) {
      expect(e.emote.loop).toBe("repeat");
      for (const t of AnimationClip.parse(e.clip).tracks) {
        const size = t.getValueSize();
        for (let i = 0; i < size; i++) expect(Math.abs(t.values[t.values.length - size + i])).toBeCloseTo(Math.abs(t.values[i]), 5);
      }
    }
  });

  it("swims lying on the front, treads water upright", () => {
    const turn = (e: any) => AnimationClip.parse(e.clip).tracks.find((t) => t.name === "mixamorigHips.quaternion")!.values[0];
    expect(turn(SWIM)).toBeGreaterThan(0.6); // about +X: head towards +Z
    expect(turn(TREAD)).toBeLessThan(0.1);
  });
});
