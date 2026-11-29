import { useSignIn } from "@clerk/react";
import { useEffect, useId, useRef, useState } from "react";
import { fmt, useMessages } from "#/lib/i18n";
import { cn } from "#/lib/utils";
import { AuthButton } from "./AuthButton";
import { AuthError } from "./AuthError";
import { AuthField } from "./AuthField";
import { useClerkErrorMessage } from "./clerkError";
import {
	codeExpiry,
	endsAttempt,
	expiresCode,
	lockedBy,
	locksMethod,
	type SecondFactorOption,
	type SecondFactorStrategy,
	secondFactorOptions,
	sendSecondFactorCode,
	sendsCode,
	startedCodeExpired,
	startedLocked,
	startedSecondFactor,
	verifySecondFactor,
} from "./secondFactor";

/**
 * The second step of a sign-in on an account with MFA (or a new device under
 * Device Trust): an authenticator code, a texted or emailed code, or a backup
 * code. Shared by every way into a sign-in; built like the emailed-code step
 * of `SignInForm` so it reads as the same flow.
 *
 * The default method's first code is sent once, on mount. An attempt that
 * already has a method going (the page was reloaded) reopens on that method
 * and sends nothing: a new code is the person's to ask for, and the prompt
 * says so when the one sent has expired, now or while the page stays open, or
 * when too many wrong codes locked the method. Each other method the account has is
 * a link below, unless it is locked and sends no code; switching to a texted or
 * emailed one sends its code first. Too many wrong codes only lock the current
 * method, so the form stays open for a new code or another method; a locked
 * method is not tried again. An attempt that expired leaves only the way
 * back. Going back drops the Clerk attempt so the next sign-in starts clean.
 */
