import {
	CompositeDidDocumentResolver,
	CompositeHandleResolver,
	DohJsonHandleResolver,
	LocalActorResolver,
	PlcDidDocumentResolver,
	WebDidDocumentResolver,
	WellKnownHandleResolver,
} from "@atcute/identity-resolver";
import { Client, simpleFetchHandler } from "@atcute/client";
import { type ParsedResourceUri, parseResourceUri } from "@atcute/lexicons";
import { type CommunityLexiconEvent, communityLexicon } from "@evnt/convert/community-lexicon";
import { OpenEvntValidator } from "@evnt/schema";
import type { OpenEvnt } from "@evnt/types";
import type {} from "@atcute/atproto";
import type { AtprotoDid } from "@atcute/lexicons/syntax";

const actorResolver = new LocalActorResolver({
	handleResolver: new CompositeHandleResolver({
		methods: {
			dns: new DohJsonHandleResolver({ dohUrl: "https://mozilla.cloudflare-dns.com/dns-query" }),
			http: new WellKnownHandleResolver(),
		},
	}),
	didDocumentResolver: new CompositeDidDocumentResolver({
		methods: {
			plc: new PlcDidDocumentResolver(),
			web: new WebDidDocumentResolver(),
		},
	}),
});

export const fetchATProtoRecord = async (aturi: ParsedResourceUri): Promise<unknown> => {
	if (!aturi.collection || !aturi.rkey) return null;
	const { pds } = await actorResolver.resolve(aturi.repo);

	const rpc = new Client({
		handler: simpleFetchHandler({
			service: pds,
		}),
	});

	const res = await rpc.get("com.atproto.repo.getRecord", {
		params: {
			repo: aturi.repo,
			collection: aturi.collection,
			rkey: aturi.rkey,
		},
	});

	if (!res.ok) throw new Error(`Failed to fetch record: ${JSON.stringify(res)}`);

	return res.data.value;
};

export const fetchIndexEventCount = async (url: string): Promise<number | null> => {
	const res = await fetch(url);
	if (!res.ok) return null;
	const index = (await res.json()) as {
		version?: unknown;
		items?: unknown;
		next?: unknown;
		total?: unknown;
	};
	if (index.version !== 1 || !Array.isArray(index.items)) return null;
	if (typeof index.total === "number") return index.total;
	return index.next ? null : index.items.length;
};

const MAX_INDEX_PAGES = 10;

/** Every event address in an index, following `next` and resolving relative addresses. */
export const fetchIndexHrefs = async (indexUrl: string): Promise<string[] | null> => {
	const hrefs = new Set<string>();
	let page: string | undefined = indexUrl;

	for (let count = 0; page && count < MAX_INDEX_PAGES; count++) {
		const res = await fetch(page);
		const index = res.ok
			? ((await res.json()) as { version?: unknown; items?: unknown; next?: unknown })
			: null;
		if (index?.version !== 1 || !Array.isArray(index.items)) {
			if (count === 0) return null;
			break;
		}

		for (const item of index.items) {
			const href = (item as { href?: unknown } | null)?.href;
			if (typeof href === "string" && URL.canParse(href, page)) hrefs.add(new URL(href, page).href);
		}

		const next: unknown = index.next;
		page =
			typeof next === "string" && URL.canParse(next, page) ? new URL(next, page).href : undefined;
	}

	return [...hrefs];
};

export const fetchEventData = async (intent: {
	at?: string;
	url?: string;
}): Promise<OpenEvnt | null> => {
	if (intent.at) {
		const parsed = parseResourceUri(intent.at);
		const record = await fetchATProtoRecord(parsed);
		if (!record) return null;
		return communityLexicon.from(record as CommunityLexiconEvent, {
			did: parsed.repo as AtprotoDid,
		});
	} else if (intent.url) {
		const res = await fetch(intent.url);
		if (!res.ok) return null;
		const json = await res.json();
		return OpenEvntValidator.parse(json);
	} else return null;
};
