/**
 * Announcements board helpers shared by client and server (docs/features/07).
 *
 * Scheduled/expiry times are stored in UTC and edited/displayed in São Paulo
 * time (fixed UTC-3 since 2019, same convention as src/lib/reservations.ts).
 */

export const ANNOUNCEMENT_PRIORITIES = [
	"normal",
	"important",
	"urgent",
] as const;
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

export const PRIORITY_LABEL: Record<AnnouncementPriority, string> = {
	normal: "Normal",
	important: "Importante",
	urgent: "Urgente",
};

export const PRIORITY_TONE: Record<
	AnnouncementPriority,
	"neutral" | "warning" | "danger"
> = {
	normal: "neutral",
	important: "warning",
	urgent: "danger",
};

export const AUDIENCE_MODES = ["all", "blocks", "units"] as const;
export type AudienceMode = (typeof AUDIENCE_MODES)[number];

export type AnnouncementStatus = "published" | "scheduled" | "expired";

export const STATUS_LABEL: Record<AnnouncementStatus, string> = {
	published: "Publicado",
	scheduled: "Agendado",
	expired: "Expirado",
};

export const STATUS_TONE: Record<
	AnnouncementStatus,
	"success" | "info" | "neutral"
> = {
	published: "success",
	scheduled: "info",
	expired: "neutral",
};

export function announcementStatus(
	publishAt: Date | string,
	expiresAt: Date | string | null,
	now = new Date(),
): AnnouncementStatus {
	const publish = new Date(publishAt);
	if (publish > now) return "scheduled";
	if (expiresAt && new Date(expiresAt) <= now) return "expired";
	return "published";
}

const SP_OFFSET_MS = 3 * 3_600_000;
const TIME_ZONE = "America/Sao_Paulo";

/** Formats a UTC instant as "YYYY-MM-DDTHH:mm" in São Paulo time for datetime-local inputs. */
export function toSpDateTimeLocal(value: Date | string): string {
	const instant = new Date(value);
	return new Date(instant.getTime() - SP_OFFSET_MS).toISOString().slice(0, 16);
}

/** Parses a "YYYY-MM-DDTHH:mm" string in São Paulo time (UTC-3) into a UTC Date. */
export function fromSpDateTimeLocal(value: string): Date | null {
	const trimmed = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return null;
	const parsed = new Date(`${trimmed}:00-03:00`);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", {
	timeZone: TIME_ZONE,
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	hour: "2-digit",
	minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
	timeZone: TIME_ZONE,
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
});

export const formatAnnouncementDateTime = (date: Date | string) =>
	dateTimeFormat.format(new Date(date));

export const formatAnnouncementDate = (date: Date | string) =>
	dateFormat.format(new Date(date));

export function matchesAnnouncementUnit(
	announcement: { targetBlocks: string[]; targetUnitIds: string[] },
	unit: { id: string; block: string },
): boolean {
	if (
		announcement.targetBlocks.length === 0 &&
		announcement.targetUnitIds.length === 0
	) {
		return true;
	}
	if (
		announcement.targetBlocks.length > 0 &&
		unit.block !== "" &&
		announcement.targetBlocks.includes(unit.block)
	) {
		return true;
	}
	if (
		announcement.targetUnitIds.length > 0 &&
		announcement.targetUnitIds.includes(unit.id)
	) {
		return true;
	}
	return false;
}

export function audienceModeOf(announcement: {
	targetBlocks: string[];
	targetUnitIds: string[];
}): AudienceMode {
	if (announcement.targetBlocks.length > 0) return "blocks";
	if (announcement.targetUnitIds.length > 0) return "units";
	return "all";
}

export function audienceSummary(
	targetBlocks: string[],
	targetUnitIds: string[],
	unitLabels?: Map<string, string>,
): string {
	if (targetBlocks.length > 0) {
		return targetBlocks.length === 1
			? `Bloco ${targetBlocks[0]}`
			: `Blocos ${targetBlocks.join(", ")}`;
	}
	if (targetUnitIds.length > 0) {
		if (unitLabels && targetUnitIds.length <= 3) {
			const names = targetUnitIds
				.map((id) => unitLabels.get(id))
				.filter(Boolean);
			if (names.length > 0) {
				return names.length === 1
					? `Unidade ${names[0]}`
					: `Unidades ${names.join(", ")}`;
			}
		}
		return targetUnitIds.length === 1
			? "1 unidade específica"
			: `${targetUnitIds.length} unidades específicas`;
	}
	return "Todo o condomínio";
}

/** Strips lightweight markdown markers so email/inbox previews read cleanly. */
export function stripRichText(body: string): string {
	return body
		.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
		.replace(/^#{1,3}\s+/gm, "")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/^[-*]\s+/gm, "• ")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
