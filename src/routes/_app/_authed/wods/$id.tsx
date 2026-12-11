import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { formatMovement } from "@foundry/core";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import { movementKey } from "#/components/hosted/wodBlock";
import { LogWodResultForm } from "#/components/wods/LogWodResultForm";
import { WodResultHistory } from "#/components/wods/WodResultHistory";
import { useMessages } from "#/lib/i18n";

export const Route = createFileRoute("/_app/_authed/wods/$id")({
	component: WodDetailPage,
});

function WodDetailPage() {
	const { id } = Route.useParams();
	const wodId = id as Id<"wods">;
	const wod = useQuery(api.wods.getById, { id: wodId });
	const results = useQuery(api.wodResults.listForWod, { wodId }) ?? [];
	const t = useMessages().wods.detail;

	if (wod === undefined) {
		return <div className="p-6 text-text-muted text-sm">{t.loading}</div>;
	}
	if (wod === null) {
		return <div className="p-6 text-danger text-sm">{t.notFound}</div>;
	}

	return (
		<div className="p-4 md:p-6 max-w-3xl mx-auto flex flex-col gap-6">
			<div>
				<Link
					to="/wods"
					className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text transition-colors mb-3"
				>
					<ArrowLeft size={13} />
					{t.back}
				</Link>
				<h1 className="text-2xl font-bold text-text">{wod.name}</h1>
				{wod.repScheme && (
					<p className="text-sm text-text-muted mt-1">{wod.repScheme}</p>
				)}
				{wod.description && (
					<p className="text-sm text-text-muted mt-2">{wod.description}</p>
				)}
				<ul className="mt-3 flex flex-col gap-1">
					{wod.movements.map((m) => (
						<li key={movementKey("wod", m)} className="text-sm text-text">
							{formatMovement(m)}
						</li>
					))}
				</ul>
			</div>

			<LogWodResultForm wodId={wodId} type={wod.type} />

			<div>
				<h2 className="text-sm font-semibold text-text mb-3">{t.history}</h2>
				<WodResultHistory
					type={wod.type}
					results={results}
					timeCapSeconds={wod.timeCapSeconds}
				/>
			</div>
		</div>
	);
}
