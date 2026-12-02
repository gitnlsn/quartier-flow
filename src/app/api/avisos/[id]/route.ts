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
 * Updates an announcement (text, priority, pin, audience, dates, attachment).
 * If a scheduled notice becomes active and hasn't notified yet, dispatches now.
 */
export async function PATCH(
	request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const session = await getSession();
	if (!session) return json({ error: "Faça login novamente." }, 401);

	const { id } = await params;
	const existing = await db.announcement.findUnique({
		where: { id },
		select: {
			id: true,
			condominiumId: true,
			attachmentKey: true,
			notifiedAt: true,
		},
	});
	if (!existing) return json({ error: "Aviso não encontrado." }, 404);

	let administradoraId: string;
	try {
		({ administradoraId } = await assertCanManageAnnouncements(
			session.user.id,
			existing.condominiumId,
		));
	} catch (error) {
		const code = (error as { code?: string })?.code;
		if (code === "NOT_FOUND") {
			return json({ error: "Aviso não encontrado." }, 404);
		}
		if (code === "FORBIDDEN") {
			const message =
				error instanceof Error && error.message !== "FORBIDDEN"
					? error.message
					: "Somente a administradora ou o síndico podem editar avisos.";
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

	const parsed = await parseAnnouncementForm(form, existing.condominiumId);
	if (!parsed.ok) {
		return json({ fieldErrors: parsed.fieldErrors }, 422);
	}

	const removeAttachment = form.get("removeAttachment") === "true";
	const upload = await uploadAnnouncementAttachment(
		existing.condominiumId,
		form.get("file"),
	);
	if (!upload.ok) {
		return json({ fieldErrors: { file: [upload.error] } }, 422);
	}
	const newAttachment = upload.attachment;

	const attachmentUpdate = newAttachment
		? {
				attachmentKey: newAttachment.key,
				attachmentName: newAttachment.name,
				attachmentType: newAttachment.type,
				attachmentSize: newAttachment.size,
			}
		: removeAttachment
			? {
					attachmentKey: null,
					attachmentName: null,
					attachmentType: null,
					attachmentSize: null,
				}
			: {};

	try {
		const updated = await db.announcement.update({
			where: { id: existing.id },
			data: {
				...parsed.data,
				...attachmentUpdate,
			},
			select: { id: true, publishAt: true, expiresAt: true, notifiedAt: true },
		});

		const shouldDeleteOld =
			existing.attachmentKey && (Boolean(newAttachment) || removeAttachment);
		if (shouldDeleteOld && existing.attachmentKey) {
			await attachments.delete(existing.attachmentKey).catch(() => {});
		}

		await audit({
			administradoraId,
			actorUserId: session.user.id,
			action: "announcement.update",
			entity: "announcement",
			entityId: updated.id,
			data: {
				condominiumId: existing.condominiumId,
				priority: parsed.data.priority,
				pinned: parsed.data.pinned,
				publishAt: updated.publishAt.toISOString(),
				expiresAt: updated.expiresAt?.toISOString() ?? null,
			},
		});

		if (
			!updated.notifiedAt &&
			announcementStatus(updated.publishAt, updated.expiresAt) === "published"
		) {
			await notifyAnnouncement(updated.id, session.user.id);
		}

		return json({ id: updated.id }, 200);
	} catch (error) {
		if (newAttachment) {
			await attachments.delete(newAttachment.key).catch(() => {});
		}
		throw error;
	}
}
