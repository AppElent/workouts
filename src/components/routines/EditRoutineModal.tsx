import { Modal, ModalHeader } from "#/components/ui/Modal";
import { useMessages } from "#/lib/i18n";
import {
	RoutineEditor,
	type RoutinePayload,
	type RoutineWithNames,
} from "./RoutineEditor";

export function EditRoutineModal({
	routine,
	open,
	onClose,
	onSave,
}: {
	routine: RoutineWithNames;
	open: boolean;
	onClose: () => void;
	onSave: (payload: RoutinePayload) => Promise<unknown>;
}) {
	const t = useMessages().routines;
	return (
		<Modal
			open={open}
			onOpenChange={(next) => !next && onClose()}
			className="sm:max-w-lg"
		>
			<ModalHeader title={t.editTitle} />
			<div className="p-5">
				<RoutineEditor
					initial={routine}
					submitLabel={t.save}
					onSubmit={onSave}
					onCancel={onClose}
				/>
			</div>
		</Modal>
	);
}
