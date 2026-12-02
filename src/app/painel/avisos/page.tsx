import { AnnouncementsBoard } from "../_components/announcements-board";
import { HelpLink, PageTitle } from "../_components/ui";

export default async function AvisosPage({
	searchParams,
}: {
	searchParams: Promise<{ aviso?: string }>;
}) {
	const { aviso } = await searchParams;
	return (
		<div className="space-y-6">
			<PageTitle
				title="Mural de avisos"
				subtitle="Comunicados da administração e do síndico para o seu condomínio."
				actions={<HelpLink slug="mural-de-avisos" />}
			/>
			<AnnouncementsBoard initialId={aviso ?? null} />
		</div>
	);
}
