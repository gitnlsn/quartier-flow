import { canViewAnnouncement } from "~/server/announcements";
import { getSession } from "~/server/auth";
import { SIGNED_URL_TTL_SECONDS, attachments } from "~/server/storage";

/**
 * Opens an announcement's image or PDF attachment (docs/features/07).
 * Checks manager or targeted-resident access on every request, then redirects
 * to a short-lived signed URL on Neon Object Storage.
 */
export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const session = await getSession();
	if (!session) return new Response("Faça login novamente.", { status: 401 });

	const { id } = await params;
	let announcement: Awaited<
		ReturnType<typeof canViewAnnouncement>
	>["announcement"];
	try {
		({ announcement } = await canViewAnnouncement(session.user.id, id));
	} catch {
		return new Response("Anexo não encontrado.", { status: 404 });
	}
	if (!announcement.attachmentKey) {
		return new Response("Anexo não encontrado.", { status: 404 });
	}

	const filename = (announcement.attachmentName ?? "anexo").replace(
		/["\\\r\n]/g,
		"",
	);
	const url = await attachments.url(announcement.attachmentKey, {
		expiresIn: SIGNED_URL_TTL_SECONDS,
		responseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
	});
	return new Response(null, {
		status: 302,
		headers: { Location: url, "Cache-Control": "private, no-store" },
	});
}
