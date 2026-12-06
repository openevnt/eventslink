import "temporal-polyfill-lite/global";
import type { OpenEvnt } from "@evnt/types";
import { OpenEvntValidator } from "@evnt/schema";
import {
	parseCalendarIntent,
	parseEditIntent,
	parseIndexCalendarIntent,
	parseIndexIntent,
	parseIntent,
	type EditIntent,
	type EventIntent,
	type IndexIntent,
} from "./lib/intent.ts";
import { snapshotLinks, subscribeLinks } from "./lib/calendar-links.ts";
import { fetchEventData, fetchIndexEventCount, fetchIndexHrefs } from "./lib/resolve-data.ts";
import { getRedirectablesForIntent } from "./utils/instance-list.ts";
import { inferShareLink } from "./utils/inferShareLink.ts";
import { calendarEntry, renderCalendar, type CalendarSource } from "./calendar.ts";
import type { CalendarLinks } from "./render/calendar.ts";
import { renderDocument } from "./render/document.ts";
import { renderEditPicker } from "./render/edit.ts";
import { renderHome } from "./render/home.ts";
import { renderPicker } from "./render/picker.ts";
import { escapeHtml, escapeScriptText } from "./render/escape.ts";
import {
	eventSplash,
	eventSummary,
	majorityTimezone,
	renderEventMeta,
	renderEventTitle,
	renderSourceLinks,
} from "./meta.ts";

interface Env {
	ASSETS: Fetcher;
}

const PREFERENCE_KEY = "event-redirector:instance-url";

const requestLanguage = (request: Request, url: URL): string =>
	url.searchParams.get("language") ??
	url.searchParams.get("lang") ??
	request.headers.get("Accept-Language")?.split(",")[0]?.split(";")[0]?.trim() ??
	"en";

const html = (body: string): Response =>
	new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });

/**
 * The preference lives in localStorage, which the server cannot read, so the
 * redirect has to happen in the document. Blocking in <head> means it runs
 * before the picker paints.
 */
const redirectScript = (intent: EventIntent): string => {
	const query = new URLSearchParams(intent as Record<string, string>).toString();
	return `\t\t<script>try{var u=localStorage.getItem(${escapeScriptText(JSON.stringify(PREFERENCE_KEY))});if(u)location.replace(u+"?"+${escapeScriptText(JSON.stringify(query))})}catch(e){}</script>\n`;
};

const sourceParams = (intent: EventIntent): URLSearchParams => {
	const params = new URLSearchParams();
	if (intent.at) params.set("at", intent.at);
	if (intent.url) params.set("url", intent.url);
	return params;
};

const sourceQuery = (intent: EventIntent): string => {
	const query = sourceParams(intent).toString();
	return query ? `?${query}` : "";
};

/** `/event` and the legacy `?action=view-event` render the same page as `/e`. */
const canonicalUrl = (origin: string, intent: EventIntent): string =>
	`${origin}/e${sourceQuery(intent)}`;

const calendarPath = (intent: EventIntent, language: string): string => {
	const params = sourceParams(intent);
	params.set("language", language);
	return `/e.ics?${params}`;
};

const indexCalendarPath = (indexUrl: string, language: string): string =>
	`/index.ics?${new URLSearchParams({ url: indexUrl, language })}`;

const indexName = (indexUrl: string): string =>
	`Events from ${URL.canParse(indexUrl) ? new URL(indexUrl).host : indexUrl}`;

const MAX_FEED_EVENTS = 200;
const FEED_FETCH_BATCH = 10;

const filenameHeader = (name: string): string => {
	const slug =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 60) || "event";
	return `inline; filename="${slug}.ics"; filename*=UTF-8''${encodeURIComponent(name)}.ics`;
};

