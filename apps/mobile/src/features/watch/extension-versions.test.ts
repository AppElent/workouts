/**
 * The build-number plugin (`plugins/with-extension-versions.js`, APP-464,
 * APP-1178) on a small Xcode project: the iPhone app, the Live Activity
 * extension and the watch app, as prebuild writes them.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { IOSConfig } from "expo/config-plugins";

const {
	addVersionSyncPhases,
	PHASE_NAME,
}: {
	addVersionSyncPhases: (project: XcodeProject) => string[];
	PHASE_NAME: string;
} = require("../../../plugins/with-extension-versions.js");

type XcodeProject = ReturnType<typeof IOSConfig.XcodeUtils.getPbxproj>;

type Target = { name: string; sdk?: string; productType: string };

const APP = {
	name: "Foundry",
	productType: "com.apple.product-type.application",
};
const WIDGET = {
	name: "ExpoWidgetsTarget",
	productType: "com.apple.product-type.app-extension",
};
const WATCH = {
	name: "watch",
	sdk: "watchos",
	productType: "com.apple.product-type.application",
};
const WATCH_WIDGETS = {
	name: "watchwidgets",
	sdk: "watchos",
	productType: "com.apple.product-type.app-extension",
};

/** A pbxproj with one native target per entry, each with a Release configuration. */
function pbxproj(targets: Target[]): string {
	const id = (n: number) => `A0000000000000000000${String(n).padStart(4, "0")}`;
	const nativeTargets = targets
		.map(
			(target, i) => `		${id(i * 10)} /* ${target.name} */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = ${id(i * 10 + 1)};
			buildPhases = (
			);
			dependencies = (
			);
			name = ${target.name};
			productName = ${target.name};
			productType = "${target.productType}";
		};`,
		)
		.join("\n");
	const lists = targets
		.map(
			(_target, i) => `		${id(i * 10 + 1)} = {
			isa = XCConfigurationList;
			buildConfigurations = (
				${id(i * 10 + 2)} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};`,
		)
		.join("\n");
	const configurations = targets
		.map(
			(target, i) => `		${id(i * 10 + 2)} /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				INFOPLIST_FILE = "${target.name}/Info.plist";
${target.sdk ? `				SDKROOT = ${target.sdk};\n` : ""}			};
			name = Release;
		};`,
		)
		.join("\n");
	return `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 54;
	objects = {

/* Begin PBXNativeTarget section */
${nativeTargets}
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		B0000000000000000000000 /* Project object */ = {
			isa = PBXProject;
			buildConfigurationList = B0000000000000000000001;
			mainGroup = B0000000000000000000002;
			targets = (
${targets.map((target, i) => `				${id(i * 10)} /* ${target.name} */,`).join("\n")}
			);
		};
/* End PBXProject section */

/* Begin PBXGroup section */
		B0000000000000000000002 = {
			isa = PBXGroup;
			children = (
			);
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin XCBuildConfiguration section */
${configurations}
		B0000000000000000000003 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				SDKROOT = iphoneos;
			};
			name = Release;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
${lists}
		B0000000000000000000001 = {
			isa = XCConfigurationList;
			buildConfigurations = (
				B0000000000000000000003 /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		};
/* End XCConfigurationList section */
	};
	rootObject = B0000000000000000000000 /* Project object */;
}
`;
}

function project(targets: Target[]): XcodeProject {
	const root = mkdtempSync(path.join(tmpdir(), "extension-versions-"));
	const dir = path.join(root, "ios", "Foundry.xcodeproj");
	mkdirSync(dir, { recursive: true });
	writeFileSync(path.join(dir, "project.pbxproj"), pbxproj(targets));
	return IOSConfig.XcodeUtils.getPbxproj(root);
}

type Phase = { isa: string; shellScript: string; inputPaths: string[] };

function syncPhasesOf(xcode: XcodeProject, name: string): Phase[] {
	const [, target] = Object.entries(xcode.pbxNativeTargetSection()).find(
		([key, value]) =>
			!key.endsWith("_comment") && (value as { name: string }).name === name,
	) as [string, { buildPhases: { value: string; comment: string }[] }];
	const scripts = xcode.hash.project.objects.PBXShellScriptBuildPhase ?? {};
	return target.buildPhases
		.filter(({ comment }) => comment === PHASE_NAME)
		.map(({ value }) => scripts[value] as Phase);
}

describe("addVersionSyncPhases", () => {
	it("syncs the extensions and the watch app, not the iPhone app", () => {
		const xcode = project([APP, WIDGET, WATCH, WATCH_WIDGETS]);
		expect(addVersionSyncPhases(xcode).sort()).toEqual([
			"ExpoWidgetsTarget",
			"watch",
			"watchwidgets",
		]);
		expect(syncPhasesOf(xcode, "Foundry")).toHaveLength(0);
		for (const name of ["ExpoWidgetsTarget", "watch", "watchwidgets"]) {
			const [phase, ...more] = syncPhasesOf(xcode, name);
			expect(more).toHaveLength(0);
			expect(phase.inputPaths).toEqual(['"$(SRCROOT)/Foundry/Info.plist"']);
			expect(phase.shellScript).toContain(
				// biome-ignore lint/suspicious/noTemplateCurlyInString: the shell variable the script reads.
				'APP_PLIST=\\"${SRCROOT}/Foundry/Info.plist\\"',
			);
		}
	});

	it("adds nothing on a second run", () => {
		const xcode = project([APP, WIDGET, WATCH]);
		addVersionSyncPhases(xcode);
		expect(addVersionSyncPhases(xcode)).toEqual([]);
		expect(syncPhasesOf(xcode, "watch")).toHaveLength(1);
	});

	it("turns user-script sandboxing off only where it adds the phase", () => {
		const xcode = project([APP, WIDGET, WATCH]);
		addVersionSyncPhases(xcode);
		const settings = Object.values(
			xcode.pbxXCBuildConfigurationSection(),
		).filter(
			(value): value is { buildSettings: Record<string, string> } =>
				typeof value === "object",
		);
		const off = settings.filter(
			({ buildSettings }) =>
				buildSettings.ENABLE_USER_SCRIPT_SANDBOXING === "NO",
		);
		expect(
			off.map(({ buildSettings }) => buildSettings.INFOPLIST_FILE).sort(),
		).toEqual(['"ExpoWidgetsTarget/Info.plist"', '"watch/Info.plist"']);
	});

	it("refuses a project without exactly one iOS app", () => {
		expect(() => addVersionSyncPhases(project([WIDGET, WATCH]))).toThrow(
			"expected one iOS application target, found 0",
		);
		expect(() =>
			addVersionSyncPhases(project([APP, { ...APP, name: "Other" }])),
		).toThrow("found 2");
	});
});
