import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

const SHARE_CACHE = "session-images";
const READ_WINDOW = 5 * 60 * 1000;

function expireAfterRead(directory: Directory) {
	setTimeout(() => {
		try {
			if (directory.exists) directory.delete();
		} catch {
			// Cache eviction can race deletion. Retry leftovers on the next launch.
		}
	}, READ_WINDOW);
}

/** A process killed during handoff loses its timer. Give any surviving
 * recipients a full read window after restart, scoped to prior exports. */
export function cleanPreviousSessionImages() {
	try {
		const cache = new Directory(Paths.cache, SHARE_CACHE);
		if (!cache.exists) return;
		for (const entry of cache.list()) {
			if (entry instanceof Directory) expireAfterRead(entry);
		}
	} catch {
		// An unavailable cache must not prevent startup.
	}
}

export async function sharePng(png: string) {
	// Do not reuse a URI that Android may already have granted to a recipient.
	const directory = new Directory(Paths.cache, SHARE_CACHE, randomUUID());
	directory.create({ intermediates: true });
	let handedOff = false;

	try {
		const file = new File(directory, "session.png");
		file.create();
		file.write(png, { encoding: "base64" });
		await Sharing.shareAsync(file.uri, {
			mimeType: "image/png",
			UTI: "public.png",
		});
		handedOff = true;
	} finally {
		// Expo does not distinguish Android chooser cancellation from selection.
		// A recipient can open the URI asynchronously after shareAsync resolves.
		if (handedOff && Platform.OS === "android") expireAfterRead(directory);
		else directory.delete();
	}
}
