import "temporal-polyfill-lite/global";
import type { OpenEvnt } from "@evnt/types";
import { OpenEvntValidator } from "@evnt/schema";
import {
	parseCalendarIntent,
	parseEditIntent,
	parseIndexIntent,
	parseIntent,
	type EditIntent,
	type EventIntent,
	type IndexIntent,
} from "./lib/intent.ts";
import { fetchEventData, fetchIndexEventCount } from "./lib/resolve-data.ts";
import { getRedirectablesForIntent, type Redirectable } from "./utils/instance-list.ts";
import { inferShareLink } from "./utils/inferShareLink.ts";
import { renderCalendar } from "./calendar.ts";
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

const sourceQuery = (intent: EventIntent): string => {
	const params = new URLSearchParams();
	if (intent.at) params.set("at", intent.at);
	if (intent.url) params.set("url", intent.url);
	const query = params.toString();
	return query ? `?${query}` : "";
};

/** `/event` and the legacy `?action=view-event` render the same page as `/e`. */
const canonicalUrl = (origin: string, intent: EventIntent): string =>
	`${origin}/e${sourceQuery(intent)}`;

const calendarPath = (intent: EventIntent): string => `/e.ics${sourceQuery(intent)}`;

const calendarCard = (intent: EventIntent): Redirectable => ({
	url: calendarPath(intent),
	title: "Add to calendar",
	label: "Download .ics",
	faviconUrl:
		"data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>%F0%9F%93%85</text></svg>",
	faviconRadius: 0,
});

const filenameHeader = (name: string): string => {
	const slug =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 60) || "event";
	return `attachment; filename="${slug}.ics"; filename*=UTF-8''${encodeURIComponent(name)}.ics`;
};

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

	return new Response(
		renderCalendar(data, {
			language,
			uid: source,
			url: canonicalUrl(url.origin, intent),
		}),
		{
			headers: {
				"Content-Type": "text/calendar; charset=utf-8",
				"Content-Disposition": filenameHeader(name),
				"Cache-Control": "public, max-age=300",
			},
		},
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

	return html(
		renderDocument({
			title: name ?? "eventsl.ink",
			description: description || undefined,
			language,
			head:
				redirectScript(intent) +
				renderSourceLinks(canonical, intent) +
				(data
					? `\t\t<link rel="alternate" type="text/calendar" href="${calendarPath(intent)}" />\n` +
						renderEventMeta({ data, language, timezone, isDiscord, description, canonical })
					: ""),
			body: renderPicker({
				hasSource: !!(intent.at || intent.url),
				name,
				details,
				banner: data ? eventSplash(data, language) : null,
				redirectables: [
					...getRedirectablesForIntent(intent),
					...(data ? [calendarCard(intent)] : []),
				],
			}),
		}),
	);
};

const handleIndex = async (url: URL, intent: IndexIntent): Promise<Response> => {
	let count: number | null = null;
	try {
		count = await fetchIndexEventCount(intent.url);
	} catch (err) {
		console.error("Error fetching index:", err);
	}

	const host = URL.canParse(intent.url) ? new URL(intent.url).host : intent.url;
	const name = `Events from ${host}`;
	const details = count === null ? [] : [count === 1 ? "1 event" : `${count} events`];
	const canonical = `${url.origin}/index?${new URLSearchParams({ url: intent.url })}`;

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

		const intent = parseIntent(url);
		if (intent) return handlePicker(request, url, intent);

		const editIntent = parseEditIntent(url);
		if (editIntent) return handleEdit(request, url, editIntent);

		const indexIntent = parseIndexIntent(url);
		if (indexIntent) return handleIndex(url, indexIntent);

		if (url.pathname === "/") return handleHome(url);

		return env.ASSETS.fetch(request);
	},
};
