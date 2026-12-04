import type { FunctionReturnType } from "convex/server";
import { useRef } from "react";
import { api } from "../../convex/api";
import { useOnline } from "../../convex/online";
import { useQuery } from "../../convex/query-cache";
import { useI18n } from "../../i18n";
import { useConfirm } from "../../ui/confirm-dialog";
import { FormNote, FormSection, TextAction } from "../../ui/form";
import { useTestDataReset } from "../local-data/account-data-maintenance-provider";

export function TestDataSection() {
	const status = useQuery(api.testData.availability, {});
	if (!status?.available) return null;
	return <TestDataActions blocker={status.blocker} />;
}

function TestDataActions({
	blocker,
}: {
	blocker: FunctionReturnType<typeof api.testData.availability>["blocker"];
}) {
	const online = useOnline();
	const { t } = useI18n();
	const c = t.testData;
	const confirm = useConfirm();
	const reset = useTestDataReset();
	const pending = useRef(false);
	async function run(mode: "load" | "clear") {
		if (pending.current || !online || blocker) return;
		pending.current = true;
		try {
			if (
				await confirm({
					title: c[mode],
					message: `${mode === "load" ? c.loadConfirm : c.clearConfirm} ${c.preserved}`,
					confirmLabel: c[mode],
					cancelLabel: c.cancel,
					destructive: true,
				})
			)
				reset(mode);
		} finally {
			pending.current = false;
		}
	}
	return (
		<FormSection title={c.title} footer={c.description}>
			{blocker ? (
				<FormNote>{c.refusals[blocker]}</FormNote>
			) : !online ? (
				<FormNote>{c.offline}</FormNote>
			) : null}
			<TextAction
				label={c.load}
				disabled={!online || !!blocker}
				onPress={() => void run("load")}
			/>
			<TextAction
				label={c.clear}
				tone="destructive"
				disabled={!online || !!blocker}
				onPress={() => void run("clear")}
			/>
		</FormSection>
	);
}
