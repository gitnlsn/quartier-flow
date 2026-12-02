import { announcementStatus } from "~/lib/announcements";
import {
	assertCanManageAnnouncements,
	notifyAnnouncement,
	parseAnnouncementForm,
	uploadAnnouncementAttachment,
} from "~/server/announcements";
import { audit } from "~/server/audit";
import { getSession } from "~/server/auth";
import { db } from "~/server/db";
import { attachments } from "~/server/storage";

const json = (body: unknown, status: number) => Response.json(body, { status });

/**
 * Publishes or schedules an announcement, with an optional image/PDF attachment
 * (docs/features/07). Multipart form validated by `parseAnnouncementForm`.
 */
export async function POST(
	request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const session = await getSession();
	if (!session) return json({ error: "Faça login novamente." }, 401);

	const { id: condominiumId } = await params;
	let administradoraId: string;
	try {
		({ administradoraId } = await assertCanManageAnnouncements(
			session.user.id,
			condominiumId,
		));
	} catch (error) {
		const code = (error as { code?: string })?.code;
		if (code === "NOT_FOUND") {
			return json({ error: "Condomínio não encontrado." }, 404);
		}
		if (code === "FORBIDDEN") {
			const message =
				error instanceof Error && error.message !== "FORBIDDEN"
					? error.message
					: "Somente a administradora ou o síndico podem publicar avisos.";
			return json({ error: message }, 403);
		}
		throw error;
	}

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ error: "Envio inválido. Tente novamente." }, 400);
	}

	const parsed = await parseAnnouncementForm(form, condominiumId);
	if (!parsed.ok) {
		return json({ fieldErrors: parsed.fieldErrors }, 422);
	}

	const upload = await uploadAnnouncementAttachment(
		condominiumId,
		form.get("file"),
	);
	if (!upload.ok) {
		return json({ fieldErrors: { file: [upload.error] } }, 422);
	}
	const attachment = upload.attachment;

	try {
		const created = await db.announcement.create({
			data: {
				condominiumId,
				authorId: session.user.id,
				...parsed.data,
				attachmentKey: attachment?.key,
				attachmentName: attachment?.name,
				attachmentType: attachment?.type,
				attachmentSize: attachment?.size,
			},
			select: { id: true, publishAt: true, expiresAt: true },
		});

		await audit({
			administradoraId,
			actorUserId: session.user.id,
			action: "announcement.create",
			entity: "announcement",
			entityId: created.id,
			data: {
				condominiumId,
				priority: parsed.data.priority,
				pinned: parsed.data.pinned,
				targetBlocks: parsed.data.targetBlocks,
				targetUnitCount: parsed.data.targetUnitIds.length,
				publishAt: created.publishAt.toISOString(),
				expiresAt: created.expiresAt?.toISOString() ?? null,
				attachment: attachment?.key ?? null,
			},
		});

		if (
			announcementStatus(created.publishAt, created.expiresAt) === "published"
		) {
			await notifyAnnouncement(created.id, session.user.id);
		}

		return json({ id: created.id }, 201);
	} catch (error) {
		if (attachment) await attachments.delete(attachment.key).catch(() => {});
		throw error;
	}
}