// Safari on iPhone and iPad offers to add the event to Calendar when the file is inline, and saves it to Files when it is an attachment.
const calendarResponse = (body: string, name: string): Response =>
	new Response(body, {
		headers: {
			"Content-Type": "text/calendar; charset=utf-8",
			"Content-Disposition": filenameHeader(name),
			"Cache-Control": "public, max-age=300",
		},
	});

const handleCalendar = async (
	request: Request,
	url: URL,
	intent: EventIntent,
): Promise<Response> => {
	const source = intent.at ?? intent.url;
	if (!source) return new Response("No event in this link.", { status: 404 });

	let data: OpenEvnt | null = null;
	try {
		data = await fetchEventData(intent);
	} catch (err) {
		console.error("Error fetching event data:", err);
	}
	if (!data) return new Response("Event not found.", { status: 404 });

	const language = requestLanguage(request, url);
	const name = renderEventTitle(data, language);

	return calendarResponse(
		renderCalendar([{ data, uid: source, url: canonicalUrl(url.origin, intent) }], {
			name,
			language,
		}),
		name,
	);
};

const handleIndexCalendar = async (
	request: Request,
	url: URL,
	intent: IndexIntent,
): Promise<Response> => {
	let hrefs: string[] | null = null;
	try {
		hrefs = await fetchIndexHrefs(intent.url);
	} catch (err) {
		console.error("Error fetching index:", err);
	}
	if (!hrefs) return new Response("Index not found.", { status: 404 });

	const sources: CalendarSource[] = [];
	const wanted = hrefs.slice(0, MAX_FEED_EVENTS);
	for (let offset = 0; offset < wanted.length; offset += FEED_FETCH_BATCH) {
		const batch = wanted.slice(offset, offset + FEED_FETCH_BATCH);
		const events = await Promise.allSettled(batch.map((href) => fetchEventData({ url: href })));
		events.forEach((result, index) => {
			const href = batch[index]!;
			if (result.status === "rejected") console.error("Error fetching event:", href, result.reason);
			else if (result.value)
				sources.push({
					data: result.value,
					uid: href,
					url: canonicalUrl(url.origin, { type: "event", url: href }),
				});
		});
	}

	const name = indexName(intent.url);
	return calendarResponse(
		renderCalendar(sources, { name, language: requestLanguage(request, url) }),
		name,
	);
};

const handlePicker = async (request: Request, url: URL, intent: EventIntent): Promise<Response> => {
	let data: OpenEvnt | null = null;
	try {
		data = await fetchEventData(intent);
	} catch (err) {
		console.error("Error fetching event data:", err);
	}

	const language = requestLanguage(request, url);
	const timezone =
		url.searchParams.get("timezone") ??
		url.searchParams.get("tz") ??
		(data && majorityTimezone(data)) ??
		"UTC";

	const name = data ? renderEventTitle(data, language) : null;
	const details = data ? eventSummary(data, language, timezone) : [];

	const isDiscord = request.headers.get("User-Agent")?.includes("Discordbot") ?? false;

	const description = details.join(" · ");
	const canonical = canonicalUrl(url.origin, intent);

	const entry = data
		? calendarEntry(
				{ data, uid: intent.at ?? intent.url ?? "", url: canonical },
				language,
				timezone,
			)
		: null;
	const feedPath = calendarPath(intent, language);
	const calendar: CalendarLinks | null = entry
		? {
				snapshot: snapshotLinks(entry, feedPath),
				subscribe: subscribeLinks(url.origin + feedPath, entry.title),
				copyUrl: url.origin + feedPath,
			}
		: null;

	return html(
		renderDocument({
			title: name ?? "eventsl.ink",
			description: description || undefined,
			language,
			head:
				redirectScript(intent) +
				renderSourceLinks(canonical, intent) +
				(data
					? `\t\t<link rel="alternate" type="text/calendar" href="${feedPath}" />\n` +
						renderEventMeta({ data, language, timezone, isDiscord, description, canonical })
					: ""),
			body: renderPicker({
				hasSource: !!(intent.at || intent.url),
				name,
				details,
				banner: data ? eventSplash(data, language) : null,
				redirectables: getRedirectablesForIntent(intent),
				calendar,
			}),
		}),
	);
};

