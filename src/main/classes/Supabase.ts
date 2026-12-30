// src/services/SupabaseService.ts
import { createClient, Session, SupabaseClient, User } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import { GHOSTS_BUCKET, LEGACY_GHOSTS_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from "../utils/config";

// "<user id>/<sha256>.trn", the only key shape the storage policy accepts.
// Older rows use "trainers/<user id>/<sha256>.trn" and live in the legacy S3 bucket.
const STORAGE_KEY_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f]{64}\.trn$/;

export interface Trainer {
	id: number;
	user_id: string;
	username: string;
	map: string;
	bike: string;
	bike_category: string;
	laptime: number;
	recorded_at: string;
	file_key: string;
	file_url: string;
}
type TrainerRow = {
	id: number;
	user_id: string;
	map: string;
	laptime: number;
	bike: string;
	bike_category: string;
	recorded_at: string;
	file_key: string;
	profiles: { username: string };
};

export default class SupabaseService {
	public supabase: SupabaseClient;

	constructor() {
		const url = SUPABASE_URL;
		const key = SUPABASE_ANON_KEY;

		if (!url || !key) {
			throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
		}

		this.supabase = createClient(url, key);
	}

	/** Mirrors the renderer's login state. Pass null to sign out. */
	async setSession(session: { access_token: string; refresh_token: string } | null) {
		// setSession(null) throws and keeps the old login, so signing out has to be explicit
		const { error } = session
			? await this.supabase.auth.setSession(session)
			: await this.supabase.auth.signOut({ scope: "local" });
		if (error) console.error("Failed to update login state:", error.message);
	}

	async getSession(): Promise<Session | null> {
		const {
			data: { session },
			error,
		} = await this.supabase.auth.getSession();
		if (error) throw error;
		return session;
	}

	/** Returns the current User or null */
	async getUser(): Promise<User | null> {
		const {
			data: { user },
			error,
		} = await this.supabase.auth.getUser();
		if (error) throw error;
		return user;
	}

	async uploadTrainer(opts: {
		userId: string;
		map: string;
		laptime: number;
		filePath: string;
		fileName: string;
		fileHash: string;
		recordedAt: Date;
		bike: string;
		bikeCategory: string;
	}) {
		const session = await this.getSession();
		if (!session) throw new Error("Must be signed in to upload trainer");

		const { map, laptime, filePath, fileName, fileHash, recordedAt, bike, bikeCategory } = opts;

		// 1) Build a *deterministic* key based on user + hash. The storage policy rejects any other user's prefix,
		//    so take the id from the session rather than from the caller.
		const userId = session.user.id;
		const fileKey = `${userId}/${fileHash}.trn`;

		// 2) Upload before recording the row, so a failed upload is retried next time instead of
		//    leaving a row that points at a missing file
		await this.uploadGhostFile(filePath, fileKey);

		// 3) Try inserting the metadata row, but do NOTHING on conflict (same user_id+file_hash)
		const { data, error } = await this.supabase
			.from("trainers")
			.upsert(
				{
					user_id: userId,
					map,
					laptime,
					recorded_at: recordedAt.toISOString(),
					bike: bike,
					bike_category: bikeCategory,
					file_hash: fileHash,
					file_key: fileKey,
				},
				{
					onConflict: "user_id,file_hash",
					ignoreDuplicates: true,
				}
			)
			.select("*");

		if (error) {
			// only real errors (e.g. FK violations) should bubble
			throw error;
		}

		// 4) If `data` is empty, it meant a conflict happened
		if (!data || data?.length === 0) {
			console.log(`↩️  Trainer ${fileName} already exists.`);
			return;
		}

		console.log(`✅  Uploaded ${fileName} and recorded in DB.`);
	}

	/** Uploads as the signed-in user; the bucket's RLS policy decides whether the write is allowed. */
	private async uploadGhostFile(filePath: string, fileKey: string): Promise<void> {
		const { error } = await this.supabase.storage.from(GHOSTS_BUCKET).upload(fileKey, await fs.readFile(filePath), {
			contentType: "application/octet-stream",
			upsert: false,
		});

		// Keys are content hashes, so an existing object is this same file from an earlier attempt.
		// storage-js reports duplicates as a generic 400, leaving only the message to tell them apart.
		if (error && error.message !== "The resource already exists") {
			throw error;
		}
	}

	private getGhostUrl(fileKey: string): string {
		if (STORAGE_KEY_PATTERN.test(fileKey)) {
			return this.supabase.storage.from(GHOSTS_BUCKET).getPublicUrl(fileKey).data.publicUrl;
		}
		return `${LEGACY_GHOSTS_URL}/${encodeURIComponent(fileKey)}`;
	}

	/**
	 * Fetches all trainers for a given user, with public URLs.
	 */
	async getTrainers(): Promise<Trainer[]> {
		console.log("Getting trainers");
		const { data, error } = await this.supabase
			.from<"trainers", TrainerRow>("trainers") // TableName, RowType
			.select(
				`id,
				user_id,
				map,
				laptime,
				recorded_at,
				bike,
				bike_category,
				file_key,
				profiles ( username )`
			)
			.order("recorded_at", { ascending: false });

		if (error) throw error;

		// typescript is so dumb sometimes man
		const rows = (data ?? []) as unknown as TrainerRow[]; // now correctly typed as TrainerRow[]
		console.log("Raw data retrieved: ", rows);

		return rows.map((t) => ({
			id: t.id,
			user_id: t.user_id,
			username: t.profiles?.username ?? "",
			map: t.map,
			bike: t.bike,
			bike_category: t.bike_category,
			laptime: t.laptime,
			recorded_at: t.recorded_at,
			file_key: t.file_key,
			file_url: this.getGhostUrl(t.file_key),
		}));
	}
}