export function SecondFactorStep({
	onSuccess,
	onBack,
	notice: initialNotice = null,
}: {
	onSuccess?: () => void;
	onBack: () => void;
	/** Shown above the code field until the first action, e.g. after a reset. */
	notice?: string | null;
}) {
	const { signIn } = useSignIn();
	const { auth } = useMessages();
	const copy = auth.secondFactor;
	const errorMessage = useClerkErrorMessage();
	// Fixed at mount: going back empties the attempt before the form leaves.
	const [options] = useState(() =>
		secondFactorOptions(signIn.supportedSecondFactors),
	);
	const [started] = useState(() => startedSecondFactor(signIn, options));
	const [strategy, setStrategy] = useState<SecondFactorStrategy | null>(
		() => started ?? options[0]?.strategy ?? null,
	);
	// At mount for the code an earlier load sent, later when its time comes; a
	// new one clears it.
	const [codeExpired, setCodeExpired] = useState(
		() => !!started && sendsCode(started) && startedCodeExpired(signIn),
	);
	// Methods locked by an earlier load or on this page; a new code unlocks one.
	const [locked, setLocked] = useState<SecondFactorStrategy[]>(() =>
		started && startedLocked(signIn) ? [started] : [],
	);
	const current = options.find((option) => option.strategy === strategy);
	// A locked method that sends nothing stays locked, so it is no way on; one
	// that sends a code unlocks with the new code a switch sends.
	const others = options.filter(
		(option) =>
			option !== current &&
			(sendsCode(option.strategy) || !locked.includes(option.strategy)),
	);
	const methodLocked =
		others.length > 0 ? copy.methodLocked : copy.methodLockedOnly;
	const promptId = useId();
	const promptRef = useRef<HTMLParagraphElement>(null);
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(initialNotice);
	const [loading, setLoading] = useState(false);
	const [ended, setEnded] = useState(false);

	function fail(err: unknown, current: SecondFactorStrategy) {
		if (endsAttempt(err)) {
			setEnded(true);
			return;
		}
		setError(
			locksMethod(err) && !sendsCode(current)
				? methodLocked
				: errorMessage(err),
		);
	}

	async function run(
		current: SecondFactorStrategy,
		action: () => Promise<boolean>,
		{ keepNotice = false } = {},
	): Promise<boolean> {
		setError(null);
		if (!keepNotice) setNotice(null);
		setLoading(true);
		try {
			return await action();
		} catch (err) {
			fail(err, current);
			return false;
		} finally {
			setLoading(false);
		}
	}

	async function send(next: SecondFactorStrategy) {
		const { error } = await sendSecondFactorCode(signIn, next);
		if (error) throw error;
		setCodeExpired(false);
		if (sendsCode(next)) setLocked((held) => held.filter((s) => s !== next));
		return true;
	}

	// Switches the prompt when the code expires with the page open. Timers stand
	// still while a phone or laptop sleeps, so a return to the page checks too.
	const expiry = codeExpiry(signIn, strategy);
	useEffect(() => {
		if (expiry === null || expiry <= Date.now()) return;
		let timer: ReturnType<typeof setTimeout>;
		function check(at: number) {
			clearTimeout(timer);
			const left = at - Date.now();
			if (left <= 0) setCodeExpired(true);
			// Longer than `setTimeout` can wait: look again then.
			else timer = setTimeout(check, Math.min(left, 2 ** 31 - 1), at);
		}
		const recheck = () => check(expiry);
		recheck();
		document.addEventListener("visibilitychange", recheck);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", recheck);
		};
	}, [expiry]);

	// The default method's first code, under any notice the step opened with.
	// The ref covers an effect run twice.
	const firstSend = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on mount; later sends go through resend and switchTo.
	useEffect(() => {
		if (firstSend.current || started || !strategy || !sendsCode(strategy)) {
			return;
		}
		firstSend.current = true;
		void run(strategy, () => send(strategy), { keepNotice: true });
	}, []);

	function submit(e: React.FormEvent) {
		e.preventDefault();
		if (!strategy || loading || ended) return;
		// Clerk keeps a locked method locked however long the person waits, and
		// answers another try with a rate limit that says to wait. The prompt
		// says what to do: read it out again instead.
		if (locked.includes(strategy)) {
			setError(null);
			setNotice(null);
			promptRef.current?.focus();
			return;
		}
		if (signIn.status !== "complete" && !code.trim()) {
			setError(copy.codeMissing);
			return;
		}
		return run(strategy, async () => {
			// A verified factor whose `finalize()` failed only needs the retry.
			if (signIn.status !== "complete") {
				const { error } = await verifySecondFactor(
					signIn,
					strategy,
					code.trim(),
				);
				// The prompt says so, and a locked method is not tried again.
				if (lockedBy(signIn, strategy, error) && !locked.includes(strategy)) {
					setLocked([...locked, strategy]);
					return false;
				}
				// The prompt says so, as it does for a lock.
				// A prompt that already says so is read out again instead.
				if (expiresCode(error) && sendsCode(strategy)) {
					if (codeExpired) promptRef.current?.focus();
					else setCodeExpired(true);
					return false;
				}
				if (error) throw error;
			}
			if (signIn.status !== "complete") {
				setError(copy.notFinished);
				return false;
			}
			const { error } = await signIn.finalize();
			if (error) throw error;
			onSuccess?.();
			return true;
		});
	}

	function resend() {
		if (!strategy || loading) return;
		return run(strategy, async () => {
			await send(strategy);
			setNotice(copy.resent);
			return true;
		});
	}

	async function switchTo(next: SecondFactorStrategy) {
		if (loading || next === strategy) return;
		if (await run(next, () => send(next))) {
			setCode("");
			setStrategy(next);
		}
	}

	async function back() {
		if (loading) return;
		setLoading(true);
		try {
			await signIn.reset();
		} catch {
			// The attempt is dropped locally either way; nothing to show.
		}
		onBack();
	}

	// The form (and its focused field) leaves for the error view: keep focus
	// on the step so keyboard and screen-reader users land on the message.
	const errorView = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (ended) errorView.current?.focus();
	}, [ended]);

	function destination(option: SecondFactorOption) {
		return (
			option.safeIdentifier ??
			(option.strategy === "phone_code" ? copy.yourPhone : copy.yourEmail)
		);
	}

	const backLink = (
		<button
			type="button"
			className="hover:underline disabled:opacity-60"
			disabled={loading}
			onClick={back}
		>
			{copy.backToSignIn}
		</button>
	);

	if (!current || ended) {
		return (
			<div
				ref={errorView}
				tabIndex={-1}
				className="flex flex-col gap-3 outline-none"
			>
				<AuthError message={ended ? copy.attemptEnded : copy.noMethod} />
				<div className="mt-1 text-xs text-text-muted">{backLink}</div>
			</div>
		);
	}

	const backup = current.strategy === "backup_code";

	function promptFor({ strategy }: SecondFactorOption) {
		if (locked.includes(strategy)) {
			if (!sendsCode(strategy)) return methodLocked;
			return others.length > 0 ? copy.codeLockedOther : copy.codeLocked;
		}
		return codeExpired ? copy.codeExpired : copy.prompt[strategy];
	}

	return (
		<form onSubmit={submit} noValidate className="flex flex-col gap-3">
			<h2 className="text-base font-semibold text-text">{copy.title}</h2>
			<AuthError message={error} />
			{/* Always mounted, so screen readers announce a notice set later. */}
			<p className="text-sm text-text empty:hidden" role="status">
				{notice}
			</p>
			{/* Announces a change under the same method. A switch brings a new one,
			    which only the field it describes reads, as it takes focus. */}
			<p
				key={`prompt-${current.strategy}`}
				id={promptId}
				ref={promptRef}
				tabIndex={-1}
				className={cn(
					"text-sm outline-none",
					locked.includes(current.strategy) ? "text-danger" : "text-text-muted",
				)}
				aria-live="polite"
			>
				{fmt(promptFor(current), {
					destination: destination(current),
					resend: copy.resend,
				})}
			</p>
			<AuthField
				key={current.strategy}
				label={backup ? copy.backupCode : copy.code}
				type="text"
				inputMode={backup ? "text" : "numeric"}
				autoComplete={backup ? "off" : "one-time-code"}
				autoFocus
				describedBy={promptId}
				value={code}
				onChange={setCode}
				required
			/>
			<AuthButton loading={loading}>{copy.submit}</AuthButton>
			<div className="mt-1 flex flex-col items-start gap-2 text-xs text-text-muted">
				{sendsCode(current.strategy) ? (
					<button
						type="button"
						className="hover:underline disabled:opacity-60"
						disabled={loading}
						onClick={resend}
					>
						{copy.resend}
					</button>
				) : null}
				{others.map((option) => (
					<button
						key={option.strategy}
						type="button"
						className="hover:underline disabled:opacity-60"
						disabled={loading}
						onClick={() => switchTo(option.strategy)}
					>
						{fmt(copy.switchTo[option.strategy], {
							destination: destination(option),
						})}
					</button>
				))}
				{backLink}
			</div>
		</form>
	);
}
