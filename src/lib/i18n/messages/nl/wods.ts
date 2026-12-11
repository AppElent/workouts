import type { wods as wodsEn } from "../en/wods";

export const wods: typeof wodsEn = {
	type: {
		forTime: "Op tijd",
		amrap: "AMRAP",
		emom: "EMOM",
		load: "Gewicht",
	},
	rxScaled: {
		rx: "RX",
		scaled: "Scaled",
	},
	timing: {
		timeCapSeconds: "Tijdslimiet",
		durationSeconds: "Duur",
	},
	timingMinutes: {
		timeCapSeconds: "Tijdslimiet (min)",
		durationSeconds: "Duur (min)",
	},
	timingAria: {
		timeCapSeconds: "WOD {number} tijdslimiet in minuten",
		durationSeconds: "WOD {number} duur in minuten",
	},
	score: {
		reps: "Herh.",
		rounds: "Rondes",
		minutes: "Min",
		seconds: "Sec",
		minutesUnit: "min",
		secondsUnit: "sec",
		load: "Gewicht",
		loadUnit: "Gewichtseenheid",
		timeCapped: "Tijdslimiet gehaald (niet afgemaakt)",
	},
	scoreErrors: {
		timeRequired: "Vul een tijd in voor deze WOD.",
		cappedRepsRequired: "Vul de herhalingen in als je de tijdslimiet haalde.",
		roundsOrRepsRequired: "Vul rondes of herhalingen in voor deze WOD.",
		repsOrRoundsRequired:
			"Vul de voltooide herhalingen of rondes in voor deze WOD.",
		loadRequired: "Vul een gewicht in voor deze WOD.",
		loadUnitRequired: "Kies een gewichtseenheid voor deze WOD.",
		timeOutOfRange: "De tijd valt buiten het bereik.",
		roundsOutOfRange: "Het aantal rondes valt buiten het bereik.",
		repsOutOfRange: "Het aantal herhalingen valt buiten het bereik.",
		loadOutOfRange: "Het gewicht valt buiten het bereik.",
	},
	logResult: {
		title: "Resultaat vastleggen",
		submit: "Resultaat vastleggen",
		notes: "Notities (optioneel)",
		failed: "Resultaat vastleggen is niet gelukt.",
	},
	page: {
		title: "WODs",
		mine: "Mijn WODs",
		benchmarks: "Benchmarks",
		noBenchmarks: "Nog geen benchmark-WODs.",
	},
	detail: {
		back: "WODs",
		loading: "Laden…",
		notFound: "WOD niet gevonden.",
		history: "Geschiedenis",
	},
	history: {
		empty: "Nog geen resultaten. Leg hierboven je eerste resultaat vast.",
		personalBest: "Persoonlijk record",
		pr: "PR",
		result: "Resultaat",
		improvement: {
			rounds: { one: "{count} ronde", other: "{count} rondes" },
			reps: { one: "{count} herh.", other: "{count} herh." },
		},
	},
	create: {
		title: "Nieuwe WOD",
		name: "Naam (bijv. Maandag-metcon)",
		repScheme: "Herhalingsschema (bijv. 21-15-9)",
		description: "Beschrijving of notities (optioneel)",
		movement: "Beweging",
		reps: "Herh.",
		weight: "kg",
		removeMovement: "Beweging verwijderen",
		addMovement: "Beweging toevoegen",
		submit: "WOD opslaan",
		failed: "WOD opslaan is mislukt",
		failedHint: "Je invoer is bewaard. Probeer het opnieuw.",
	},
};
