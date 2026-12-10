/**
 * `plugins/with-watch-core.js` (APP-1183) on a small Xcode project: the watch
 * app and its complications both compile `targets/watch-core/`.
 */
const {
	addWatchCore,
}: {
	addWatchCore: (project: unknown) => string[];
} = require("../../../plugins/with-watch-core.js");

type Ref = { value: string; comment?: string };
type Entry = {
	name?: string;
	path?: string;
	children?: Ref[];
	fileSystemSynchronizedGroups?: Ref[];
};

function project() {
	const objects: Record<string, Record<string, Entry | string>> = {
		PBXGroup: {
			TARGETS: {
				path: '"../targets"',
				children: [{ value: "WATCH", comment: "watch" }],
			},
			TARGETS_comment: "expo:targets",
		},
		PBXNativeTarget: {
			APP: { name: "Foundry" },
			W: { name: "watch", fileSystemSynchronizedGroups: [{ value: "WATCH" }] },
			WW: { name: "watchwidgets" },
		},
	};
	return { hash: { project: { objects } }, generateUuid: () => "CORE" };
}

describe("addWatchCore", () => {
	it("adds the core folder once and makes both watch targets compile it", () => {
		const pbx = project();
		expect(addWatchCore(pbx)).toEqual(["watch", "watchwidgets"]);
		const { objects } = pbx.hash.project;
		const core = { value: "CORE", comment: "watch-core" };
		expect(objects.PBXFileSystemSynchronizedRootGroup.CORE).toMatchObject({
			path: "watch-core",
		});
		const targets = objects.PBXNativeTarget as Record<string, Entry>;
		expect(targets.W.fileSystemSynchronizedGroups).toContainEqual(core);
		expect(targets.WW.fileSystemSynchronizedGroups).toEqual([core]);
		expect(targets.APP.fileSystemSynchronizedGroups).toBeUndefined();

		// A second prebuild without --clean changes nothing.
		pbx.generateUuid = () => "OTHER";
		expect(addWatchCore(pbx)).toEqual([]);
		expect((objects.PBXGroup.TARGETS as Entry).children).toEqual([
			{ value: "WATCH", comment: "watch" },
			core,
		]);
	});

	it("fails the prebuild when a watch target is missing", () => {
		const pbx = project();
		delete pbx.hash.project.objects.PBXNativeTarget.WW;
		expect(() => addWatchCore(pbx)).toThrow(/watchwidgets/);
	});
});
