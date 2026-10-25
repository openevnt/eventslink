export type EventIntent = {
	type: "event";
	url?: string;
	at?: string;
};

export type IndexIntent = {
	type: "index";
	url: string;
};

export type Intent = EventIntent | IndexIntent;

const eventSource = (params: URLSearchParams): EventIntent => {
	let intent: EventIntent = {
		type: "event",
	};

	const urlParam = params.get("url");
	const at = params.get("at");

	if (urlParam) intent.url = urlParam;
	if (at) intent.at = at;

	return intent;
};

/** The calendar representation of an event, e.g. `/e.ics?at=…`. */
export const parseCalendarIntent = (url: URL): EventIntent | null =>
	url.pathname === "/e.ics" || url.pathname === "/event.ics" ? eventSource(url.searchParams) : null;

export const parseIndexIntent = (url: URL): IndexIntent | null => {
	const source = url.searchParams.get("url");
	return url.pathname === "/index" && source ? { type: "index", url: source } : null;
};

export const parseIntent = (url: URL): EventIntent | null => {
	if (url.pathname === "/event" || url.pathname === "/e") return eventSource(url.searchParams);

	// Legacy format
	if (url.searchParams.get("action") === "view-event") {
		let intent: EventIntent = {
			type: "event",
		};

		let source = url.searchParams.get("source") ?? url.searchParams.get("url") ?? undefined;
		if (source?.startsWith("at")) intent.at = source;
		else if (source?.startsWith("http")) intent.url = source;

		return intent;
	}

	return null;
};
