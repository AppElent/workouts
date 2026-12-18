/** Server limits for a body metric, shared by manual entry and the Health import. */
export const BODY_METRIC_LIMITS = {
	weight: { min: 1, max: 1000 },
	bodyFatPct: { min: 1, max: 75 },
	chest: { min: 1, max: 300 },
	waist: { min: 1, max: 300 },
	arms: { min: 1, max: 150 },
	thighs: { min: 1, max: 200 },
};
