/**
 * The review in progress, shared by the Apple Health screen and the review
 * sheet for the signed-in account (session memory, gone with the account).
 * The sheet reads Health when it opens; when there is nothing to review it
 * closes, and the Apple Health screen shows "Nothing found".
 */
import { useSyncExternalStore } from "react";
import { accountSlot, useAccountSlot } from "../../data/account-write";
import type { HealthReview } from "./apple-health-review";

export type ReviewStatus =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "ready"; review: HealthReview; since: number }
	/** Nothing to review; `alreadySeen` counts items imported or skipped before. */
	| { status: "empty"; alreadySeen: number }
	| { status: "error" };

export class HealthReviewSession {
	private value: ReviewStatus = { status: "idle" };
	private readonly listeners = new Set<() => void>();
	/** Each load gets a number; an answer for an older load is dropped. */
	private generation = 0;

	readonly subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	readonly snapshot = () => this.value;

	private set(value: ReviewStatus) {
		this.value = value;
		for (const listener of this.listeners) listener();
	}

	async load(since: number, read: () => Promise<HealthReview>) {
		const generation = ++this.generation;
		this.set({ status: "loading" });
		try {
			const review = await read();
			if (generation !== this.generation) return;
			const empty =
				review.running.length === 0 &&
				review.cycling.length === 0 &&
				review.weights.length === 0;
			this.set(
				empty
					? { status: "empty", alreadySeen: review.alreadySeen }
					: { status: "ready", review, since },
			);
		} catch {
			if (generation === this.generation) this.set({ status: "error" });
		}
	}

	/** A review is open or being read: the automatic import waits for it. */
	busy() {
		return this.value.status === "loading" || this.value.status === "ready";
	}

	reset() {
		this.generation++;
		this.set({ status: "idle" });
	}

	/** Closing the sheet forgets the review, but keeps "Nothing found" for the screen. */
	close() {
		if (this.value.status !== "empty") this.reset();
	}
}

const sessionSlot = accountSlot(() => new HealthReviewSession());

export function useAppleHealthSession() {
	const session = useAccountSlot(sessionSlot);
	const state = useSyncExternalStore(session.subscribe, session.snapshot);
	return [state, session] as const;
}
