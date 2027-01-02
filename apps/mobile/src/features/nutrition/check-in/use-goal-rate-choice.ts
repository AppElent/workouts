import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { api } from "../../../convex/api";
import { useI18n } from "../../../i18n";
import { useScreenWrite } from "../../../ui/use-screen-write";
import { type RateKey, rateValue } from "./check-in-format";

/**
 * Saves the goal per week as the person taps it. The last choice shows at
 * once and wins: a tap while a save runs is saved right after it instead of
 * being dropped. `chosen` is null once every choice is saved.
 */
export function useGoalRateChoice() {
	const copy = useI18n().t.checkIn;
	const write = useScreenWrite();
	const setGoalRate = useMutation(api.energyBalance.setGoalRate);
	const [chosen, setChosen] = useState<RateKey | null>(null);
	const latest = useRef<RateKey | null>(null);
	const saving = useRef(false);
	const choose = async (key: RateKey) => {
		latest.current = key;
		setChosen(key);
		if (saving.current) return;
		saving.current = true;
		let next = key;
		for (;;) {
			const goalRate = rateValue(next);
			await write.run(copy.rateError, () => setGoalRate({ goalRate }), {
				key: "rate",
			});
			if (latest.current === null || latest.current === next) break;
			next = latest.current;
		}
		saving.current = false;
		setChosen(null);
	};
	return { chosen, choose };
}
