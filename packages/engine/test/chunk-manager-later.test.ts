import { afterEach, describe, expect, it, vi } from "vitest";
import { ChunkManager } from "../src/space/chunk-manager";

const ASSETS = {
	city: { id: "city", type: "model" },
	people: { id: "people", type: "model", enableAnimation: true },
	hat: { id: "hat", type: "model", parentId: "people" },
};

function setup(prepare?: (c: any) => Promise<void>) {
	vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
		ok: true,
		status: 200,
		json: async () => ({ presets: {}, assets: String(url).includes("0_0_0") ? ASSETS : {} }),
	})));

	const created: any[] = [];
	const manager = new ChunkManager();
	manager.init({
		use: () => () => {},
		components: {
			byId: () => null,
			byType: () => [],
			create: async (entry: any) => {
				const component = { ...entry, visible: true, wasDisposed: false, destroy() { this.wasDisposed = true; } };
				created.push(component);
				return component;
			},
		},
	}, { loadLater: (e) => e.enableAnimation === true, prepare });

	return { manager, created, ids: () => created.map((c) => c.id) };
}

afterEach(() => vi.unstubAllGlobals());

describe("loadLater", () => {
	it("holds late components, and what is attached to them, until they are released", async () => {
		const { manager, ids } = setup();

		await manager.loadChunk("0_0_0");
		expect(ids()).toEqual(["city"]);

		await manager.releaseLater();
		expect(ids()).toEqual(["city", "people", "hat"]);
	});

	it("shows a late component only once it is prepared", async () => {
		const seen: boolean[] = [];
		const { manager, created } = setup(async (c) => void seen.push(c.visible));

		await manager.loadChunk("0_0_0");
		await manager.releaseLater();

		expect(seen).toEqual([false, false]);
		expect(created.every((c) => c.visible)).toBe(true);
	});

	it("drops late components when the player leaves the chunk meanwhile", async () => {
		let go = () => {};
		const { manager, created, ids } = setup(() => new Promise<void>((r) => (go = r)));

		await manager.loadChunk("0_0_0");
		const later = manager.releaseLater();
		await vi.waitFor(() => expect(ids()).toContain("people"));
		await manager.loadChunk("0_0_-1");
		go();
		await later;

		expect(ids()).not.toContain("hat");
		expect(created.every((c) => c.wasDisposed)).toBe(true);
	});

	it("brings them in by itself when a chunk is loaded after the release", async () => {
		const { manager, ids } = setup();

		await manager.releaseLater();
		await manager.loadChunk("0_0_0");
		await vi.waitFor(() => expect(ids()).toContain("hat"));
	});
});
