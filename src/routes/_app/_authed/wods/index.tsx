import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { CreateWodForm } from "#/components/wods/CreateWodForm";
import { WodCard } from "#/components/wods/WodCard";
import { useMessages } from "#/lib/i18n";

export const Route = createFileRoute("/_app/_authed/wods/")({
	component: WodsPage,
});

function WodsPage() {
	const wods = useQuery(api.wods.list) ?? [];
	const benchmarks = wods.filter((w) => w.isDefault);
	const mine = wods.filter((w) => !w.isDefault);
	const t = useMessages().wods.page;

	return (
		<div className="p-4 sm:p-6 max-w-4xl mx-auto">
			<h1 className="text-2xl font-bold text-text mb-6">{t.title}</h1>

			{mine.length > 0 && (
				<section className="mb-8">
					<h2 className="text-sm font-semibold text-text-muted uppercase tracking-wide mb-3">
						{t.mine}
					</h2>
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
						{mine.map((wod) => (
							<WodCard key={wod._id} wod={wod} />
						))}
					</div>
				</section>
			)}

			<section className="mb-8">
				<h2 className="text-sm font-semibold text-text-muted uppercase tracking-wide mb-3">
					{t.benchmarks}
				</h2>
				{benchmarks.length > 0 ? (
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
						{benchmarks.map((wod) => (
							<WodCard key={wod._id} wod={wod} />
						))}
					</div>
				) : (
					<p className="text-text-muted text-sm">{t.noBenchmarks}</p>
				)}
			</section>

			<CreateWodForm />
		</div>
	);
}
