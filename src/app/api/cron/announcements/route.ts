import { dispatchScheduledAnnouncements } from "~/server/announcements";
import { cronAuthorized, cronToday } from "~/server/cron";

/**
 * Dispatches notifications for scheduled announcements whose `publishAt`
 * has passed (docs/features/07). Idempotent via `Announcement.notifiedAt`.
 */
export async function GET(request: Request) {
	if (!cronAuthorized(request)) {
		return new Response("Unauthorized", { status: 401 });
	}
	const now = cronToday(request);
	const result = await dispatchScheduledAnnouncements(now);
	return Response.json(result);
}
