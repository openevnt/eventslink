export interface CalendarEntry {
	title: string;
	/** Epoch milliseconds. For an all-day entry, UTC midnight of its first day. */
	start: number;
	/** Epoch milliseconds. For an all-day entry, UTC midnight of the day after its last day. */
	end: number;
	allDay: boolean;
	location?: string;
	description?: string;
	url?: string;
	/** IANA zone the entry is shown in. */
	timeZone?: string;
}

export interface CalendarLink {
	label: string;
	url: string;
	/** Leaves the site for a web page, as opposed to handing off to the system. */
	external: boolean;
}

const query = (params: Record<string, string | undefined>): string =>
	Object.entries(params)
		.filter((entry): entry is [string, string] => !!entry[1])
		.map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
		.join("&");

const text = (entry: CalendarEntry): string =>
	[entry.description, entry.url].filter(Boolean).join("\n\n");

const isoDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const isoTime = (ms: number): string => new Date(ms).toISOString().slice(0, 19) + "Z";

const compact = (iso: string): string => iso.replace(/[-:]/g, "");

const escapeHtml = (value: string): string =>
	value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const googleAdd = (entry: CalendarEntry): string => {
	const dates = entry.allDay
		? `${compact(isoDate(entry.start))}/${compact(isoDate(entry.end))}`
		: `${compact(isoTime(entry.start))}/${compact(isoTime(entry.end))}`;
	return `https://calendar.google.com/calendar/render?${query({
		action: "TEMPLATE",
		text: entry.title,
		dates,
		details: text(entry),
		location: entry.location,
		ctz: entry.allDay ? undefined : entry.timeZone,
	})}`;
};

// Outlook.com and Microsoft 365 take the same parameters on different hosts.
const outlookAdd = (host: string, entry: CalendarEntry): string =>
	`https://${host}/calendar/0/deeplink/compose?${query({
		path: "/calendar/action/compose",
		rru: "addevent",
		subject: entry.title,
		startdt: entry.allDay ? isoDate(entry.start) : isoTime(entry.start),
		enddt: entry.allDay ? isoDate(entry.end) : isoTime(entry.end),
		allday: String(entry.allDay),
		body: escapeHtml(text(entry)).replace(/\n/g, "<br>"),
		location: entry.location,
	})}`;

/** One copy of the entry per service. Nothing here follows later changes to the event. */
export const snapshotLinks = (entry: CalendarEntry, icsUrl: string): CalendarLink[] => [
	{ label: "Google Calendar", url: googleAdd(entry), external: true },
	{ label: "Apple Calendar", url: icsUrl, external: false },
	{ label: "Outlook", url: outlookAdd("outlook.live.com", entry), external: true },
	{
		label: "Outlook (work or school)",
		url: outlookAdd("outlook.office.com", entry),
		external: true,
	},
	{ label: ".ics file", url: icsUrl, external: false },
];

/** The calendar app fetches the feed again on its own schedule. */
export const subscribeLinks = (feedUrl: string, name: string): CalendarLink[] => {
	const webcal = feedUrl.replace(/^https?:/, "webcal:");
	return [
		{
			label: "Google Calendar",
			url: `https://calendar.google.com/calendar/r?${query({ cid: webcal })}`,
			external: true,
		},
		{ label: "Apple Calendar", url: webcal, external: false },
		{
			label: "Outlook",
			url: `https://outlook.live.com/calendar/0/addfromweb?${query({ url: feedUrl, name })}`,
			external: true,
		},
	];
};
