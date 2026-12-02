import "server-only";

import { randomUUID } from "node:crypto";

import { TRPCError } from "@trpc/server";
import { z } from "zod";

import "~/lib/zod-pt";

import {
	ANNOUNCEMENT_PRIORITIES,
	AUDIENCE_MODES,
	announcementStatus,
	fromSpDateTimeLocal,
	matchesAnnouncementUnit,
	stripRichText,
} from "~/lib/announcements";
import {
	ATTACHMENT_EXTENSION,
	MAX_ATTACHMENT_BYTES,
	sniffAttachmentType,
} from "~/lib/expenses";
import {
	assertActivePlan,
	assertCanViewCondominium,
	getAccess,
} from "~/server/access";
import { db } from "~/server/db";
import { notify } from "~/server/notifications";
import { attachments } from "~/server/storage";

/**
 * Announcements board (docs/features/07): access rules, audience resolution,
 * form parsing, and notification dispatching.
 */

export async function announcementAccess(
	userId: string,
	condominiumId: string,
) {
	const access = await getAccess(db, userId);
	const { canManage: isAdmin } = await assertCanViewCondominium(
		db,
		access,
		condominiumId,
	);
	const condo = await db.condominium.findUniqueOrThrow({
		where: { id: condominiumId },
		select: {
			id: true,
			name: true,
			administradoraId: true,
			administradora: { select: { closedAt: true } },
		},
	});
	// Like reservations (06), both the administradora and active síndicos manage notices.
	const canManage =
		!condo.administradora.closedAt &&
		(isAdmin || access.sindicoCondominiumIds.includes(condominiumId));
	return {
		canManage,
		administradoraId: condo.administradoraId,
		condominiumName: condo.name,
	};
}

export async function assertCanManageAnnouncements(
	userId: string,
	condominiumId: string,
) {
	const result = await announcementAccess(userId, condominiumId);
	if (!result.canManage) throw new TRPCError({ code: "FORBIDDEN" });
	await assertActivePlan(db, result.administradoraId);
	return result;
}

/**
 * Resolves whether `userId` can view an announcement:
 * - Managers (admin / síndico) and closed-archive admins see all statuses.
 * - Residents see published, non-expired notices matching any of their active units.
 */
export async function canViewAnnouncement(
	userId: string,
	announcementId: string,
) {
	const announcement = await db.announcement.findUnique({
		where: { id: announcementId },
		include: {
			condominium: { select: { id: true, name: true, administradoraId: true } },
			author: { select: { id: true, name: true } },
		},
	});
	if (!announcement) throw new TRPCError({ code: "NOT_FOUND" });

	const access = await getAccess(db, userId);
	let canViewAsBoard = false;
	let canManage = false;
	try {
		const view = await assertCanViewCondominium(
			db,
			access,
			announcement.condominiumId,
		);
		canViewAsBoard = true;
		const condo = await db.condominium.findUnique({
			where: { id: announcement.condominiumId },
			select: { administradora: { select: { closedAt: true } } },
		});
		canManage =
			!condo?.administradora.closedAt &&
			(view.canManage ||
				access.sindicoCondominiumIds.includes(announcement.condominiumId));
	} catch {
		// Not an admin or síndico of this condominium: check resident membership below.
	}

	if (canViewAsBoard) {
		return { announcement, canManage };
	}

	if (
		announcementStatus(announcement.publishAt, announcement.expiresAt) !==
		"published"
	) {
		throw new TRPCError({ code: "NOT_FOUND" });
	}

	const memberships = await db.membership.findMany({
		where: {
			userId,
			condominiumId: announcement.condominiumId,
			role: "resident",
			endedAt: null,
			unitId: { not: null },
		},
		select: { unit: { select: { id: true, block: true } } },
	});
	const matches = memberships.some(
		(m) => m.unit && matchesAnnouncementUnit(announcement, m.unit),
	);
	if (!matches) throw new TRPCError({ code: "NOT_FOUND" });

	return { announcement, canManage: false };
}

/** Distinct user IDs of active residents matching the announcement audience. */
export async function targetResidentUserIds(
	condominiumId: string,
	targetBlocks: string[],
	targetUnitIds: string[],
): Promise<Set<string>> {
	const memberships = await db.membership.findMany({
		where: {
			condominiumId,
			role: "resident",
			endedAt: null,
			unitId: { not: null },
		},
		select: {
			userId: true,
			unit: { select: { id: true, block: true } },
		},
	});
	const ids = new Set<string>();
	for (const m of memberships) {
		if (!m.unit) continue;
		if (matchesAnnouncementUnit({ targetBlocks, targetUnitIds }, m.unit)) {
			ids.add(m.userId);
		}
	}
	return ids;
}