const handleIndex = async (request: Request, url: URL, intent: IndexIntent): Promise<Response> => {
	let count: number | null = null;
	try {
		count = await fetchIndexEventCount(intent.url);
	} catch (err) {
		console.error("Error fetching index:", err);
	}

	const name = indexName(intent.url);
	const details = count === null ? [] : [count === 1 ? "1 event" : `${count} events`];
	const canonical = `${url.origin}/index?${new URLSearchParams({ url: intent.url })}`;
	const feedPath = indexCalendarPath(intent.url, requestLanguage(request, url));

	return html(
		renderDocument({
			title: name,
			description: details[0],
			head:
				`\t\t<link rel="canonical" href="${escapeHtml(canonical)}" />\n` +
				`\t\t<link rel="alternate" type="application/json" href="${escapeHtml(intent.url)}" />\n`,
			body: renderPicker({
				hasSource: true,
				name,
				details,
				banner: null,
				redirectables: getRedirectablesForIntent(intent),
				calendar: {
					snapshot: [],
					subscribe: subscribeLinks(url.origin + feedPath, name),
					copyUrl: url.origin + feedPath,
				},
			}),
		}),
	);
};

const webHost = (address: string): string | null => {
	if (!URL.canParse(address)) return null;
	const parsed = new URL(address);
	return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.host : null;
};

const eventToEdit = async (intent: EditIntent): Promise<OpenEvnt | null> => {
	try {
		if (intent.data) return OpenEvntValidator.parse(JSON.parse(intent.data));
		return await fetchEventData(intent);
	} catch (err) {
		console.error("Error reading the event to edit:", err);
		return null;
	}
};

const handleEdit = async (request: Request, url: URL, intent: EditIntent): Promise<Response> => {
	const returnHost = webHost(intent.return);
	const data = returnHost ? await eventToEdit(intent) : null;
	const language = requestLanguage(request, url);
	const timezone = (data && majorityTimezone(data)) ?? "UTC";
	const name = data ? renderEventTitle(data, language) : null;

	return html(
		renderDocument({
			title: name ? `Edit ${name}` : "eventsl.ink",
			language,
			head: `\t\t<meta name="robots" content="noindex" />\n`,
			body: renderEditPicker({
				name,
				details: data ? eventSummary(data, language, timezone) : [],
				banner: data ? eventSplash(data, language) : null,
				isNewEvent: !intent.at && !intent.url && !intent.data,
				returnHost,
				redirectables: returnHost ? getRedirectablesForIntent(intent) : [],
			}),
		}),
	);
};

const handleHome = (url: URL): Response => {
	const input = url.searchParams.get("link") ?? "";
	const shareLink = inferShareLink(input, url.origin);

	return html(
		renderDocument({
			title: "eventsl.ink",
			description: "Share one event link that opens in whichever app the reader already uses.",
			head: `\t\t<link rel="canonical" href="${url.origin}/" />\n`,
			body: renderHome({ input, shareLink, redirectables: getRedirectablesForIntent(null) }),
		}),
	);
};

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);

		const calendarIntent = parseCalendarIntent(url);
		if (calendarIntent) return handleCalendar(request, url, calendarIntent);

		const indexCalendarIntent = parseIndexCalendarIntent(url);
		if (indexCalendarIntent) return handleIndexCalendar(request, url, indexCalendarIntent);

		const intent = parseIntent(url);
		if (intent) return handlePicker(request, url, intent);

		const editIntent = parseEditIntent(url);
		if (editIntent) return handleEdit(request, url, editIntent);

		const indexIntent = parseIndexIntent(url);
		if (indexIntent) return handleIndex(request, url, indexIntent);

		if (url.pathname === "/") return handleHome(url);

		return env.ASSETS.fetch(request);
	},
};
