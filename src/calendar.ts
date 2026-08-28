import { buildVCalendar, buildVEvents } from "@evnt/convert/icalendar";
import type { OpenEvnt } from "@evnt/types";

export interface CalendarOptions {
	language: string;
	uid: string;
	url: string;
}

/**
 * The share link belongs to this deployment rather than to the event, so it is
 * attached here; a URL the event carries in its own data takes precedence.
 */
export const renderCalendar = (data: OpenEvnt, { language, uid, url }: CalendarOptions): string => {
	const vevents = buildVEvents(data, { language, uid });

	for (const vevent of vevents) {
		if (!vevent.getFirstProperty("url")) vevent.addPropertyWithValue("url", url);
	}

	return buildVCalendar(vevents).toString();
};
