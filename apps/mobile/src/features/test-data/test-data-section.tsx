import { useAuth } from "@clerk/expo";
import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api } from "../../convex/api";
import { useOnline } from "../../convex/online";
import { useQuery } from "../../convex/query-cache";
import { usePersonalFoods } from "../../data/personal-foods";
import { todayIsoDate } from "../../dates/calendar-day";
import { useI18n } from "../../i18n";
import { useConfirm } from "../../ui/confirm-dialog";
import { FormNote, FormSection, TextAction } from "../../ui/form";
import { useToast } from "../../ui/toast";
import { writeFailureMessage } from "../../ui/use-screen-write";

type Mode = "load" | "clear";

/**
 * The Settings "Test data" section (docs/contracts/test-data.md). Shown only
 * to accounts on TEST_DATA_EMAILS; Load and Clear touch only test data, so
 * the device keeps its stores and only reads the changed foods back.
 */
export function TestDataSection() {
	const status = useQuery(api.testData.availability, {});
	if (!status?.available) return null;
	return <TestDataActions />;
}

function TestDataActions() {
	const { userId } = useAuth();
	const online = useOnline();
	const { t } = useI18n();
	const c = t.testData;
	const confirm = useConfirm();
	const toast = useToast();
	const foods = usePersonalFoods();
	const load = useMutation(api.testData.load);
	const clear = useMutation(api.testData.clear);
	const pending = useRef(false);
	const [busy, setBusy] = useState<Mode | null>(null);
	async function run(mode: Mode) {
		if (pending.current || !online || !userId) return;
		pending.current = true;
		try {
			if (
				!(await confirm({
					title: mode === "load" ? c.loadConfirmTitle : c.clearConfirmTitle,
					message: mode === "load" ? c.loadConfirmBody : c.clearConfirmBody,
					confirmLabel: mode === "load" ? c.loadConfirm : c.clearConfirm,
					cancelLabel: c.cancel,
					destructive: true,
				}))
			)
				return;
			setBusy(mode);
			const { libraryIds } =
				mode === "load"
					? await load({ today: todayIsoDate(), expectedSubject: userId })
					: await clear({ expectedSubject: userId });
			await foods.account.refreshRecords(libraryIds);
			toast.success(mode === "load" ? c.loaded : c.cleared);
		} catch (error) {
			toast.error(writeFailureMessage(error, t.errors, c.failed));
		} finally {
			pending.current = false;
			setBusy(null);
		}
	}
	const disabled = !online || !!busy;
	return (
		<FormSection title={c.title} footer={c.description}>
			{busy ? (
				<FormNote>{busy === "load" ? c.loading : c.clearing}</FormNote>
			) : !online ? (
				<FormNote>{c.offline}</FormNote>
			) : null}
			<TextAction
				label={c.load}
				disabled={disabled}
				onPress={() => void run("load")}
			/>
			<TextAction
				label={c.clear}
				tone="destructive"
				disabled={disabled}
				onPress={() => void run("clear")}
			/>
		</FormSection>
	);
}
