import type { routines as routinesEn } from "../en/routines";

export const routines: typeof routinesEn = {
	title: "Routines",
	empty: "Nog geen routines. Maak hieronder je eerste.",
	exerciseCount: { one: "{count} oefening", other: "{count} oefeningen" },
	more: "+{count} meer",
	edit: "Routine bewerken",
	delete: "Routine verwijderen",
	deleteFailed: "Routine verwijderen is mislukt",
	start: "Training starten",
	starting: "Starten…",
	startFailed: "Training starten is mislukt",
	tryAgain: "Probeer het opnieuw.",
	create: {
		title: "Nieuwe routine",
		submit: "Routine opslaan",
	},
	editTitle: "Routine bewerken",
	save: "Opslaan",
	cancel: "Annuleren",
	editor: {
		name: "Naam van de routine",
		namePlaceholder: "Naam (bijv. Push-dag A)",
		remove: "{name} verwijderen",
		sets: "Sets",
		reps: "Herh.",
		seconds: "Sec.",
		weight: "Gewicht",
		addExercise: "Oefening toevoegen",
		saveFailed: "Routine opslaan is mislukt.",
	},
};
