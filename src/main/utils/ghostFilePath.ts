import path from "path";

// Characters Windows forbids in file names, so no real track or category name can contain them.
// Keep in sync with the constraint in supabase-ghost-names.sql.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\\/:*?"<>|\x00-\x1f\x7f]/;

function isSafeName(name: unknown): name is string {
	return typeof name === "string" && name.length > 0 && name.length <= 100 && !FORBIDDEN.test(name);
}

/**
 * Builds the install path for a ghost. The names come from other users' uploads, so they are
 * untrusted: throws unless the result is a file directly inside trainersPath.
 */
export function ghostFilePath(trainersPath: string, mapName: unknown, bikeCategory: unknown): string {
	if (!isSafeName(mapName) || !isSafeName(bikeCategory)) {
		throw new Error("This ghost has an invalid track or bike name");
	}
	const dest = path.resolve(trainersPath, `${mapName}_${bikeCategory}.trn`);
	if (path.dirname(dest) !== path.resolve(trainersPath)) {
		throw new Error("This ghost has an invalid track or bike name");
	}
	return dest;
}