/** Recipients notified when an announcement goes live (residents + síndicos on condo-wide). */
async function targetRecipientUserIds(
	condominiumId: string,
	targetBlocks: string[],
	targetUnitIds: string[],
): Promise<string[]> {
	const residents = await targetResidentUserIds(
		condominiumId,
		targetBlocks,
		targetUnitIds,
	);
	const isWholeCondo = targetBlocks.length === 0 && targetUnitIds.length === 0;
	if (!isWholeCondo) return [...residents];

	const sindicos = await db.membership.findMany({
		where: { condominiumId, role: "sindico", endedAt: null },
		select: { userId: true },
	});
	return [...residents, ...sindicos.map((s) => s.userId)];
}

/**
 * Claims and sends notifications for an active, un-notified announcement.
 * Atomic `updateMany` guarantees scheduled announcements are never notified twice.
 */
export async function notifyAnnouncement(
	announcementId: string,
	actorUserId?: string | null,
): Promise<boolean> {
	const now = new Date();
	const { count } = await db.announcement.updateMany({
		where: {
			id: announcementId,
			notifiedAt: null,
			publishAt: { lte: now },
			OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
		},
		data: { notifiedAt: now },
	});
	if (count !== 1) return false;

	const announcement = await db.announcement.findUnique({
		where: { id: announcementId },
		include: { condominium: { select: { name: true } } },
	});
	if (!announcement) return false;

	const userIds = await targetRecipientUserIds(
		announcement.condominiumId,
		announcement.targetBlocks,
		announcement.targetUnitIds,
	);
	if (userIds.length === 0) return true;

	const prefix =
		announcement.priority === "urgent"
			? "Aviso urgente"
			: announcement.priority === "important"
				? "Aviso importante"
				: "Aviso";
	const plain = stripRichText(announcement.body);
	const snippet = plain.length > 500 ? `${plain.slice(0, 497)}...` : plain;
	const attachmentNote = announcement.attachmentName
		? `\n\nAnexo: ${announcement.attachmentName}`
		: "";

	await notify({
		userIds,
		type:
			announcement.priority === "urgent"
				? "announcement.urgent"
				: "announcement.published",
		title: `${prefix}: ${announcement.title}`,
		body: `${announcement.condominium.name}\n\n${snippet}${attachmentNote}`,
		url: `/painel/avisos?aviso=${announcement.id}`,
		condominiumId: announcement.condominiumId,
		data: {
			announcementId: announcement.id,
			priority: announcement.priority,
		},
		excludeUserId: actorUserId ?? announcement.authorId,
	});
	return true;
}

/** Dispatches notifications for any scheduled announcements whose `publishAt` has arrived. */
export async function dispatchScheduledAnnouncements(
	now = new Date(),
	condominiumId?: string,
) {
	const due = await db.announcement.findMany({
		where: {
			...(condominiumId && { condominiumId }),
			notifiedAt: null,
			publishAt: { lte: now },
			OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
		},
		select: { id: true, authorId: true },
		take: 100,
	});
	let dispatched = 0;
	for (const a of due) {
		if (await notifyAnnouncement(a.id, a.authorId)) dispatched += 1;
	}
	return { checked: due.length, dispatched };
}

const formSchema = z.object({
	title: z
		.string()
		.trim()
		.min(2, "Informe o título do aviso")
		.max(160, "Use no máximo 160 caracteres"),
	body: z
		.string()
		.trim()
		.min(1, "Escreva a mensagem do aviso")
		.max(8000, "Use no máximo 8.000 caracteres"),
	priority: z.enum(ANNOUNCEMENT_PRIORITIES),
	pinned: z.boolean(),
	audienceMode: z.enum(AUDIENCE_MODES),
});

function parseStringArray(form: FormData, key: string): string[] {
	const raw = form.get(key);
	if (typeof raw !== "string" || !raw.trim()) return [];
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		return [
			...new Set(
				parsed
					.filter((v): v is string => typeof v === "string")
					.map((v) => v.trim())
					.filter(Boolean),
			),
		];
	} catch {
		return [];
	}
}

function parseDateTimeField(
	raw: FormDataEntryValue | null,
): Date | null | "invalid" {
	if (typeof raw !== "string" || !raw.trim()) return null;
	const value = raw.trim();
	// Accepts "YYYY-MM-DDTHH:mm" (São Paulo time) or full ISO timestamp.
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
		return fromSpDateTimeLocal(value) ?? "invalid";
	}
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? "invalid" : parsed;
}

