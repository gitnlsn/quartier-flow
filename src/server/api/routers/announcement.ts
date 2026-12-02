import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
	announcementStatus,
	matchesAnnouncementUnit,
} from "~/lib/announcements";
import { assertCanViewCondominium, getAccess } from "~/server/access";
import {
	announcementAccess,
	assertCanManageAnnouncements,
	canViewAnnouncement,
	dispatchScheduledAnnouncements,
	targetResidentUserIds,
} from "~/server/announcements";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { audit } from "~/server/audit";
import { unitLabel } from "~/server/reservations";
import { attachments } from "~/server/storage";

/** Announcements board (docs/features/07). Create/edit with files use REST routes. */
export const announcementRouter = createTRPCRouter({
	// -------------------------------------------------------------------------
	// Management (administradora admins and síndicos)
	// -------------------------------------------------------------------------

	listForManagement: protectedProcedure
		.input(
			z.object({
				condominiumId: z.string(),
				filter: z
					.enum(["active", "scheduled", "expired", "all"])
					.default("active"),
			}),
		)
		.query(async ({ ctx, input }) => {
			const { canManage } = await announcementAccess(
				ctx.session.user.id,
				input.condominiumId,
			);
			const now = new Date();
			await dispatchScheduledAnnouncements(now, input.condominiumId).catch(
				() => {},
			);

			const [rows, units, residentMemberships] = await Promise.all([
				ctx.db.announcement.findMany({
					where: { condominiumId: input.condominiumId },
					orderBy: [
						{ pinned: "desc" },
						{ publishAt: "desc" },
						{ createdAt: "desc" },
					],
					include: {
						author: { select: { name: true, email: true } },
						reads: { select: { userId: true } },
					},
				}),
				ctx.db.unit.findMany({
					where: { condominiumId: input.condominiumId },
					orderBy: [{ block: "asc" }, { number: "asc" }],
					select: { id: true, block: true, number: true },
				}),
				ctx.db.membership.findMany({
					where: {
						condominiumId: input.condominiumId,
						role: "resident",
						endedAt: null,
						unitId: { not: null },
					},
					select: {
						userId: true,
						unit: { select: { id: true, block: true } },
					},
				}),
			]);

			const blocks = [
				...new Set(units.map((u) => u.block).filter(Boolean)),
			].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

			const allWithStatus = rows.map((a) => {
				const status = announcementStatus(a.publishAt, a.expiresAt, now);
				const targetResidents = new Set<string>();
				for (const m of residentMemberships) {
					if (m.unit && matchesAnnouncementUnit(a, m.unit)) {
						targetResidents.add(m.userId);
					}
				}
				let residentReadCount = 0;
				for (const r of a.reads) {
					if (targetResidents.has(r.userId)) residentReadCount += 1;
				}
				return {
					id: a.id,
					title: a.title,
					body: a.body,
					priority: a.priority,
					pinned: a.pinned,
					targetBlocks: a.targetBlocks,
					targetUnitIds: a.targetUnitIds,
					publishAt: a.publishAt,
					expiresAt: a.expiresAt,
					notifiedAt: a.notifiedAt,
					createdAt: a.createdAt,
					authorName: a.author?.name || a.author?.email || null,
					hasAttachment: Boolean(a.attachmentKey),
					attachmentName: a.attachmentName,
					attachmentType: a.attachmentType,
					attachmentSize: a.attachmentSize,
					status,
					residentReadCount,
					totalReadCount: a.reads.length,
					targetResidentCount: targetResidents.size,
				};
			});

			const counts = {
				active: allWithStatus.filter((a) => a.status === "published").length,
				scheduled: allWithStatus.filter((a) => a.status === "scheduled").length,
				expired: allWithStatus.filter((a) => a.status === "expired").length,
				all: allWithStatus.length,
			};

			const filtered =
				input.filter === "all"
					? allWithStatus
					: allWithStatus.filter((a) =>
							input.filter === "active"
								? a.status === "published"
								: a.status === input.filter,
						);

			return {
				canManage,
				blocks,
				units: units.map((u) => ({
					id: u.id,
					block: u.block,
					number: u.number,
					label: unitLabel(u),
				})),
				counts,
				announcements: filtered,
			};
		}),

	readers: protectedProcedure
		.input(z.object({ id: z.string() }))
		.query(async ({ ctx, input }) => {
			const announcement = await dbAnnouncementForManager(
				ctx.db,
				ctx.session.user.id,
				input.id,
			);
			const [reads, targetIds, memberships] = await Promise.all([
				ctx.db.announcementRead.findMany({
					where: { announcementId: announcement.id },
					orderBy: { readAt: "desc" },
					include: {
						user: { select: { id: true, name: true, email: true } },
					},
				}),
				targetResidentUserIds(
					announcement.condominiumId,
					announcement.targetBlocks,
					announcement.targetUnitIds,
				),
				ctx.db.membership.findMany({
					where: {
						condominiumId: announcement.condominiumId,
						endedAt: null,
					},
					select: {
						userId: true,
						role: true,
						unit: { select: { block: true, number: true } },
					},
				}),
			]);

			const labelsByUser = new Map<string, string[]>();
			for (const m of memberships) {
				const list = labelsByUser.get(m.userId) ?? [];
				if (m.role === "resident" && m.unit) {
					list.push(`Unidade ${unitLabel(m.unit)}`);
				} else if (m.role === "sindico") {
					list.push("Síndico");
				}
				labelsByUser.set(m.userId, list);
			}

			return {
				targetResidentCount: targetIds.size,
				residentReadCount: reads.filter((r) => targetIds.has(r.userId)).length,
				readers: reads.map((r) => ({
					userId: r.userId,
					name: r.user.name || r.user.email,
					email: r.user.email,
					context: [...new Set(labelsByUser.get(r.userId) ?? [])].join(" · "),
					readAt: r.readAt,
				})),
			};
		}),

	togglePin: protectedProcedure
		.input(z.object({ id: z.string(), pinned: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			const found = await ctx.db.announcement.findUnique({
				where: { id: input.id },
				select: { id: true, condominiumId: true, title: true },
			});
			if (!found) throw new TRPCError({ code: "NOT_FOUND" });
			const { administradoraId } = await assertCanManageAnnouncements(
				ctx.session.user.id,
				found.condominiumId,
			);
			await ctx.db.announcement.update({
				where: { id: found.id },
				data: { pinned: input.pinned },
			});
			await audit({
				administradoraId,
				actorUserId: ctx.session.user.id,
				action: input.pinned ? "announcement.pin" : "announcement.unpin",
				entity: "announcement",
				entityId: found.id,
				data: { title: found.title },
			});
			return { ok: true };
		}),

	delete: protectedProcedure
		.input(z.object({ id: z.string() }))
		.mutation(async ({ ctx, input }) => {
			const found = await ctx.db.announcement.findUnique({
				where: { id: input.id },
				select: {
					id: true,
					condominiumId: true,
					title: true,
					attachmentKey: true,
				},
			});
			if (!found) throw new TRPCError({ code: "NOT_FOUND" });
			const { administradoraId } = await assertCanManageAnnouncements(
				ctx.session.user.id,
				found.condominiumId,
			);
			await ctx.db.announcement.delete({ where: { id: found.id } });
			if (found.attachmentKey) {
				await attachments.delete(found.attachmentKey).catch(() => {});
			}
			await audit({
				administradoraId,
				actorUserId: ctx.session.user.id,
				action: "announcement.delete",
				entity: "announcement",
				entityId: found.id,
				data: {
					condominiumId: found.condominiumId,
					title: found.title,
					attachment: found.attachmentKey,
				},
			});
			return { ok: true };
		}),

	// -------------------------------------------------------------------------
	// Residents
	// -------------------------------------------------------------------------

	/** Active, non-expired announcements targeted to the selected unit. */
	listForResident: protectedProcedure
		.input(z.object({ unitId: z.string() }))
		.query(async ({ ctx, input }) => {
			const membership = await ctx.db.membership.findFirst({
				where: {
					userId: ctx.session.user.id,
					unitId: input.unitId,
					role: "resident",
					endedAt: null,
				},
				select: {
					condominiumId: true,
					unit: { select: { id: true, block: true, number: true } },
				},
			});
			if (!membership?.unit) throw new TRPCError({ code: "NOT_FOUND" });

			const now = new Date();
			await dispatchScheduledAnnouncements(now, membership.condominiumId).catch(
				() => {},
			);

			const rows = await ctx.db.announcement.findMany({
				where: {
					condominiumId: membership.condominiumId,
					publishAt: { lte: now },
					OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
				},
				orderBy: [
					{ pinned: "desc" },
					{ publishAt: "desc" },
					{ createdAt: "desc" },
				],
				include: {
					author: { select: { name: true } },
					reads: {
						where: { userId: ctx.session.user.id },
						select: { readAt: true },
					},
				},
			});

			const unit = membership.unit;
			return rows
				.filter((a) => matchesAnnouncementUnit(a, unit))
				.map((a) => ({
					id: a.id,
					title: a.title,
					body: a.body,
					priority: a.priority,
					pinned: a.pinned,
					targetBlocks: a.targetBlocks,
					targetUnitIds: a.targetUnitIds,
					publishAt: a.publishAt,
					expiresAt: a.expiresAt,
					authorName: a.author?.name ?? null,
					hasAttachment: Boolean(a.attachmentKey),
					attachmentName: a.attachmentName,
					attachmentType: a.attachmentType,
					attachmentSize: a.attachmentSize,
					readAt: a.reads[0]?.readAt ?? null,
				}));
		}),

	/** Opens one announcement (checks resident audience or manager access). */
	byId: protectedProcedure
		.input(z.object({ id: z.string() }))
		.query(async ({ ctx, input }) => {
			const { announcement } = await canViewAnnouncement(
				ctx.session.user.id,
				input.id,
			);
			const read = await ctx.db.announcementRead.findUnique({
				where: {
					announcementId_userId: {
						announcementId: announcement.id,
						userId: ctx.session.user.id,
					},
				},
				select: { readAt: true },
			});
			return {
				id: announcement.id,
				condominiumId: announcement.condominiumId,
				condominiumName: announcement.condominium.name,
				title: announcement.title,
				body: announcement.body,
				priority: announcement.priority,
				pinned: announcement.pinned,
				targetBlocks: announcement.targetBlocks,
				targetUnitIds: announcement.targetUnitIds,
				publishAt: announcement.publishAt,
				expiresAt: announcement.expiresAt,
				authorName: announcement.author?.name ?? null,
				hasAttachment: Boolean(announcement.attachmentKey),
				attachmentName: announcement.attachmentName,
				attachmentType: announcement.attachmentType,
				attachmentSize: announcement.attachmentSize,
				readAt: read?.readAt ?? null,
			};
		}),

	/** Records a read receipt for the current user (idempotent). */
	markRead: protectedProcedure
		.input(z.object({ id: z.string() }))
		.mutation(async ({ ctx, input }) => {
			await canViewAnnouncement(ctx.session.user.id, input.id);
			const now = new Date();
			const record = await ctx.db.announcementRead.upsert({
				where: {
					announcementId_userId: {
						announcementId: input.id,
						userId: ctx.session.user.id,
					},
				},
				create: {
					announcementId: input.id,
					userId: ctx.session.user.id,
					readAt: now,
				},
				update: {},
				select: { readAt: true },
			});
			return { readAt: record.readAt };
		}),
});

async function dbAnnouncementForManager(
	db: typeof import("~/server/db").db,
	userId: string,
	id: string,
) {
	const announcement = await db.announcement.findUnique({
		where: { id },
		select: {
			id: true,
			condominiumId: true,
			targetBlocks: true,
			targetUnitIds: true,
		},
	});
	if (!announcement) throw new TRPCError({ code: "NOT_FOUND" });
	const access = await getAccess(db, userId);
	await assertCanViewCondominium(db, access, announcement.condominiumId);
	return announcement;
}
