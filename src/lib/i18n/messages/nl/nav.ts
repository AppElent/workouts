import type { nav as enNav } from "../en/nav";

export const nav = {
	appName: "Foundry",
	home: { label: "Home", shortLabel: "Home" },
	train: { label: "Trainen", shortLabel: "Trainen" },
	log: { label: "Loggen", shortLabel: "Loggen" },
	exercises: { label: "Oefeningen", shortLabel: "Oefeningen" },
	routines: { label: "Routines", shortLabel: "Routines" },
	wods: { label: "WODs", shortLabel: "WODs" },
	hostedWorkouts: { label: "Training hosten", shortLabel: "Hosten" },
	progress: { label: "Voortgang", shortLabel: "Voortgang" },
	history: { label: "Geschiedenis", shortLabel: "Geschiedenis" },
	profile: { label: "Profiel", shortLabel: "Profiel" },
	main: "Hoofdnavigatie",
	expandSidebar: "Zijbalk uitklappen",
	collapseSidebar: "Zijbalk inklappen",
} satisfies typeof enNav;
