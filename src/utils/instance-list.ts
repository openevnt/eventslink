import { parseResourceUri } from "@atcute/lexicons";
import applications from "../../data/applications.json" with { type: "json" };
import type { Intent } from "../lib/intent.ts";

export interface Redirectable {
	url?: string;
	title?: string;
	label?: string;
	faviconUrl?: string;
	faviconRadius?: number;
}

const tryParseResourceUri = (uri: string) => {
	try {
		return parseResourceUri(uri);
	} catch {
		return null;
	}
};

export const getRedirectablesForIntent = (intent: Intent | null): Redirectable[] => {
	const intentType = intent?.type ?? null;
	const at = intent?.type === "event" || intent?.type === "edit" ? intent.at : undefined;
	const hasUrl = !!intent?.url;
	const hasAt = !!at;
	const hasData = intent?.type === "edit" && !!intent.data;
	const isNewEvent = intent?.type === "edit" && !hasAt && !hasUrl && !hasData;
	const { repo, collection, rkey } = tryParseResourceUri(at || "") || {};

	const matchesSource = (source: string): boolean => {
		const [sourceKey, sourceParams] = source.split("?");
		if (sourceKey === "at" && hasAt) {
			if (!sourceParams) return true;
			const params = new URLSearchParams(sourceParams);
			if (params.get("collection") !== collection) return false;
			if (params.get("repo") && params.get("repo") !== repo) return false;
			if (params.get("rkey") && params.get("rkey") !== rkey) return false;
			return true;
		}
		if (sourceKey.startsWith("http")) return hasUrl;
		if (sourceKey === "data") return hasData;
		if (sourceKey === "new") return isNewEvent;
		return false;
	};

	const replaceMap: Partial<Record<string, string>> = {
		intent: intent ? new URLSearchParams(intent as Record<string, string>).toString() : "",
		aturi: at || "",
		"aturi-repo": repo || "",
		"aturi-collection": collection || "",
		"aturi-rkey": rkey || "",
	};

	return applications.applications
		.filter((application) => {
			if (!intent && application.capabilities.includes("home")) return true;

			return application.capabilities.some((cap) => {
				const [type, ...rest] = cap.split(":");
				const args = rest.join(":");

				if (type === intentType && (type === "event" || type === "edit"))
					return matchesSource(args);

				if (type === "index" && intentType === "index") return args.startsWith("http") && hasUrl;

				return false;
			});
		})
		.map((application) => ({
			title: application.name || new URL(application.url).host,
			label: new URL(application.url).host,
			url: ((intent ? application.redirectTo : false) || application.url).replace(
				/{([^}]+)}/g,
				(_, key: string) => replaceMap[key] || "",
			),
			faviconUrl: application.faviconUrl ?? `${application.url.replace(/\/$/, "")}/favicon.ico`,
			faviconRadius: application.faviconRadius,
		}));
};
