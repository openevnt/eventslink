import { PartialDateUtil } from "@evnt/partial-date";
import { TranslationsUtil } from "@evnt/translations";
import type { OpenEvnt, PartialDate, Venue } from "@evnt/types";
import type {} from "temporal-polyfill-lite/types/global";
import { renderEventTitle } from "./meta.ts";

export interface CalendarOptions {
	language: string;
	uid: string;
	url: string;
	description: string;
}

const escapeText = (value: string): string =>
	value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

const encoder = new TextEncoder();

/** RFC 5545 caps a content line at 75 octets; continuations carry a leading space. */
const fold = (line: string): string => {
	if (encoder.encode(line).length <= 75) return line;

	const parts: string[] = [];
	let current = "";
	let octets = 0;
	for (const character of line) {
		const size = encoder.encode(character).length;
		if (octets + size > (parts.length ? 74 : 75)) {
			parts.push(current);
			current = "";
			octets = 0;
		}
		current += character;
		octets += size;
	}
	parts.push(current);

	return parts.join("\r\n ");
};

const utcStamp = (instant: Temporal.Instant): string =>
	instant.toString({ smallestUnit: "second" }).replace(/[-:]/g, "");

const dateStamp = (date: Temporal.PlainDate): string =>
	`${String(date.year).padStart(4, "0")}${String(date.month).padStart(2, "0")}${String(date.day).padStart(2, "0")}`;

/** Only the first venue survives, since a VEVENT carries a single LOCATION. */
const venueLocation = (venue: Venue, language: string): string => {
	const name = TranslationsUtil.translate(venue.name, [language]) ?? "";
	if (venue.$type === "directory.evnt.venue.physical")
		return [name, venue.address?.addr].filter(Boolean).join(", ");
	if (venue.$type === "directory.evnt.venue.online")
		return [name, venue.url].filter(Boolean).join(" ");
	return name;
};

/**
 * A PartialDate carries its own zone, so a wall time has to be resolved against
 * that zone rather than read as UTC. Dates without a time become all-day
 * entries, whose DTEND is exclusive and so lands on the day after the last.
 */
const boundaryLines = (start: PartialDate, end: PartialDate | undefined): string[] => {
	if (PartialDateUtil.getPrecision(start) === "time") {
		return [
			`DTSTART:${utcStamp(PartialDateUtil.toInstant(start, "low"))}`,
			...(end ? [`DTEND:${utcStamp(PartialDateUtil.toInstant(end, "high"))}`] : []),
		];
	}

	const first = PartialDateUtil.asPlainDate(PartialDateUtil.setPrecision(start, "day", "low"));
	const last = PartialDateUtil.asPlainDate(
		PartialDateUtil.setPrecision(end ?? start, "day", "high"),
	);

	return [
		`DTSTART;VALUE=DATE:${dateStamp(first)}`,
		`DTEND;VALUE=DATE:${dateStamp(last.add({ days: 1 }))}`,
	];
};

/**
 * `@evnt/convert`'s iCalendar writer emits a bare VEVENT with every time forced
 * to UTC, so the document is assembled here instead.
 */
export const renderCalendar = (
	data: OpenEvnt,
	{ language, uid, url, description }: CalendarOptions,
): string => {
	const stamp = utcStamp(Temporal.Now.instant());
	const summary = renderEventTitle(data, language);
	const venue = data.venues?.[0];

	const events = (data.instances ?? [])
		.filter((instance) => instance.start)
		.flatMap((instance, index) => [
			"BEGIN:VEVENT",
			`UID:${escapeText(uid)}${index ? `#${index}` : ""}`,
			`DTSTAMP:${stamp}`,
			`SUMMARY:${escapeText(summary)}`,
			...boundaryLines(instance.start!, instance.end),
			...(venue ? [`LOCATION:${escapeText(venueLocation(venue, language))}`] : []),
			...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
			`URL:${url}`,
			"END:VEVENT",
		]);

	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//eventsl.ink//Open Evnt//EN",
		"CALSCALE:GREGORIAN",
		...events,
		"END:VCALENDAR",
		"",
	]
		.map(fold)
		.join("\r\n");
};