export async function parseAnnouncementForm(
	form: FormData,
	condominiumId: string,
) {
	const parsed = formSchema.safeParse({
		title: form.get("title"),
		body: form.get("body"),
		priority: form.get("priority") || "normal",
		pinned: form.get("pinned") === "true",
		audienceMode: form.get("audienceMode") || "all",
	});
	if (!parsed.success) {
		return {
			ok: false as const,
			fieldErrors: parsed.error.flatten().fieldErrors,
		};
	}

	const fieldErrors: Record<string, string[]> = {};
	const publishAtParsed = parseDateTimeField(form.get("publishAt"));
	if (publishAtParsed === "invalid") {
		fieldErrors.publishAt = ["Data de publicação inválida."];
	}
	const expiresAtParsed = parseDateTimeField(form.get("expiresAt"));
	if (expiresAtParsed === "invalid") {
		fieldErrors.expiresAt = ["Data de validade inválida."];
	}

	const publishAt =
		publishAtParsed && publishAtParsed !== "invalid"
			? publishAtParsed
			: new Date();
	const expiresAt =
		expiresAtParsed && expiresAtParsed !== "invalid" ? expiresAtParsed : null;

	if (expiresAt && expiresAt <= publishAt) {
		fieldErrors.expiresAt = [
			"A data de validade deve ser depois da publicação.",
		];
	}

	let targetBlocks: string[] = [];
	let targetUnitIds: string[] = [];

	if (parsed.data.audienceMode === "blocks") {
		const requested = parseStringArray(form, "targetBlocks");
		if (requested.length === 0) {
			fieldErrors.audience = ["Escolha pelo menos um bloco."];
		} else {
			const existing = await db.unit.findMany({
				where: { condominiumId, block: { in: requested } },
				select: { block: true },
				distinct: ["block"],
			});
			const validBlocks = new Set(existing.map((u) => u.block).filter(Boolean));
			targetBlocks = requested.filter((b) => validBlocks.has(b));
			if (targetBlocks.length === 0) {
				fieldErrors.audience = ["Nenhum bloco válido selecionado."];
			}
		}
	} else if (parsed.data.audienceMode === "units") {
		const requested = parseStringArray(form, "targetUnitIds");
		if (requested.length === 0) {
			fieldErrors.audience = ["Escolha pelo menos uma unidade."];
		} else {
			const existing = await db.unit.findMany({
				where: { condominiumId, id: { in: requested } },
				select: { id: true },
			});
			targetUnitIds = existing.map((u) => u.id);
			if (targetUnitIds.length === 0) {
				fieldErrors.audience = ["Nenhuma unidade válida selecionada."];
			}
		}
	}

	if (Object.keys(fieldErrors).length > 0) {
		return { ok: false as const, fieldErrors };
	}

	return {
		ok: true as const,
		data: {
			title: parsed.data.title,
			body: parsed.data.body,
			priority: parsed.data.priority,
			pinned: parsed.data.pinned,
			targetBlocks,
			targetUnitIds,
			publishAt,
			expiresAt,
		},
	};
}

export type UploadedAttachment = {
	key: string;
	name: string;
	type: string;
	size: number;
};

export async function uploadAnnouncementAttachment(
	condominiumId: string,
	file: FormDataEntryValue | null,
): Promise<
	| { ok: true; attachment: UploadedAttachment | null }
	| { ok: false; error: string }
> {
	if (!(file instanceof File) || file.size === 0) {
		return { ok: true, attachment: null };
	}
	if (file.size > MAX_ATTACHMENT_BYTES) {
		return { ok: false, error: "Arquivo maior que 4 MB." };
	}
	const bytes = new Uint8Array(await file.arrayBuffer());
	const type = sniffAttachmentType(bytes);
	if (!type) {
		return {
			ok: false,
			error: "Envie uma foto (JPG, PNG, WebP) ou um PDF.",
		};
	}
	const key = `announcements/${condominiumId}/${randomUUID()}.${ATTACHMENT_EXTENSION[type]}`;
	await attachments.upload(key, bytes, { contentType: type });
	return {
		ok: true,
		attachment: {
			key,
			name: file.name.slice(0, 200) || `anexo.${ATTACHMENT_EXTENSION[type]}`,
			type,
			size: bytes.byteLength,
		},
	};
}
