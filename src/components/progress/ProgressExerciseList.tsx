import { api } from "@convex/_generated/api";
import { fmt, toKg } from "@foundry/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "#/components/ui/empty-state";
import { useExercises } from "#/lib/exercises";
import { useI18n } from "#/lib/i18n";
import { formatShortDate } from "#/lib/i18n/format";

/**
 * The searchable exercise list that replaced the picker (APP-1222): without a
 * query the exercises with a current 1RM, newest first; with one, every match.
 * A row opens the exercise's progress charts, which lead back here with the
 * same search (APP-2050). The search is kept in the URL as it is typed,
 * replacing the entry, so the browser's Back restores it too (APP-2068).
 */
export function ProgressExerciseList({
	initialQuery = "",
}: {
	initialQuery?: string;
}) {
	const { locale, messages } = useI18n();
	const copy = messages.progress.exerciseList;
	const exercises = useExercises();
	const current = useQuery(api.oneRepMaxes.listCurrentForUser, {});
	const [search, setSearch] = useState(initialQuery);
	const navigate = useNavigate();
	const changeSearch = (value: string) => {
		setSearch(value);
		void navigate({
			to: "/progress",
			search: { view: "exercises", q: value.trim() || undefined },
			replace: true,
		});
	};
	const query = search.trim().toLocaleLowerCase(locale);

	const rows = useMemo(() => {
		const names = new Map(exercises.map((e) => [e._id as string, e.name]));
		if (query) {
			return exercises
				.filter((e) => e.name.toLocaleLowerCase(locale).includes(query))
				.map((e) => ({ id: e._id as string, name: e.name, detail: "" }));
		}
		return [...(current ?? [])]
			.sort((a, b) => b.date - a.date)
			.flatMap((orm) => {
				const name = names.get(orm.exerciseId);
				return name
					? [
							{
								id: orm.exerciseId as string,
								name,
								detail: fmt(copy.oneRepMax, {
									value: new Intl.NumberFormat(locale, {
										maximumFractionDigits: 1,
									}).format(toKg(orm.value, orm.unit)),
									date: formatShortDate(locale, orm.date),
								}),
							},
						]
					: [];
			});
	}, [exercises, current, query, locale, copy.oneRepMax]);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5">
				<Search
					size={14}
					aria-hidden="true"
					className="shrink-0 text-text-muted"
				/>
				<input
					type="search"
					placeholder={copy.search}
					aria-label={copy.search}
					value={search}
					onChange={(e) => changeSearch(e.target.value)}
					className="flex-1 bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
				/>
			</div>
			{rows.length === 0 ? (
				<EmptyState
					icon={Search}
					title={
						query
							? fmt(copy.noResults, { query: search.trim() })
							: copy.noTrained
					}
				/>
			) : (
				<section aria-label={query ? copy.results : copy.trained}>
					<p className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
						{query ? copy.results : copy.trained}
					</p>
					<ul className="divide-y divide-separator rounded-2xl border border-border bg-surface">
						{rows.map((row) => (
							<li key={row.id}>
								<Link
									to="/progress"
									search={{
										exercise: row.id,
										from: "exercises",
										q: search.trim() || undefined,
									}}
									className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-surface-2"
								>
									<span className="min-w-0 flex-1">
										<span className="block truncate text-text">{row.name}</span>
										{row.detail && (
											<span className="block text-xs text-text-muted">
												{row.detail}
											</span>
										)}
									</span>
									<ChevronRight
										size={16}
										aria-hidden="true"
										className="text-text-faint"
									/>
								</Link>
							</li>
						))}
					</ul>
				</section>
			)}
		</div>
	);
}
