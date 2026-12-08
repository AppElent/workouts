import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useState } from "react";
import { useMessages } from "#/lib/i18n";
import { RoutineEditor } from "./RoutineEditor";

export function CreateRoutineForm() {
	const createRoutine = useMutation(api.routines.create);
	const [created, setCreated] = useState(0);
	const t = useMessages().routines.create;

	return (
		<section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
			<h2 className="text-sm font-semibold text-text">{t.title}</h2>
			<RoutineEditor
				key={created}
				submitLabel={t.submit}
				onSubmit={async (payload) => {
					await createRoutine(payload);
					setCreated((count) => count + 1);
				}}
			/>
		</section>
	);
}
