import ICAL from "ical.js";
import { buildVCalendar, buildVEvents } from "@evnt/convert/icalendar";
import type { OpenEvnt } from "@evnt/types";
import type { CalendarEntry } from "./lib/calendar-links.ts";
import { eventTitleLanguage } from "./meta.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FEED_TTL = "PT1H";

export interface CalendarSource {
	data: OpenEvnt;
	uid: string;
	url: string;
}

/**
 * The share link belongs to this deployment rather than to the event, so it is
 * attached here; a URL the event carries in its own data takes precedence.
 */
const calendarEvents = ({ data, uid, url }: CalendarSource, language: string): ICAL.Component[] => {
	const vevents = buildVEvents(data, { language: eventTitleLanguage(data, language), uid });

	for (const vevent of vevents) {
		if (!vevent.getFirstProperty("url")) vevent.addPropertyWithValue("url", url);
	}

	return vevents;
};

export const renderCalendar = (
	sources: CalendarSource[],
	{ name, language }: { name: string; language: string },
): string => {
	const vcalendar = buildVCalendar(sources.flatMap((source) => calendarEvents(source, language)));

	vcalendar.addPropertyWithValue("x-wr-calname", name);
	vcalendar.addPropertyWithValue("x-published-ttl", FEED_TTL);
	const refresh = new ICAL.Property("refresh-interval");
	refresh.setValue(ICAL.Duration.fromString(FEED_TTL));
	vcalendar.addProperty(refresh);

	return vcalendar.toString();
};

const instant = (time: ICAL.Time): number => time.toUnixTime() * 1000;

/**
 * Google and Outlook take one event per link, so an event listed as one
 * occurrence per day becomes a single entry from the first start to the last end.
 */
export const calendarEntry = (
	source: CalendarSource,
	language: string,
	timeZone: string,
): CalendarEntry | null => {
	const vevents = calendarEvents(source, language);
	const dated = vevents.flatMap((vevent) => {
		const start = vevent.getFirstPropertyValue("dtstart");
		if (!(start instanceof ICAL.Time)) return [];
		const end = vevent.getFirstPropertyValue("dtend");
		return [{ vevent, start, end: end instanceof ICAL.Time ? end : start }];
	});
	if (!dated.length) return null;
	const first = dated.reduce((a, b) => (instant(b.start) < instant(a.start) ? b : a));
	const last = dated.reduce((a, b) => (instant(b.end) > instant(a.end) ? b : a), first);

	const allDay = first.start.isDate;
	const start = instant(first.start);
	const lastEnd = instant(last.end);
	const end = allDay
		? Math.max(Math.ceil(lastEnd / DAY) * DAY, start + DAY)
		: lastEnd > start
			? lastEnd
			: start + HOUR;

	const { vevent } = first;
	return {
		title: vevent.getFirstPropertyValue("summary") as string,
		start,
		end,
		allDay,
		location: (vevent.getFirstPropertyValue("location") as string | null) ?? undefined,
		description: (vevent.getFirstPropertyValue("description") as string | null) ?? undefined,
		url: (vevent.getFirstPropertyValue("url") as string | null) ?? undefined,
		timeZone,
	};
};
